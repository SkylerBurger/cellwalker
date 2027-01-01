import type { Walkthrough } from "@panelwalker/format";
import { screenToView, viewToScreen } from "@panelwalker/geometry";
import type { Camera, Point, Viewport } from "@panelwalker/geometry";
import { CanvasRenderer } from "./canvas-renderer.js";
import type { Easing } from "./easing.js";
import type { DecodePage } from "./decode.js";
import { PageCache, type PageSource, type PageStatus } from "./page-cache.js";
import { planPages } from "./page-plan.js";
import type { ImageLookup, Renderer } from "./renderer.js";
import type { PixelSize } from "./page-sizer.js";
import { buildSteps, resizePageStep, type Step } from "./steps.js";
import {
  checkPadding,
  DEFAULT_PADDING,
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
  | { type: "zoom"; factor: number }
  /**
   * The camera started moving (a transition began), so `restingTransform` is
   * null until the next `camera-settled`.
   */
  | { type: "camera-moving" }
  /**
   * The camera is at rest and the transform `restingTransform` returns is new:
   * after the first draw, a transition, a jump, a zoom, pan or resize.
   */
  | { type: "camera-settled" };

/**
 * The camera on screen at rest, in CSS px from the canvas top-left (the space
 * `Player.screenToView` takes). Valid until the next `camera-moving` or
 * `camera-settled` event.
 */
export interface ViewTransform {
  /** Maps a point in the shown step's view space to screen. */
  viewToScreen(point: Point): Point;
  /** Maps a screen point to the shown step's view space. */
  screenToView(point: Point): Point;
  /** Screen pixels per view unit. */
  zoom: number;
}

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
  /**
   * Page files whose size in `walkthrough` is only a stand-in. Such a page
   * counts as still loading until `setPageSize` or `failPage` is called for
   * it. Only for a walkthrough of whole pages, one per view, such as one from
   * `buildPageWalkthrough`.
   */
  unmeasured?: Iterable<string>;
  /** Camera easing, as in `MotionOptions`. */
  easing?: Easing;
  /** Camera padding, as in `MotionOptions`. */
  padding?: number;
  /** Whether moves between steps animate; see `Player.animate`. Default true. */
  animate?: boolean;
  /** One time for every move between steps; see `Player.stepMs`. Default null. */
  stepMs?: number | null;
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
  /**
   * Opens with a transition into the start step from `step`, shown as settled
   * (its camera fit, as for any step), over `durationMs`, instead of cutting
   * to the start step. `step` is usually a synthetic step in one of the
   * walkthrough's views, such as one from `pageSliceStep`; its pages are
   * loaded along with the start step's, and the first transition waits for
   * both. If the pages of `step` fail, the Player opens without a transition.
   * A `durationMs` of 0 (or less) is the same as leaving this out. Events are
   * those of an ordinary start. With `fromCamera` the transition starts from
   * that camera (in the space of `step`'s view, a zoomed one for instance)
   * instead of `step`'s fit, as a step change from a zoomed step does.
   */
  enterFrom?: { step: Step; durationMs: number; fromCamera?: Camera };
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
  private stepList: Step[];
  private readonly missingFiles: ReadonlySet<string> | undefined;
  private readonly renderer: Renderer;
  private readonly cache: PageCache;
  private readonly clock: Clock;
  private readonly onEvent: ((event: PlayerEvent) => void) | undefined;
  private motionOptions: MotionOptions;
  /**
   * With `false`, every move between steps is a cut from the next one on, and
   * so is an `enterFrom` that has not started. The durations given to `exitTo`
   * and `resetZoom` are used as they are.
   */
  animate: boolean;
  /**
   * How long every move between steps takes, in ms, from the next move on,
   * instead of each step's own `transitionMs`; without one, those are used. 0 cuts. An
   * `enterFrom` keeps its own duration.
   */
  stepMs: number | null | undefined;
  private readonly planOptions: { neighbours?: number; maxPixels?: number };
  private readonly images: ImageLookup;
  /** Pages whose real size has not arrived. */
  private readonly unmeasured: Set<string>;
  /** Pages that have no usable size, with the cause. */
  private readonly unmeasurable = new Map<string, unknown>();
  /** Unmeasured pages the last plan would have requested. */
  private readonly awaited = new Set<string>();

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
  /** What the host was last told about the camera: moving, or a settled key. */
  private cameraState: string | null = null;
  /** Until the first step starts: where it transitions in from. */
  private enterFrom: {
    step: Step;
    durationMs: number;
    fromCamera?: Camera;
  } | null;
  /** A synthetic step being moved to, from `exitTo`. */
  private exit: {
    step: Step;
    resolve: (finished: boolean) => void;
  } | null = null;
  /**
   * True after `exitTo` until the next transition into a walkthrough step:
   * `current` is then the step left, not the one shown or heading for.
   */
  private away = false;
  /**
   * The synthetic step of `exitTo` while `away`, moved to or resting on, so
   * its pages stay requested.
   */
  private awayStep: Step | null = null;
  private readonly queue: PlayerEvent[] = [];
  private flushing = false;

  constructor(options: PlayerOptions) {
    this.missingFiles = options.missingFiles;
    this.unmeasured = new Set(options.unmeasured);
    this.stepList = buildSteps(options.walkthrough, {
      missingFiles: this.missingFiles,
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
    const entry = options.enterFrom;
    this.enterFrom = entry && entry.durationMs > 0 ? entry : null;
    this.motionOptions = { easing: options.easing, padding: options.padding };
    this.animate = options.animate ?? true;
    this.stepMs = options.stepMs;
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
          // The padding may have changed while there was no viewport.
          transition: resizeTransition(
            this.motion.transition,
            this.viewport,
            this.padding,
          ),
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

  /**
   * Camera padding, as in `MotionOptions`. A new value applies at once: the
   * step stays, a running transition goes on to the new fit, and the reader's
   * zoom is dropped, as on a resize. Setting the same value does nothing.
   * @throws RangeError if it is not from 0 to below 0.5.
   */
  get padding(): number {
    return this.motionOptions.padding ?? DEFAULT_PADDING;
  }

  set padding(value: number) {
    if (checkPadding(value) === this.padding || this.destroyed) return;
    this.dropZoom();
    this.motionOptions = { ...this.motionOptions, padding: value };
    if (this.motion && this.viewport) {
      this.motion = {
        ...this.motion,
        transition: resizeTransition(
          this.motion.transition,
          this.viewport,
          value,
        ),
      };
    }
    // The pages are drawn at another size, so they may need more detail.
    this.planDirty = true;
    this.needsDraw = true;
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
   * Puts the resting camera at `camera`, without the limits of `zoomAt` and
   * `panBy`, for hosts with limits of their own. It is dropped like the
   * reader's zoom: by a step change, a resize, `resetZoom` or
   * `replaceWalkthrough`. Does nothing while a transition runs, or if `camera`
   * is not finite with a positive zoom. Call `settleZoom` when the gesture ends.
   */
  setCamera(camera: Camera): void {
    const { center, zoom } = camera;
    if (!this.zoomView() || !isSize(zoom) || !center.every(Number.isFinite)) {
      return;
    }
    this.placeCamera(camera);
  }

  /**
   * Maps a point, in CSS px from the canvas top-left, to view space of the
   * step shown, through the camera on screen (the zoomed one if zoomed). Null
   * while a transition runs or with nothing shown. The point is not checked
   * against the view's extent.
   */
  screenToView(point: Point): Point | null {
    return this.restingTransform()?.screenToView(point) ?? null;
  }

  /**
   * The camera on screen at rest (the zoomed one if zoomed), or null while a
   * transition runs, before the first step is shown, or while hidden. It is a
   * snapshot: ask again after `camera-settled`.
   */
  restingTransform(): ViewTransform | null {
    const view = this.zoomView();
    if (!view) return null;
    const { camera, viewport } = view;
    return {
      viewToScreen: (point) => viewToScreen(camera, viewport, point),
      screenToView: (point) => screenToView(camera, viewport, point),
      zoom: camera.zoom,
    };
  }

  /**
   * Replaces the walkthrough and shows step `stepIndex` of it at once, with no
   * transition and no page reload (pages are kept by file). Emits
   * `camera-settled`. With nothing shown yet, only the steps are replaced.
   * @throws RangeError if `stepIndex` is not a step index of the new steps.
   */
  replaceWalkthrough(walkthrough: Walkthrough, stepIndex: number): void {
    if (this.destroyed) return;
    const steps = buildSteps(walkthrough, { missingFiles: this.missingFiles });
    if (
      !Number.isInteger(stepIndex) ||
      stepIndex < 0 ||
      stepIndex >= steps.length
    ) {
      throw new RangeError("stepIndex is not a step index");
    }
    this.stepList = steps;
    if (this.current === null) {
      // Nothing shown: keep waiting for the first step, at its new place.
      if (this.pending !== null) {
        this.pending = Math.min(this.pending, steps.length - 1);
      }
      this.anchor = Math.min(this.anchor, steps.length - 1);
      // The entry slice belongs to the old walkthrough's views: show the first
      // step at once.
      this.enterFrom = null;
      this.planDirty = true;
      this.needsDraw = true;
      this.commit();
      return;
    }
    this.cancelFrame();
    this.cancelExit();
    this.away = false;
    this.awayStep = null;
    this.motion = null;
    // Always tell the host, even if the camera happens to be the same.
    this.cameraState = null;
    this.dropZoom();
    this.rest = steps[stepIndex]!;
    this.current = stepIndex;
    this.pending = null;
    this.planDirty = true;
    this.needsDraw = true;
    this.commit();
  }

  /**
   * Gives an `unmeasured` page its real size, so it can load. What is on
   * screen does not change: a page is only shown once it has its size.
   */
  setPageSize(file: string, size: PixelSize): void {
    if (this.destroyed || !this.unmeasured.delete(file)) return;
    this.stepList.forEach((step, i) => {
      if (step.view.files.includes(file)) {
        this.stepList[i] = resizePageStep(step, size);
      }
    });
    // Other pages wait for the next plan, so a pinch is not re-planned here.
    if (!this.awaited.has(file)) return;
    this.planDirty = true;
    this.commit();
  }

  /** Marks an `unmeasured` page as failed: it is skipped, as if unloadable. */
  failPage(file: string, cause: unknown): void {
    if (this.destroyed || !this.unmeasured.delete(file)) return;
    this.unmeasurable.set(file, cause);
    this.commit();
  }

  /**
   * Returns to the fit camera. With a positive `durationMs` a zoomed camera
   * eases back to the fit over that time (a camera move, with no step event);
   * otherwise it jumps. Does nothing when not zoomed.
   */
  resetZoom(durationMs?: number): void {
    const { viewport, zoomCamera, rest } = this;
    if (
      durationMs !== undefined &&
      durationMs > 0 &&
      zoomCamera &&
      rest &&
      viewport &&
      !this.motion &&
      !this.destroyed
    ) {
      const transition = startTransition(rest, rest, viewport, {
        ...this.motionOptions,
        fromCamera: zoomCamera,
        durationMs,
      });
      if (!isDone(transition, 0)) {
        this.dropZoom();
        this.motion = { transition, startedAt: this.clock.now() };
        this.needsDraw = true;
        this.present();
        this.syncCamera();
        this.flush();
        return;
      }
    }
    this.dropZoom();
    this.needsDraw = true;
    this.present();
    this.syncCamera();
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

  /**
   * Moves from what is on screen (the resting step or the frame in flight,
   * from the zoomed camera if zoomed) to `step`, a synthetic step such as one
   * from `pageSliceStep`, over `durationMs` (0 or less: at once). Resolves
   * true when it has been reached. Resolves false if it is superseded first:
   * by `next`, `previous`, `goTo` (or a `replaceWalkthrough`), by another
   * `exitTo`, or by `destroy`. The pages of `step` are loaded as needed.
   *
   * No `step` event is emitted for `step`; `index` keeps reporting the step
   * that was left. The Player then rests on `step`, a terminal state meant for
   * the caller to swap Players. If it is used anyway: `next`, `previous` and
   * `goTo` transition from `step` to the requested step as usual (`goTo` of
   * the step left included), and zoom acts on `step`'s fit.
   *
   * With nothing shown yet, or no size, there is nothing to animate: it
   * resolves true at once and the Player shows nothing new.
   */
  exitTo(step: Step, durationMs: number): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(false);
    this.cancelExit();
    return new Promise<boolean>((resolve) => {
      const exit = {
        step,
        resolve,
      };
      const { viewport } = this;
      if (this.current === null || !viewport) {
        resolve(true);
        return;
      }
      // The walk's pending target is dropped: the exit is the destination.
      this.pending = null;
      this.away = true;
      this.awayStep = step;
      const { motion } = this;
      const transition = startTransition(
        motion
          ? {
              transition: motion.transition,
              elapsedMs: this.clock.now() - motion.startedAt,
            }
          : this.rest!,
        step,
        viewport,
        {
          ...this.motionOptions,
          fromCamera: motion ? undefined : (this.zoomCamera ?? undefined),
          durationMs,
        },
      );
      this.dropZoom();
      this.planDirty = true;
      this.needsDraw = true;
      if (isDone(transition, 0)) {
        this.rest = step;
        this.motion = null;
        resolve(true);
      } else {
        this.exit = exit;
        this.motion = { transition, startedAt: this.clock.now() };
      }
      this.commit();
    });
  }

  /** Resolves a running `exitTo` as superseded. */
  private cancelExit(): void {
    const { exit } = this;
    if (!exit) return;
    this.exit = null;
    exit.resolve(false);
  }

  /** Cancels the frame and frees the pages. Nothing happens afterwards. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancelExit();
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
    this.placeCamera(camera.zoom === fit.zoom ? null : camera);
  }

  /** Shows `camera`, or the fit camera for null, and tells the host. */
  private placeCamera(camera: Camera | null): void {
    const before = this.zoom;
    this.zoomCamera = camera;
    this.needsDraw = true;
    const after = this.zoom;
    if (after !== before) this.queue.push({ type: "zoom", factor: after });
    this.present();
    this.syncCamera();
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
    if (index === this.current && !this.away) {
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
    this.syncCamera();
    this.flush();
  }

  /** Queues `camera-moving` or `camera-settled` when the camera state changed. */
  private syncCamera(): void {
    if (this.destroyed) return;
    let state: string | null = null;
    if (this.motion) {
      state = "moving";
    } else {
      const view = this.zoomView();
      if (view) {
        const { camera, viewport } = view;
        state = [
          camera.center[0],
          camera.center[1],
          camera.zoom,
          viewport.width,
          viewport.height,
          this.current,
          this.rest?.bounds.x,
          this.rest?.bounds.y,
          this.rest?.bounds.w,
          this.rest?.bounds.h,
        ].join(",");
      }
    }
    if (state === this.cameraState) return;
    this.cameraState = state;
    if (state === "moving") this.queue.push({ type: "camera-moving" });
    else if (state !== null) this.queue.push({ type: "camera-settled" });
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
      if (this.exit && motion.transition.target === this.exit.step) {
        const { exit } = this;
        this.exit = null;
        exit.resolve(true);
      }
      // The views faded out can be released now.
      this.planDirty = true;
    }
    this.needsDraw = true;
    this.commit();
  };

  /** What the cache says, unless the page still has no size to load it at. */
  private pageStatus(file: string): PageStatus {
    if (this.unmeasured.has(file)) return "loading";
    if (this.unmeasurable.has(file)) return "failed";
    return this.cache.status(file);
  }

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
      const entry = this.enterFrom;
      if (
        entry &&
        entry.step.view.files.some((f) => this.pageStatus(f) === "failed")
      ) {
        // Its frame cannot be drawn: open without the transition.
        this.enterFrom = null;
        this.planDirty = true;
        continue;
      }
      const wanted = entry
        ? [...view.files, ...entry.step.view.files]
        : view.files;
      const failed = view.files.find((f) => this.pageStatus(f) === "failed");
      if (failed !== undefined) {
        this.queue.push({
          type: "error",
          viewIndex: view.viewIndex,
          file: failed,
          cause: this.unmeasurable.has(failed)
            ? this.unmeasurable.get(failed)
            : this.cache.error(failed),
        });
        this.skip();
      } else if (wanted.every((f) => this.pageStatus(f) === "ready")) {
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
    const entry = this.current === null ? this.enterFrom : null;
    this.enterFrom = null;
    if (this.current === null && !entry) {
      this.rest = step;
      this.needsDraw = true;
    } else {
      this.cancelExit();
      this.away = false;
      this.awayStep = null;
      const { motion } = this;
      const from = motion
        ? {
            transition: motion.transition,
            elapsedMs: this.clock.now() - motion.startedAt,
          }
        : (entry?.step ?? this.rest!);
      // Start from the camera on screen, which may be zoomed.
      const fromCamera = motion
        ? undefined
        : (entry?.fromCamera ?? this.zoomCamera ?? undefined);
      const transition = startTransition(from, step, viewport, {
        ...this.motionOptions,
        fromCamera,
        durationMs: this.animate
          ? (entry?.durationMs ?? this.stepMs ?? step.transitionMs)
          : 0,
      });
      this.dropZoom();
      if (isDone(transition, 0)) {
        this.rest = step;
        this.motion = null;
        this.needsDraw = true;
      } else {
        this.motion = { transition, startedAt: this.clock.now() };
        // The frame on screen may be the blank one shown while loading.
        if (entry) this.needsDraw = true;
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
    // The pages of a synthetic step to move from or to, which the steps do not
    // cover.
    const extra = this.enterFrom?.step ?? this.awayStep;
    if (extra && this.viewport) {
      requests.push(
        ...planPages([extra], 0, this.viewport, this.pixelRatio, {
          ...this.planOptions,
          padding: this.motionOptions.padding,
          neighbours: 0,
        }),
      );
    }
    this.awaited.clear();
    for (const { file } of requests) {
      if (this.unmeasured.has(file)) this.awaited.add(file);
    }
    const sized = requests.filter(
      ({ file }) => !this.unmeasured.has(file) && !this.unmeasurable.has(file),
    );
    this.cache.update(sized, keep);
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
