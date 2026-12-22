import type {
  Issue,
  ParseResult,
  ReadingDirection,
  Walkthrough,
} from "@cellwalker/format";
import { pointInPolygon, type Camera, type Point } from "@cellwalker/geometry";
import { CanvasRenderer } from "./canvas-renderer.js";
import { HoldingRenderer } from "./holding-renderer.js";
import {
  pageLanding,
  mapSliceCamera,
  pageSliceStep,
  stepLanding,
  stepPage,
  suggestPageMode,
  type GuidedDeparture,
} from "./mode-position.js";
import { cellAt } from "./hit-test.js";
import { buildPageWalkthrough } from "./page-walkthrough.js";
import {
  Player,
  type PlayerEvent,
  type PlayerOptions,
  type ViewTransform,
} from "./player.js";
import type { Renderer } from "./renderer.js";
import { buildSteps, type Step } from "./steps.js";

/**
 * What `Reader.load` needs from a book. A `Cbz` satisfies it by shape; the
 * player does not depend on the CBZ package.
 */
export interface ReaderBook {
  readonly pages: readonly { path: string }[];
  readPage(path: string): Promise<Blob>;
  readPageSize(
    path: string,
  ): Promise<{ width: number; height: number } | undefined>;
  readWalkthrough(): Promise<ParseResult | undefined>;
}

/** Guided: panel by panel from a walkthrough. Page: one whole page at a time. */
export type ReaderMode = "guided" | "page";

/** Why a book was opened in page mode though guided mode was the default. */
export type ReaderFallback =
  /** The book has no walkthrough. */
  | { reason: "no-walkthrough" }
  /** The walkthrough could not be parsed. */
  | { reason: "invalid" }
  /** The walkthrough's major version is newer than this reader supports. */
  | { reason: "unsupported-version" }
  /** Reading the walkthrough failed. */
  | { reason: "unreadable"; cause: unknown }
  /** The walkthrough parsed but none of its views can be played. */
  | { reason: "unplayable" };

/** What the reader tells its host. */
export type ReaderEvent =
  /**
   * A book is open, and its page sizes are read. `stepCount` is 0 if nothing
   * in it can be shown. `issues` are the walkthrough's parse issues, empty if
   * there were none.
   * `suggestPageMode` is true in guided mode when more than half of the
   * walkthrough's views have no step (spec section 9.1).
   *
   * Loading state starts over here: a replaced player may have emitted
   * `loading: true` and never emits the matching `false`.
   */
  | {
      type: "loaded";
      mode: ReaderMode;
      stepCount: number;
      issues: Issue[];
      fallback: ReaderFallback | null;
      suggestPageMode: boolean;
    }
  /**
   * `setMode` took effect; the getters describe the new mode, and the new
   * player's events follow. Like `loaded`, it resets the loading state.
   */
  | { type: "mode"; mode: ReaderMode; stepCount: number }
  /** Playback moves to a step, or shows the first one. */
  | {
      type: "position";
      mode: ReaderMode;
      index: number;
      stepCount: number;
      viewIndex: number;
      cellIndex: number | null;
      files: readonly string[];
      step: Step;
    }
  /**
   * A page is left out of page mode because its size could not be read.
   * `cause` is the rejection, or undefined if there was no usable size.
   */
  | { type: "page-skipped"; file: string; cause: unknown }
  /**
   * `load` is reading the sizes of the book's pages and has not emitted
   * `loaded` yet. Not emitted for a guided load with `measureAtLoad: false`
   * (the first switch to page mode reads the sizes silently). `total` is the
   * book's page count; `done` counts the pages settled so far, whether
   * measured or skipped. Emitted with `done: 0` when
   * reading starts, then once per settled page, so the last one has
   * `done === total`. A book with no pages gets the single event
   * `done: 0, total: 0`. Never emitted after `loaded`.
   */
  | { type: "measuring"; done: number; total: number }
  | Exclude<PlayerEvent, { type: "step" }>;

/** What `decodeWhole` returns: an image whose size is read, then closed. */
export interface MeasuredImage {
  width: number;
  height: number;
  close(): void;
}

export interface ReaderOptions extends Pick<
  PlayerOptions,
  | "canvas"
  | "easing"
  | "padding"
  | "neighbours"
  | "maxPixels"
  | "renderer"
  | "decode"
  | "clock"
> {
  onEvent?: (event: ReaderEvent) => void;
  /**
   * Decodes a whole page to find its size, for a page whose header gives none
   * (`readPageSize` resolves without a size). The reader closes the result.
   * Default: `createImageBitmap`.
   */
  decodeWhole?: (blob: Blob) => Promise<MeasuredImage>;
  /**
   * Whether `load` reads the sizes of all pages before it emits `loaded`.
   * Default: `true`. With `false`, a book that opens in guided mode emits
   * `loaded` at once, with no `measuring` events, and the sizes are read by the
   * first switch to page mode instead (silently, while the guided view stays
   * usable). A book that opens in page mode needs the sizes to open, so it
   * reads them first, with `measuring` events, whatever this is set to.
   */
  measureAtLoad?: boolean;
  /**
   * How long a switch between guided and page mode animates, in ms: the camera
   * moves between the step and the full page, instead of cutting. Default:
   * 400. 0 cuts at once. A value that is negative or not finite counts as 0.
   * Can be changed later with `Reader.modeSwitchMs`; the host would pass 0
   * for a reader who prefers reduced motion.
   */
  modeSwitchMs?: number;
}

/** The default of `ReaderOptions.modeSwitchMs`. */
const DEFAULT_MODE_SWITCH_MS = 400;

/**
 * A move asked of the reader during an animated exit from guided mode. A
 * goTo index is a guided step index, translated to a page when replayed.
 */
type BufferedMove =
  { type: "next" } | { type: "prev" } | { type: "goTo"; index: number };

/** An animated guided-to-page switch waiting for the camera to arrive. */
interface Exit {
  /** Moves asked meanwhile, to apply to the page player once it exists. */
  moves: BufferedMove[];
}

function switchMs(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Page sizes read at once; headers are small, so a few in flight are enough. */
const PAGE_SIZE_CONCURRENCY = 6;

/** Pages decoded in full at once to learn their size; they are memory-heavy. */
const MEASURE_CONCURRENCY = 2;

function isSize(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** At most `max` tasks at a time; the others wait in turn. */
function slots(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return {
    async acquire(): Promise<void> {
      if (active < max) {
        active++;
        return;
      }
      // The slot is handed over by `release`, so `active` stays as it is.
      await new Promise<void>((resolve) => waiting.push(resolve));
    },
    release(): void {
      const next = waiting.shift();
      if (next) next();
      else active--;
    },
  };
}

interface SizedPage {
  file: string;
  width: number;
  height: number;
}

/** The result of reading every page's size, in book order. */
interface PageSizes {
  usable: SizedPage[];
  skipped: { file: string; cause: unknown }[];
}

/** The book being read and what is known about it. */
interface OpenBook {
  source: ReaderBook;
  direction: ReadingDirection;
  /** The walkthrough to play in guided mode; undefined if there is none. */
  walkthrough: Walkthrough | undefined;
  missingFiles: ReadonlySet<string> | undefined;
  /** Guided steps; empty if guided mode is not possible. */
  steps: Step[];
  /** Started on first need and shared by everyone who asks. */
  sizes: Promise<PageSizes> | undefined;
  /** The result of `sizes`, once it is in. */
  pageSizes: PageSizes | undefined;
  pageWalkthrough: Walkthrough | undefined;
  /** How many `page-skipped` events were emitted. */
  skippedEmitted: number;
  /** Where the reader last left guided mode. */
  departure: GuidedDeparture | undefined;
}

/**
 * How one `load` or `setMode` talks to the callback. Errors thrown there are
 * kept, not propagated, so the work finishes and delivers the rest.
 */
interface Delivery {
  emit(event: ReaderEvent): void;
  /** Runs something that calls the callback, such as `Player.resize`. */
  run(action: () => void): void;
}

/** What a double-tap does: see `Reader.doubleTapAt`. */
type DoubleTapAction =
  { type: "unzoom" } | { type: "page" } | { type: "guided"; step: number };

/**
 * The first guided step whose cell contains a point of the page shown in page
 * mode, or null. `shown` is the page-mode step, `point` is in its view space;
 * the point is carried to the walkthrough views that show the page, whose
 * layouts differ (spreads). A point off the page is a miss.
 */
function cellOnPage(
  steps: readonly Step[],
  shown: Step,
  point: Point,
): number | null {
  const here = shown.view.layout.pages[0];
  const file = shown.view.files[0];
  if (!here || file === undefined) return null;
  const u = (point[0] - here.offsetX) / here.scaledWidth;
  const v = point[1];
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
  let best: number | null = null;
  const seen = new Set<number>();
  for (const { view } of steps) {
    if (seen.has(view.viewIndex)) continue;
    seen.add(view.viewIndex);
    const page = view.layout.pages[view.files.indexOf(file)];
    if (!page) continue;
    const hit = cellAt(steps, view.viewIndex, [
      page.offsetX + u * page.scaledWidth,
      v,
    ]);
    if (hit !== null && (best === null || hit < best)) best = hit;
  }
  return best;
}

/**
 * Opens books and plays them on a canvas: guided from the book's walkthrough,
 * or page by page if it has none that can be played, and switches between the
 * two keeping the reader's place. Each `load` and each switch makes a new
 * `Player`; the reader keeps what must outlive it (the canvas size, the
 * renderer, the page sizes of the book).
 *
 * The book belongs to the caller: the reader never closes it, and it must stay
 * open while it is being read, until `load` of another book or `destroy`.
 *
 * Loading a book over a shown one clears the canvas at once. `destroy` leaves
 * it to the host.
 *
 * Only the newest request counts, among `load`, `setMode` and `destroy`.
 * Starting a load destroys the current player, and an older one still waiting
 * on the book stops quietly. Callbacks may call any method.
 */
export class Reader {
  private readonly onEvent: ((event: ReaderEvent) => void) | undefined;
  private readonly playerOptions: Omit<ReaderOptions, "onEvent" | "renderer">;
  private readonly rendererOption: Renderer | undefined;
  private readonly decodeWhole: (blob: Blob) => Promise<MeasuredImage>;
  private readonly measureAtLoad: boolean;
  private modeSwitchMsValue: number;
  /** Set while the guided player animates away to the page. */
  private exiting: Exit | null = null;
  /** One renderer for all players, so a switch can keep the picture. */
  private heldRenderer: HoldingRenderer | undefined;
  private open: OpenBook | null = null;
  private modeValue: ReaderMode | null = null;
  private stepCountValue = 0;
  private player: Player | null = null;
  /** The step the player was started at; where it is until it shows one. */
  private startIndex = 0;
  /** The last size given, hidden ones included; applied to each new player. */
  private size: { width: number; height: number; pixelRatio: number } | null =
    null;
  /** Counts requests that supersede a switch in progress. */
  private switchCount = 0;
  /**
   * The switch in progress, by its `switchCount` token. It counts only while
   * the token is current, so anything that supersedes or stops the switch
   * (which all bump `switchCount`) ends it without a reset of its own.
   */
  private switching: { token: number; mode: ReaderMode } | null = null;
  private destroyed = false;

  constructor(options: ReaderOptions) {
    const {
      onEvent,
      renderer,
      decodeWhole,
      measureAtLoad,
      modeSwitchMs,
      ...playerOptions
    } = options;
    this.onEvent = onEvent;
    this.decodeWhole = decodeWhole ?? ((blob) => createImageBitmap(blob));
    this.measureAtLoad = measureAtLoad ?? true;
    this.modeSwitchMsValue = switchMs(modeSwitchMs ?? DEFAULT_MODE_SWITCH_MS);
    this.rendererOption = renderer;
    this.playerOptions = playerOptions;
  }

  /**
   * How long a mode switch animates, in ms; 0 is a cut. A value that is
   * negative or not finite is stored as 0 (no error, as the player treats a
   * duration of 0 or less). Takes effect from the next switch.
   */
  get modeSwitchMs(): number {
    return this.modeSwitchMsValue;
  }

  set modeSwitchMs(value: number) {
    this.modeSwitchMsValue = switchMs(value);
  }

  /** The mode of the open book; null when there is none. */
  get mode(): ReaderMode | null {
    return this.modeValue;
  }

  /**
   * The mode the reader is heading for: the one asked of `setMode`, from the
   * moment it is called (so right after the call, before any await) until the
   * switch ends, however it ends; else the same as `mode`. A switch to page
   * mode takes time (`mode` is still "guided" until it ends). A host that
   * toggles modes should decide from this, so a second toggle during a switch
   * reverses it. Null when there is no book.
   */
  get targetMode(): ReaderMode | null {
    const { switching } = this;
    if (this.modeValue !== null && switching?.token === this.switchCount) {
      return switching.mode;
    }
    return this.modeValue;
  }

  /** Whether the open book has a walkthrough that can be played. */
  get canGuide(): boolean {
    return this.modeValue !== null && (this.open?.steps.length ?? 0) > 0;
  }

  /** The step shown or being animated to; null until the first is shown. */
  get index(): number | null {
    return this.player?.index ?? null;
  }

  get stepCount(): number {
    return this.stepCountValue;
  }

  get readingDirection(): ReadingDirection {
    return this.modeValue === null ? "ltr" : this.open!.direction;
  }

  /**
   * Opens a book, replacing the current one. Reads the sizes of all pages
   * first, reporting `measuring` events; `loaded` follows once they are in.
   * With `measureAtLoad: false` that applies only to a book that opens in page
   * mode; a guided book emits `loaded` at once and the first switch to page
   * mode reads the sizes. Resolves when it is open (or superseded); it does
   * not reject because of the book's contents: a bad walkthrough becomes page
   * mode (`fallback` of the `loaded` event) and an unreadable page is left
   * out (`page-skipped`).
   *
   * If `onEvent` throws, the remaining events are still delivered, the book is
   * open as usual, and the first error is rethrown at the end, as `Player`
   * does.
   */
  async load(source: ReaderBook): Promise<void> {
    if (this.destroyed) return;
    if (this.player) this.clearCanvas();
    const open: OpenBook = {
      source,
      direction: "ltr",
      walkthrough: undefined,
      missingFiles: undefined,
      steps: [],
      sizes: undefined,
      pageSizes: undefined,
      pageWalkthrough: undefined,
      skippedEmitted: 0,
      departure: undefined,
    };
    await this.delivering((out) => {
      // Inside `delivering`, so a throwing `onEvent` is handled like the rest.
      // Still runs synchronously: a newer request supersedes this one at once.
      this.reset(out);
      this.open = open;
      return this.openBook(open, out);
    });
  }

  /**
   * Switches between guided and page mode, keeping the place: the step maps to
   * its page and back. The page sizes were read by `load` unless it was
   * `measureAtLoad: false` with a guided book; then the first switch reads them
   * (without `measuring` events, the current mode staying usable meanwhile).
   * The first switch to page mode emits the `page-skipped` events. If no page
   * has a usable size, the reader stays in guided mode.
   *
   * Nothing happens with no book open, during a load, or for "guided" if the
   * book has no playable walkthrough. Asking for the current mode cancels a
   * switch in progress; during an animated switch to page mode that reverses
   * it. Asking for "page" while one is animating does nothing (see
   * `targetMode`). Errors from `onEvent` are handled as in `load`.
   */
  async setMode(mode: ReaderMode): Promise<void> {
    const { open } = this;
    if (this.destroyed || !open || this.modeValue === null) return;
    // Already on its way: restarting would drop the moves kept meanwhile (or,
    // while the page sizes are read, only repeat the work).
    if (mode === "page" && (this.exiting || this.targetMode === "page")) return;
    if (mode === this.modeValue) {
      this.switchCount++;
      this.reverseExit();
      return;
    }
    if (mode === "guided" && open.steps.length === 0) return;
    const token = ++this.switchCount;
    const switching = { token, mode };
    this.switching = switching;
    const live = (): boolean =>
      !this.destroyed && this.open === open && this.switchCount === token;
    try {
      await this.delivering((out) =>
        mode === "page"
          ? this.switchToPage(open, live, out)
          : this.switchToGuided(open, out),
      );
    } finally {
      // Ended without a swap (no usable page, stopped): back to `mode`.
      if (this.switching === switching) this.switching = null;
    }
  }

  /** How far the reader has zoomed in, as a multiple of the fit; 1 is fit. */
  get zoom(): number {
    return this.player?.zoom ?? 1;
  }

  /** As `Player.zoomAt`. Does nothing with no player. */
  zoomAt(x: number, y: number, factor: number): void {
    this.player?.zoomAt(x, y, factor);
  }

  /** As `Player.panBy`. */
  panBy(dx: number, dy: number): void {
    this.player?.panBy(dx, dy);
  }

  /** Returns to the fit camera. */
  resetZoom(): void {
    this.player?.resetZoom();
  }

  /** As `Player.settleZoom`; call it when a zoom gesture ends. */
  settleZoom(): void {
    this.player?.settleZoom();
  }

  /**
   * Whether `doubleTapAt` would act at (`x`, `y`), in CSS px from the player
   * element's top-left (as `zoomAt` takes them), right now. Changes nothing.
   */
  doubleTapTarget(x: number, y: number): boolean {
    return this.doubleTapAction(x, y) !== null;
  }

  /**
   * A double-tap at (`x`, `y`), in CSS px from the player element's top-left.
   * Zoomed in, in either mode: goes back to the fit, anywhere. At fit in page
   * mode: on a cell, starts guided mode at that cell. At fit in guided mode:
   * inside the current step's mask, switches to page mode on its page.
   * Ignored while a transition runs. Returns whether it acted. A mode switch
   * it starts runs on in the background; an error from the host's `onEvent`
   * during it goes to `globalThis.reportError` (else `console.error`), as there
   * is no caller to throw to.
   */
  doubleTapAt(x: number, y: number): boolean {
    const action = this.doubleTapAction(x, y);
    if (!action) return false;
    const { open } = this;
    if (action.type === "unzoom") {
      this.player!.resetZoom(this.modeSwitchMsValue);
    } else if (action.type === "page") {
      this.report(this.setMode("page"));
    } else {
      this.report(this.switchToGuidedAt(open!, action.step));
    }
    return true;
  }

  /** Sends a failure of a switch nobody awaits to the host's error reporting. */
  private report(work: Promise<void>): void {
    work.catch((error: unknown) => {
      if (typeof globalThis.reportError === "function") {
        globalThis.reportError(error);
      } else {
        console.error(error);
      }
    });
  }

  /**
   * During an animated switch to page mode the moves are kept, not sent to the
   * guided player (that would cancel the animation), and are applied to the
   * page player as soon as it exists, in order, as page-mode moves.
   */
  next(): void {
    if (this.exiting) this.exiting.moves.push({ type: "next" });
    else this.player?.next();
  }

  prev(): void {
    if (this.exiting) this.exiting.moves.push({ type: "prev" });
    else this.player?.previous();
  }

  /**
   * @throws RangeError if `stepIndex` is not a step index of the open book.
   *   During an animated switch to page mode the index is a guided step index;
   *   it is applied to the page player as the page of that step (dropped if
   *   that page is skipped and has no landing).
   */
  goTo(stepIndex: number): void {
    if (this.exiting) {
      if (
        !Number.isInteger(stepIndex) ||
        stepIndex < 0 ||
        stepIndex >= this.stepCountValue
      ) {
        throw new RangeError("index is not a step index");
      }
      this.exiting.moves.push({ type: "goTo", index: stepIndex });
    } else {
      this.player?.goTo(stepIndex);
    }
  }

  /** As `Player.restingTransform`. Null with no player. */
  restingTransform(): ViewTransform | null {
    return this.player?.restingTransform() ?? null;
  }

  /**
   * Swaps in an edited walkthrough for the open book without reloading its
   * pages. In guided mode the player shows step `stepIndex` of it at once, with
   * no transition, and emits `camera-settled` (as `Player.replaceWalkthrough`).
   * In page mode only the book's walkthrough is replaced, for the next switch
   * to guided mode. Does nothing with no open book.
   * @throws RangeError if `stepIndex` is not a step index of the new
   *   walkthrough; nothing changes then.
   */
  replaceWalkthrough(walkthrough: Walkthrough, stepIndex: number): void {
    const { open } = this;
    if (this.destroyed || !open) return;
    const steps = buildSteps(walkthrough, {
      missingFiles: open.missingFiles,
    });
    if (
      !Number.isInteger(stepIndex) ||
      stepIndex < 0 ||
      stepIndex >= steps.length
    ) {
      throw new RangeError("stepIndex is not a step index");
    }
    open.walkthrough = walkthrough;
    open.steps = steps;
    open.departure = undefined;
    // The player ends an animation away from its steps; the switch stops.
    this.exiting = null;
    if (this.modeValue !== "guided") return;
    this.stepCountValue = steps.length;
    this.player?.replaceWalkthrough(walkthrough, stepIndex);
  }

  /**
   * Sets the drawing size in CSS pixels, as `Player.resize` does (a size that
   * is not positive and finite hides the canvas). It is remembered for books
   * opened later.
   */
  resize(width: number, height: number, pixelRatio: number): void {
    if (this.destroyed) return;
    this.size = { width, height, pixelRatio };
    this.player?.resize(width, height, pixelRatio);
  }

  /** Frees the open book's pages. Nothing happens afterwards. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.reset(null);
  }

  /**
   * Blanks the canvas so the replaced book's last frame does not stay up while
   * the next one loads, or for good if it has nothing to show. Assigning the
   * width clears the backing store and keeps its size.
   */
  private clearCanvas(): void {
    const { canvas } = this.playerOptions;
    const { width } = canvas;
    canvas.width = width;
  }

  /** What a double-tap at the point does now; the one rule behind both methods. */
  private doubleTapAction(x: number, y: number): DoubleTapAction | null {
    const { player, open } = this;
    if (this.destroyed || !player || !open) return null;
    const point = player.screenToView([x, y]);
    if (!point) return null;
    if (player.zoom !== 1) return { type: "unzoom" };
    const shown =
      player.index === null ? undefined : player.steps[player.index];
    if (!shown) return null;
    if (this.modeValue === "guided") {
      const { x: bx, y: by, w, h } = shown.bounds;
      const inside =
        point[0] >= bx &&
        point[0] <= bx + w &&
        point[1] >= by &&
        point[1] <= by + h &&
        pointInPolygon(point, shown.mask);
      if (!inside) return null;
      // Page mode cannot start when every page was measured and none is
      // usable (see `switchToPage`); the tap must then stay a plain tap. If
      // the sizes are not read yet (`measureAtLoad: false`, before the first
      // switch) that is unknown without async work, so this stays optimistic.
      if (open.pageSizes && open.pageSizes.usable.length === 0) return null;
      return { type: "page" };
    }
    const step = cellOnPage(open.steps, shown, point);
    return step === null ? null : { type: "guided", step };
  }

  /** Where the reader is heading: the step it waits for, else the one shown. */
  private get place(): number {
    return this.player?.target ?? this.startIndex;
  }

  private get renderer(): HoldingRenderer {
    return (this.heldRenderer ??= new HoldingRenderer(
      this.rendererOption ?? new CanvasRenderer(this.playerOptions.canvas),
    ));
  }

  private isLive(open: OpenBook): boolean {
    return !this.destroyed && this.open === open;
  }

  /**
   * Drops the open book, if any, and any switch in progress. A dropped player
   * that was zoomed is reported as back at fit through `out`, right away, so
   * overlapping or failing loads cannot lose it. `destroy` passes none.
   */
  private reset(out: Delivery | null): void {
    this.dropPlayer(out);
    this.player = null;
    this.exiting = null;
    this.open = null;
    this.modeValue = null;
    this.stepCountValue = 0;
    this.switchCount++;
    this.heldRenderer?.release();
  }

  /**
   * Destroys the current player. A new one starts at fit, so if this one was
   * zoomed the host is told it is back at 1, once, as the player goes.
   */
  private dropPlayer(out: Delivery | null): void {
    const { player } = this;
    if (!player) return;
    const zoomed = player.zoom !== 1;
    player.destroy();
    this.player = null;
    if (zoomed) out?.emit({ type: "zoom", factor: 1 });
  }

  /**
   * Runs `work`. If callbacks throw, the work still finishes, the rest of the
   * events are delivered and the first error is rethrown at the end.
   */
  private async delivering(
    work: (out: Delivery) => Promise<void>,
  ): Promise<void> {
    let failure: { error: unknown } | undefined;
    const run = (action: () => void): void => {
      try {
        action();
      } catch (error) {
        failure ??= { error };
      }
    };
    await work({
      run,
      emit: (event) => run(() => this.onEvent?.(event)),
    });
    if (failure) throw failure.error;
  }

  private async openBook(open: OpenBook, out: Delivery): Promise<void> {
    const { source } = open;
    let fallback: ReaderFallback = { reason: "no-walkthrough" };
    let issues: Issue[] = [];
    let result: ParseResult | undefined;
    try {
      result = await source.readWalkthrough();
    } catch (cause) {
      fallback = { reason: "unreadable", cause };
    }
    if (!this.isLive(open)) return;

    if (result !== undefined) {
      issues = result.issues;
      if (!result.ok) {
        fallback = {
          reason: issues.some((i) => i.code === "unsupported_version")
            ? "unsupported-version"
            : "invalid",
        };
      } else {
        const { walkthrough } = result;
        const present = new Set(source.pages.map((p) => p.path));
        open.direction = walkthrough.readingDirection ?? "ltr";
        open.missingFiles = new Set(
          walkthrough.pages.map((p) => p.file).filter((f) => !present.has(f)),
        );
        open.steps = buildSteps(walkthrough, {
          missingFiles: open.missingFiles,
        });
        if (open.steps.length > 0) {
          open.walkthrough = walkthrough;
          // Sizes are read now, so the first switch to page mode is instant.
          // `page-skipped` still waits for that switch. Without
          // `measureAtLoad`, that switch reads them instead.
          if (this.measureAtLoad) {
            await this.readSizes(open, out);
            if (!this.isLive(open)) return;
          }
          const player = this.enter(open, "guided", 0, false, out);
          out.emit({
            type: "loaded",
            mode: "guided",
            stepCount: this.stepCountValue,
            issues,
            fallback: null,
            suggestPageMode: suggestPageMode(
              walkthrough.views.length,
              open.steps,
            ),
          });
          this.finish(player, out);
          return;
        }
        fallback = { reason: "unplayable" };
      }
    }

    const live = (): boolean => this.isLive(open);
    const sizes = await this.readSizes(open, out);
    if (!live() || !this.emitSkipped(open, sizes, out, live)) return;
    const player = this.enter(open, "page", 0, false, out);
    out.emit({
      type: "loaded",
      mode: "page",
      stepCount: this.stepCountValue,
      issues,
      fallback,
      suggestPageMode: false,
    });
    this.finish(player, out);
  }

  private async switchToPage(
    open: OpenBook,
    live: () => boolean,
    out: Delivery,
  ): Promise<void> {
    const sizes = await this.readSizes(open);
    if (!live() || !this.emitSkipped(open, sizes, out, live)) return;
    // Decided now, not when asked: the reader may have moved meanwhile.
    const step = this.place;
    const usable = sizes.usable.map((p) => p.file);
    const index = pageLanding(
      stepPage(open.steps[step]!),
      open.source.pages.map((p) => p.path),
      usable,
    );
    if (index === null) return;
    open.departure = { step, page: usable[index]! };
    const exit = await this.animateExit(open, usable[index]!, live);
    if (exit === false) return;
    // With an animation, the mode event comes at the swap, when the camera has
    // reached the page; until then the reader is still in guided mode.
    const player = this.enter(open, "page", index, true, out);
    out.emit({ type: "mode", mode: "page", stepCount: this.stepCountValue });
    this.finish(player, out);
    if (exit && player) {
      for (const move of exit.moves) {
        // A callback may have replaced the player.
        if (this.player !== player) break;
        // Each move on its own, so a throwing callback keeps the rest.
        if (move.type === "next") out.run(() => player.next());
        else if (move.type === "prev") out.run(() => player.previous());
        else {
          // The host still counted guided steps when this was asked, so it
          // lands on that step's page, as the switch itself does.
          const to = pageLanding(
            stepPage(open.steps[move.index]!),
            open.source.pages.map((p) => p.path),
            usable,
          );
          if (to !== null) out.run(() => player.goTo(to));
        }
      }
    }
  }

  /**
   * Animates the guided player to the full page `file`. Returns the moves
   * asked meanwhile if it arrived, null if there was nothing to animate (the
   * switch is a cut), false if the switch must stop: it was superseded or
   * cancelled, so nothing is swapped and the buffered moves are dropped.
   */
  private async animateExit(
    open: OpenBook,
    file: string,
    live: () => boolean,
  ): Promise<Exit | null | false> {
    const { player } = this;
    const ms = this.modeSwitchMsValue;
    // The view on screen: `place` may be a target still loading in another
    // view, which cannot be drawn yet.
    const view =
      player && this.modeValue === "guided"
        ? open.steps[player.index ?? this.place]?.view
        : undefined;
    const slice = ms > 0 && view ? pageSliceStep(view, file) : null;
    if (!player || !slice) return null;
    if (this.restsOn(open, player, slice)) return null;
    // A switch that replaces one still animating keeps the moves it gathered.
    const exit: Exit = { moves: this.exiting?.moves ?? [] };
    this.exiting = exit;
    const reached = await player.exitTo(slice, ms);
    if (this.exiting === exit) this.exiting = null;
    return reached && live() ? exit : false;
  }

  /** Whether `player` is at rest, unzoomed, on a step equal to `slice`. */
  private restsOn(open: OpenBook, player: Player, slice: Step): boolean {
    const shown = player.index === null ? undefined : open.steps[player.index];
    if (!shown || shown.view !== slice.view) return false;
    if (player.restingTransform() === null || player.zoom !== 1) return false;
    if (player.target !== player.index) return false;
    const a = shown.bounds;
    const b = slice.bounds;
    return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  }

  /**
   * A switch to page mode that is animating away is turned back: the guided
   * player returns to the step it left, and the moves kept meanwhile are
   * dropped, as they were meant for a page the reader no longer goes to. Their
   * target would be the guided player now, where the reader can ask again.
   */
  private reverseExit(): void {
    if (!this.exiting) return;
    this.exiting = null;
    const { player } = this;
    if (player && player.index !== null) player.goTo(player.index);
  }

  private async switchToGuided(open: OpenBook, out: Delivery): Promise<void> {
    const { usable } = open.pageSizes!;
    const page = usable[this.place]!.file;
    const step = stepLanding(
      page,
      open.source.pages.map((p) => p.path),
      open.steps,
      open.departure,
    );
    this.enterGuided(open, step ?? 0, out);
  }

  /**
   * Switches from page mode to guided mode at `step`, as `switchToGuided`
   * does at its landing step. Supersedes a switch in progress. The departure
   * is kept: it records where guided mode was left, and nothing leaves it.
   */
  private switchToGuidedAt(open: OpenBook, step: number): Promise<void> {
    ++this.switchCount;
    return this.delivering(async (out) => this.enterGuided(open, step, out));
  }

  private enterGuided(open: OpenBook, step: number, out: Delivery): void {
    // From page mode, the camera starts on the page shown and moves to the
    // step; the page is a full-page step of the guided view it is in.
    const ms = this.modeSwitchMsValue;
    const file =
      this.modeValue === "page"
        ? open.pageSizes?.usable[this.place]?.file
        : undefined;
    const view = open.steps[step]?.view;
    const slice =
      ms > 0 && file !== undefined && view ? pageSliceStep(view, file) : null;
    const fromCamera = slice ? this.zoomedPageCamera(file!, slice) : undefined;
    const player = this.enter(
      open,
      "guided",
      step,
      true,
      out,
      slice ? { step: slice, durationMs: ms, fromCamera } : undefined,
    );
    out.emit({ type: "mode", mode: "guided", stepCount: this.stepCountValue });
    this.finish(player, out);
  }

  /**
   * The camera of a zoomed page player, in the space of the guided view's
   * slice `slice` of `file`, so the switch starts from what is on screen.
   * Undefined (the entry starts from the slice's fit) unless the page player
   * is zoomed and at rest on the page it shows: during a page turn it crosses
   * page views, whose spaces have no relation to the guided view's.
   */
  private zoomedPageCamera(file: string, slice: Step): Camera | undefined {
    const { player, size } = this;
    if (this.modeValue !== "page" || !player || !size) return undefined;
    const { index } = player;
    if (index === null || player.target !== index || player.zoom <= 1) {
      return undefined;
    }
    const view = player.steps[index]?.view;
    const at = view ? pageSliceStep(view, file) : null;
    const transform = player.restingTransform();
    if (!at || !transform) return undefined;
    const center = transform.screenToView([size.width / 2, size.height / 2]);
    const camera = mapSliceCamera({ center, zoom: transform.zoom }, at, slice);
    return camera ?? undefined;
  }

  /**
   * Reads the sizes of all pages, once per book. Progress goes to `out` as
   * `measuring` events, only for the call that starts the read (`load`); later
   * calls share the result silently.
   */
  private readSizes(open: OpenBook, out?: Delivery): Promise<PageSizes> {
    if (open.sizes) return open.sizes;
    const total = open.source.pages.length;
    const report = (done: number): void => {
      if (out && this.isLive(open))
        out.emit({ type: "measuring", done, total });
    };
    report(0);
    return (open.sizes = this.readAllSizes(open, report).then(
      (sizes) => (open.pageSizes = sizes),
    ));
  }

  /**
   * Reads the size of every page, a few at a time. Both lists keep page order.
   * A page whose header gives no size is read and decoded for it, two at a
   * time; one whose header read fails is skipped. Stops starting reads once the
   * book is replaced or the reader destroyed. `onProgress` gets the number of
   * pages settled so far each time one settles (measured or failed).
   */
  private async readAllSizes(
    open: OpenBook,
    onProgress: (done: number) => void,
  ): Promise<PageSizes> {
    const { pages } = open.source;
    const sizes: (SizedPage | null)[] = pages.map(() => null);
    const causes = new Map<number, unknown>();
    const measuring: Promise<void>[] = [];
    const slot = slots(MEASURE_CONCURRENCY);
    let settled = 0;
    const settle = (): void => onProgress(++settled);

    /** Never rejects; a failure becomes the page's cause. */
    const measure = async (i: number): Promise<void> => {
      const { path } = pages[i]!;
      await slot.acquire();
      try {
        if (!this.isLive(open)) return;
        const blob = await open.source.readPage(path);
        if (!this.isLive(open)) return;
        const image = await this.decodeWhole(blob);
        try {
          const { width, height } = image;
          if (isSize(width) && isSize(height)) {
            sizes[i] = { file: path, width, height };
          }
        } finally {
          image.close();
        }
      } catch (cause) {
        causes.set(i, cause);
      } finally {
        slot.release();
        settle();
      }
    };

    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < pages.length && this.isLive(open)) {
        const i = next++;
        const { path } = pages[i]!;
        let size;
        try {
          size = await open.source.readPageSize(path);
        } catch (cause) {
          causes.set(i, cause);
          settle();
          continue;
        }
        if (size && isSize(size.width) && isSize(size.height)) {
          sizes[i] = { file: path, width: size.width, height: size.height };
          settle();
        } else {
          measuring.push(measure(i));
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(PAGE_SIZE_CONCURRENCY, pages.length) },
        () => worker(),
      ),
    );
    await Promise.all(measuring);

    const result: PageSizes = { usable: [], skipped: [] };
    pages.forEach(({ path }, i) => {
      const size = sizes[i];
      if (size) result.usable.push(size);
      else result.skipped.push({ file: path, cause: causes.get(i) });
    });
    return result;
  }

  /**
   * Emits the `page-skipped` events not yet emitted for this book. Returns
   * false if `live` turned false meanwhile; the rest follow on the next call.
   */
  private emitSkipped(
    open: OpenBook,
    sizes: PageSizes,
    out: Delivery,
    live: () => boolean,
  ): boolean {
    while (open.skippedEmitted < sizes.skipped.length) {
      const { file, cause } = sizes.skipped[open.skippedEmitted++]!;
      out.emit({ type: "page-skipped", file, cause });
      if (!live()) return false;
    }
    return true;
  }

  /**
   * Makes a new player for `mode` the current one, and returns it; the getters
   * describe it from now on. `hold` keeps the old picture until the new player
   * has one. Null if there is nothing to play.
   */
  private enter(
    open: OpenBook,
    mode: ReaderMode,
    startIndex: number,
    hold: boolean,
    out: Delivery,
    enterFrom?: { step: Step; durationMs: number; fromCamera?: Camera },
  ): Player | null {
    const guided = mode === "guided";
    const pages = open.pageSizes?.usable ?? [];
    this.dropPlayer(out);
    this.modeValue = mode;
    this.startIndex = startIndex;
    this.stepCountValue = guided ? open.steps.length : pages.length;
    // Nothing to play: no player, so nothing draws; `load` has cleared the canvas.
    if (this.stepCountValue === 0) return null;
    if (hold) this.renderer.hold();
    const walkthrough = guided
      ? open.walkthrough!
      : (open.pageWalkthrough ??= buildPageWalkthrough(pages, {
          readingDirection: open.direction,
        }));
    const player: Player = new Player({
      ...this.playerOptions,
      renderer: this.renderer,
      walkthrough,
      source: { readPage: (path) => open.source.readPage(path) },
      missingFiles: guided ? open.missingFiles : undefined,
      startIndex,
      enterFrom,
      onEvent: (event) => {
        if (this.player !== player) return;
        // Nothing shown and nothing left to try: the held picture of the other
        // mode would stay up for good.
        if (event.type === "error" && player.target === null) {
          if (this.renderer.release()) this.clearCanvas();
        }
        this.forward(mode, event);
      },
    });
    this.player = player;
    return player;
  }

  private forward(mode: ReaderMode, event: PlayerEvent): void {
    if (event.type !== "step") {
      this.onEvent?.(event);
      return;
    }
    const { step } = event;
    this.onEvent?.({
      type: "position",
      mode,
      index: event.index,
      stepCount: this.stepCountValue,
      viewIndex: step.view.viewIndex,
      cellIndex: step.cellIndex,
      files: step.view.files,
      step,
    });
  }

  /**
   * Gives a new player the canvas size, which starts its loading. Skipped if
   * a callback replaced the player meanwhile.
   */
  private finish(player: Player | null, out: Delivery): void {
    const { size } = this;
    if (!player || !size || this.player !== player) return;
    out.run(() => player.resize(size.width, size.height, size.pixelRatio));
  }
}
