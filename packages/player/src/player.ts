import type { Walkthrough } from "@cellwalker/format";
import { screenToView } from "@cellwalker/geometry";
import type { Camera, Point, Viewport } from "@cellwalker/geometry";
import { CanvasRenderer } from "./canvas-renderer.js";
import type { Easing } from "./easing.js";
import { PageCache, type DecodePage, type PageSource } from "./page-cache.js";
import { planPages } from "./page-plan.js";
import type { ImageLookup, Renderer } from "./renderer.js";
import { buildSteps, type Step } from "./steps.js";
import {
  frameAt,
  isDone,
  resizeTransition,
  startTransition,
  stepFrame,
  type Frame,
  type MotionOptions,
  type Transition,
} from "./transition.js";
import { panByScreen, zoomAtScreen, zoomFactor } from "./zoom.js";

/** What the player tells its host. */
export type PlayerEvent =
  /** Playback starts moving to a step, or shows the first one. */
  | { type: "step"; index: number; step: Step }
  /** Started or stopped waiting for the pages of `index`. */
  | { type: "loading"; loading: boolean; index: number }
  /** A view was skipped because one of its pages failed to load. */
  | { type: "error"; viewIndex: number; file: string; cause: unknown }
  /**
   * The reader tried to go past the first or last step, or nothing playable is
   * left in that direction (after the `error` events of the skipped views).
   */
  | { type: "boundary"; edge: "start" | "end" }
  /** The reader's zoom changed, as a multiple of the fit (1 is fit). */
  | { type: "zoom"; factor: number };

/** Time and frame scheduling; the defaults are the browser's. */
export interface Clock {
  /** Milliseconds, monotonic. */
  now(): number;
  requestFrame(callback: () => void): number;
  cancelFrame(id: number): void;
}

export interface PlayerOptions {
  canvas: HTMLCanvasElement;
  walkthrough: Walkthrough;
  source: PageSource;
  onEvent?: (event: PlayerEvent) => void;
  /** Index of the first step to show. Default 0. */
  startIndex?: number;
  /** Page files absent from the archive; views using them are skipped. */
  missingFiles?: ReadonlySet<string>;
  /** Camera easing, as in `MotionOptions`. */
  easing?: Easing;
  /** Camera padding, as in `MotionOptions`. */
  padding?: number;
  /** Views to keep decoded on each side, as in `PlanPagesOptions`. */
  neighbours?: number;
  /** Cap on the pixels of one decoded page, as in `PlanPagesOptions`. */
  maxPixels?: number;
  /** Default: a `CanvasRenderer` on `canvas`. */
  renderer?: Renderer;
  /** Default: the page cache's own decoder. */
  decode?: DecodePage;
  /** Default: `performance.now` and `requestAnimationFrame`. */
  clock?: Clock;
}

const browserClock: Clock = {
  now: () => performance.now(),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
};

/** A transition that is running, and when it started. */
interface Motion {
  transition: Transition;
  startedAt: number;
}

function isSize(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * Plays a walkthrough on a canvas: moves between steps, keeps the pages near
 * the reader decoded, and draws only while something changes.
 *
 * The state is the step shown (`rest`) or the transition running towards one
 * (`motion`), the target waiting for its pages (`pending`), and the size. Page
 * results arrive through the cache's status, which is read, never copied.
 * Events are queued while state changes and emitted in order once it is
 * consistent, so a callback may call any method.
 */
export class Player {
  private readonly stepList: Step[];
  private readonly renderer: Renderer;
  private readonly cache: PageCache;
  private readonly clock: Clock;
  private readonly onEvent: ((event: PlayerEvent) => void) | undefined;
  private readonly motionOptions: MotionOptions;
  private readonly planOptions: { neighbours?: number; maxPixels?: number };
  private readonly images: ImageLookup;

  /** The size to draw at; null before the first one and while hidden. */
  private viewport: Viewport | null = null;
  private pixelRatio = 1;
  /** The step shown at rest; meaningful while `motion` is null. */
  private rest: Step | null = null;
  private motion: Motion | null = null;
  /** The reader's zoomed camera on the resting step; null is the fit camera. */
  private zoomCamera: Camera | null = null;
  /** The step shown or being animated to. */
  private current: number | null = null;
  /** The step to go to as soon as its pages are ready. */
  private pending: number | null = null;
  /** Direction of travel towards `pending`, for skipping failed views. */
  private direction: 1 | -1 = 1;
  /** Until a step is shown: where the search for a playable one began. */
  private anchor = 0;
  private waiting = false;
  /** The target of the latest or current wait, for `loading` events. */
  private waitedIndex = 0;
  private frameId: number | null = null;
  /** The cache's wanted pages or the pages to keep need recomputing. */
  private planDirty = true;
  private needsDraw = false;
  private destroyed = false;
  private readonly queue: PlayerEvent[] = [];
  private flushing = false;

  constructor(options: PlayerOptions) {
    this.stepList = buildSteps(options.walkthrough, {
      missingFiles: options.missingFiles,
    });
    const start = options.startIndex ?? 0;
    if (
      this.stepList.length > 0 &&
      (!Number.isInteger(start) || start < 0 || start >= this.stepList.length)
    ) {
      throw new RangeError("startIndex is not a step index");
    }
    this.renderer = options.renderer ?? new CanvasRenderer(options.canvas);
    this.clock = options.clock ?? browserClock;
    this.onEvent = options.onEvent;
    this.motionOptions = { easing: options.easing, padding: options.padding };
    this.planOptions = {
      neighbours: options.neighbours,
      maxPixels: options.maxPixels,
    };
    this.images = (file) => this.cache.get(file);
    this.cache = new PageCache({
      source: options.source,
      decode: options.decode,
      onChange: (file) => this.pageChanged(file),
    });
    if (this.stepList.length > 0) {
      this.pending = start;
      this.anchor = start;
    }
  }

  get steps(): readonly Step[] {
    return this.stepList;
  }

  /** The step shown or being animated to; null until the first is shown. */
  get index(): number | null {
    return this.current;
  }

  /**
   * The step playback is heading for: the one it waits for, else the one shown
   * or animated to. Null if there are no steps, or if every candidate for the
   * first step failed and nothing is shown.
   */
  get target(): number | null {
    return this.pending ?? this.current;
  }

  /** Whether playback is waiting for the pages of its target. */
  get loading(): boolean {
    return this.waiting;
  }

  /**
   * Sets the drawing size in CSS pixels. A size that is not positive and
   * finite means the canvas is hidden: drawing stops until the next real size.
   * The first real size starts loading.
   */
  resize(width: number, height: number, pixelRatio: number): void {
    if (this.destroyed) return;
    // A repeated notification of the same size keeps the reader's zoom.
    const sameSize =
      this.viewport !== null &&
      this.viewport.width === width &&
      this.viewport.height === height &&
      this.pixelRatio === pixelRatio;
    if (!sameSize) this.dropZoom();
    if (isSize(width) && isSize(height) && isSize(pixelRatio)) {
      this.viewport = { width, height };
      this.pixelRatio = pixelRatio;
      this.renderer.resize(this.viewport, pixelRatio);
      if (this.motion) {
        this.motion = {
          ...this.motion,
          transition: resizeTransition(this.motion.transition, this.viewport),
        };
      }
      this.planDirty = true;
      // Resizing clears the canvas.
      this.needsDraw = true;
    } else {
      this.viewport = null;
      this.cancelFrame();
    }
    this.commit();
  }

  /** How far the reader has zoomed in, as a multiple of the fit; 1 is fit. */
  get zoom(): number {
    const fit = this.fitCamera();
    return this.zoomCamera && fit ? zoomFactor(this.zoomCamera, fit) : 1;
  }

  /**
   * Multiplies the zoom by `factor`, keeping the point at (`x`, `y`) CSS px
   * from the canvas top-left fixed. The zoom stays between 1x and 5x of the
   * step's fit. Does nothing while a transition runs. Pages are not re-planned
   * here; call `settleZoom` when the gesture ends.
   */
  zoomAt(x: number, y: number, factor: number): void {
    const view = this.zoomView();
    if (!view) return;
    this.setZoom(
      zoomAtScreen(view.camera, view.fit, view.viewport, factor, [x, y]),
      view.fit,
    );
  }

  /** Moves the content by (`dx`, `dy`) CSS px, within the area visible at fit. */
  panBy(dx: number, dy: number): void {
    const view = this.zoomView();
    if (!view) return;
    this.setZoom(
      panByScreen(view.camera, view.fit, view.viewport, dx, dy),
      view.fit,
    );
  }

  /**
   * Maps a point, in CSS px from the canvas top-left, to view space of the
   * step shown, through the camera on screen (the zoomed one if zoomed). Null
   * while a transition runs or with nothing shown. The point is not checked
   * against the view's extent.
   */
  screenToView(point: Point): Point | null {
    const view = this.zoomView();
    return view ? screenToView(view.camera, view.viewport, point) : null;
  }

  /** Returns to the fit camera. */
  resetZoom(): void {
    this.dropZoom();
    this.needsDraw = true;
    this.present();
    this.flush();
  }

  /**
   * Plans the pages again for the current zoom, so the shown view is decoded
   * with the detail it needs. Call it when a zoom gesture ends.
   */
  settleZoom(): void {
    if (this.destroyed) return;
    this.planDirty = true;
    this.commit();
  }

  next(): void {
    this.step(1);
  }

  previous(): void {
    this.step(-1);
  }

  /** @throws RangeError if `index` is not a step index. */
  goTo(index: number): void {
    if (this.destroyed || this.stepList.length === 0) return;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.stepList.length
    ) {
      throw new RangeError("index is not a step index");
    }
    const { current } = this;
    this.setTarget(index, current !== null && index < current ? -1 : 1);
  }

  /** Cancels the frame and frees the pages. Nothing happens afterwards. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancelFrame();
    this.cache.destroy();
    this.queue.length = 0;
  }

  private step(delta: 1 | -1): void {
    if (this.destroyed || this.stepList.length === 0) return;
    const base = this.pending ?? this.current;
    // Nothing shown and nothing pending: every start candidate failed. Try
    // the starting point again.
    if (base === null) {
      this.setTarget(this.anchor, 1);
      return;
    }
    const target = base + delta;
    if (target < 0 || target >= this.stepList.length) {
      this.queue.push({ type: "boundary", edge: delta > 0 ? "end" : "start" });
      this.flush();
      return;
    }
    this.setTarget(target, delta);
  }

  /** The fit camera of the resting step; null while moving or without one. */
  private fitCamera(): Camera | null {
    if (this.motion || !this.rest || !this.viewport) return null;
    return stepFrame(this.rest, this.viewport, this.motionOptions).camera;
  }

  private zoomView(): {
    camera: Camera;
    fit: Camera;
    viewport: Viewport;
  } | null {
    const fit = this.fitCamera();
    if (this.destroyed || !fit) return null;
    return {
      camera: this.zoomCamera ?? fit,
      fit,
      viewport: this.viewport!,
    };
  }

  private setZoom(camera: Camera, fit: Camera): void {
    const before = this.zoom;
    const same = camera.zoom === fit.zoom;
    this.zoomCamera = same ? null : camera;
    this.needsDraw = true;
    const after = this.zoom;
    if (after !== before) this.queue.push({ type: "zoom", factor: after });
    this.present();
    this.flush();
  }

  /** Forgets the zoom, telling the host if it was not 1. Does not draw. */
  private dropZoom(): void {
    if (!this.zoomCamera) return;
    const factor = this.zoom;
    this.zoomCamera = null;
    if (factor !== 1) this.queue.push({ type: "zoom", factor: 1 });
  }

  private setTarget(index: number, direction: 1 | -1): void {
    if (index === this.current) {
      this.pending = null;
    } else {
      this.pending = index;
      // The first step is searched forward, then backward.
      this.direction = this.current === null ? 1 : direction;
      if (this.waiting) this.waitedIndex = index;
      if (this.current === null) {
        this.anchor = index;
        // Until a step is shown, the canvas shows the target's background.
        this.needsDraw = true;
      }
    }
    this.planDirty = true;
    this.commit();
  }

  private commit(): void {
    this.settle();
    this.present();
    this.flush();
  }

  private pageChanged(file: string): void {
    if (this.destroyed) return;
    // While moving, the frame loop draws the replaced page anyway.
    if (!this.motion && this.rest?.view.files.includes(file)) {
      this.needsDraw = true;
    }
    this.commit();
  }

  private tick = (): void => {
    this.frameId = null;
    const { motion } = this;
    if (this.destroyed || !this.viewport || !motion) return;
    if (isDone(motion.transition, this.clock.now() - motion.startedAt)) {
      this.rest = motion.transition.target;
      this.motion = null;
      // The views faded out can be released now.
      this.planDirty = true;
    }
    this.needsDraw = true;
    this.commit();
  };

  /** Starts, skips or keeps waiting for the pending target. */
  private settle(): void {
    if (this.destroyed) return;
    if (!this.viewport) {
      this.syncLoading();
      return;
    }
    for (;;) {
      if (this.planDirty) {
        this.planDirty = false;
        this.updatePages();
      }
      const target = this.pending;
      if (target === null) break;
      const { view } = this.stepList[target]!;
      const failed = view.files.find((f) => this.cache.status(f) === "failed");
      if (failed !== undefined) {
        this.queue.push({
          type: "error",
          viewIndex: view.viewIndex,
          file: failed,
          cause: this.cache.error(failed),
        });
        this.skip();
      } else if (view.files.every((f) => this.cache.status(f) === "ready")) {
        this.begin(target);
      } else {
        break;
      }
      this.planDirty = true;
    }
    this.syncLoading();
  }

  /** Moves the pending target past its failed view, in the direction of travel. */
  private skip(): void {
    const { stepList } = this;
    const away = (from: number, direction: 1 | -1): number => {
      const { view } = stepList[from]!;
      let i = from + direction;
      while (i >= 0 && i < stepList.length && stepList[i]!.view === view) {
        i += direction;
      }
      return i >= 0 && i < stepList.length ? i : -1;
    };
    let next = away(this.pending!, this.direction);
    if (next < 0 && this.current === null && this.direction === 1) {
      this.direction = -1;
      next = away(this.anchor, -1);
    }
    this.pending = next < 0 || next === this.current ? null : next;
    if (this.pending !== null && this.waiting) this.waitedIndex = this.pending;
    if (next < 0 && this.current !== null) {
      this.queue.push({
        type: "boundary",
        edge: this.direction > 0 ? "end" : "start",
      });
    }
  }

  /** Starts moving to `target`, whose pages are all ready. */
  private begin(target: number): void {
    const step = this.stepList[target]!;
    const viewport = this.viewport!;
    if (this.current === null) {
      this.rest = step;
      this.needsDraw = true;
    } else {
      const { motion } = this;
      const from = motion
        ? {
            transition: motion.transition,
            elapsedMs: this.clock.now() - motion.startedAt,
          }
        : this.rest!;
      // Start from the camera on screen, which may be zoomed.
      const fromCamera = motion ? undefined : (this.zoomCamera ?? undefined);
      const transition = startTransition(from, step, viewport, {
        ...this.motionOptions,
        fromCamera,
      });
      this.dropZoom();
      if (isDone(transition, 0)) {
        this.rest = step;
        this.motion = null;
        this.needsDraw = true;
      } else {
        this.motion = { transition, startedAt: this.clock.now() };
      }
    }
    this.current = target;
    this.pending = null;
    this.syncLoading();
    this.queue.push({ type: "step", index: target, step });
  }

  private syncLoading(): void {
    const waiting = this.pending !== null && this.viewport !== null;
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    if (waiting) this.waitedIndex = this.pending!;
    this.queue.push({
      type: "loading",
      loading: waiting,
      index: this.waitedIndex,
    });
  }

  /** Tells the cache which pages to have, and which ones still show. */
  private updatePages(): void {
    const at = this.pending ?? this.current;
    const keep = new Set<string>();
    if (this.motion) {
      const { transition } = this.motion;
      for (const { view } of transition.fromLayers) {
        for (const file of view.files) keep.add(file);
      }
      for (const file of transition.target.view.files) keep.add(file);
    } else if (this.rest) {
      for (const file of this.rest.view.files) keep.add(file);
    }
    const requests =
      at === null
        ? []
        : planPages(this.stepList, at, this.viewport!, this.pixelRatio, {
            ...this.planOptions,
            padding: this.motionOptions.padding,
            // The zoom is of the view shown, not of one still being waited for.
            zoomFactor: this.pending === null ? this.zoom : 1,
          });
    this.cache.update(requests, keep);
  }

  /** Draws if asked to, and keeps the frame loop running while moving. */
  private present(): void {
    if (this.destroyed || !this.viewport) return;
    if (this.needsDraw) {
      this.needsDraw = false;
      this.draw(this.viewport);
    }
    if (this.motion && this.frameId === null) {
      this.frameId = this.clock.requestFrame(this.tick);
    }
  }

  private draw(viewport: Viewport): void {
    let frame: Frame;
    if (this.motion) {
      const elapsed = this.clock.now() - this.motion.startedAt;
      frame = frameAt(this.motion.transition, elapsed);
    } else if (this.rest) {
      frame = stepFrame(this.rest, viewport, this.motionOptions);
      if (this.zoomCamera) frame = { ...frame, camera: this.zoomCamera };
    } else if (this.pending !== null) {
      // The first step is not ready: its background, without pages.
      const blank = stepFrame(
        this.stepList[this.pending]!,
        viewport,
        this.motionOptions,
      );
      frame = { ...blank, layers: [] };
    } else {
      return;
    }
    this.renderer.render(frame, this.images);
  }

  private cancelFrame(): void {
    if (this.frameId === null) return;
    this.clock.cancelFrame(this.frameId);
    this.frameId = null;
  }

  /**
   * Emits the queued events in order. A call from inside a callback returns at
   * once; the outer loop delivers what it queued. If callbacks throw, the rest
   * are still delivered and the first error is rethrown at the end.
   */
  private flush(): void {
    if (this.flushing) return;
    this.flushing = true;
    let failure: { error: unknown } | undefined;
    while (!this.destroyed && this.queue.length > 0) {
      const event = this.queue.shift()!;
      try {
        this.onEvent?.(event);
      } catch (error) {
        failure ??= { error };
      }
    }
    this.flushing = false;
    if (failure) throw failure.error;
  }
}
