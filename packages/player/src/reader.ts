import type {
  Issue,
  ParseResult,
  ReadingDirection,
  Walkthrough,
} from "@panelwalker/format";
import { pointInPolygon, type Camera, type Point } from "@panelwalker/geometry";
import { CanvasRenderer } from "./canvas-renderer.js";
import { HoldingRenderer } from "./holding-renderer.js";
import {
  pageLanding,
  mapSliceCamera,
  pageSliceStep,
  pageStep,
  stepLanding,
  stepPage,
  suggestPageMode,
  type GuidedDeparture,
} from "./mode-position.js";
import { cellAt } from "./hit-test.js";
import { PageSizer, type PageSizeState } from "./page-sizer.js";
import { buildPageWalkthrough } from "./page-walkthrough.js";
import {
  Player,
  type PlayerEvent,
  type PlayerOptions,
  type ViewTransform,
} from "./player.js";
import type { Renderer } from "./renderer.js";
import { buildSteps, type Step } from "./steps.js";
import { checkPadding, DEFAULT_PADDING } from "./transition.js";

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
   * A book is open; its first step may still be loading. `stepCount` is 0 if
   * the book has no pages. In page mode it counts every page, also those that
   * turn out to be unreadable, which are skipped with an `error` event. `issues` are the walkthrough's parse issues, empty if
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
   * Whether the page sizes of a book opened in guided mode are read in the
   * background from the start, so a switch to page mode need not wait.
   * Default: `true`. With `false` they are read from the first switch to page
   * mode on. A book that opens in page mode always reads them.
   */
  measureAtLoad?: boolean;
  /**
   * How long a switch between guided and page mode animates, in ms: the camera
   * moves between the step and the full page, instead of cutting. Default:
   * 400. 0 cuts at once. A value that is negative or not finite counts as 0.
   * Can be changed later with `Reader.modeSwitchMs`. To turn off all motion,
   * for a reader who prefers it reduced, use `animate`.
   */
  modeSwitchMs?: number;
  /**
   * Whether anything moves. With `false` every move between steps or pages,
   * mode switch and zoom reset is a cut, whatever `speed` and `modeSwitchMs`
   * say. Default: `true`. Can be changed later with `Reader.animate`.
   */
  animate?: boolean;
  /**
   * How fast guided mode moves between steps, as a multiple of the
   * walkthrough's own pace: 2 takes half the time. Page turns and mode
   * switches keep theirs, but reversing a guided-to-page switch is a move back
   * to the step, at this pace. Default: 1. Can be changed later with
   * `Reader.speed`.
   */
  speed?: number;
}

/** The default of `ReaderOptions.modeSwitchMs`. */
const DEFAULT_MODE_SWITCH_MS = 400;

/**
 * A move asked of the reader during an animated exit from guided mode. A
 * goTo index is a guided step index, translated to a page when replayed; a
 * goToPage index is a page already.
 */
type BufferedMove =
  | { type: "next" }
  | { type: "prev" }
  | { type: "goTo"; index: number }
  | { type: "goToPage"; index: number };

/** An animated guided-to-page switch waiting for the camera to arrive. */
interface Exit {
  /** Moves asked meanwhile, to apply to the page player once it exists. */
  moves: BufferedMove[];
}

/** A mode switch in progress. */
interface Switching {
  token: number;
  mode: ReaderMode;
  /**
   * The page asked of `goToPage` while a switch to page mode waits for a page
   * size, to land on instead of the step's page. Null if none was.
   */
  page: number | null;
}

function checkSpeed(speed: number): number {
  if (speed > 0 && speed < Infinity) return speed;
  throw new RangeError("speed must be positive");
}

function switchMs(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Stands in for the size of a page that is not measured yet. */
const UNMEASURED_SIZE = { width: 2, height: 3 };

/** Where to open a book; see `Reader.load`. */
export interface ReaderStart {
  mode: ReaderMode;
  index: number;
}

export interface LoadOptions {
  /**
   * Opens the book here instead of at its first step. A mode the book cannot
   * be read in is ignored, along with its index; an index past the end opens
   * the last step.
   */
  start?: ReaderStart;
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
  /** The page files in book order. */
  files: string[];
  sizer: PageSizer;
  /** Whether the sizes are being read; see `measureAtLoad`. */
  measuring: boolean;
  /** How many pages turned out to have no usable size. */
  failedCount: number;
  /** Called when the size of the page is known or has failed. */
  sizeWaiters: Map<number, (() => void)[]>;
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
  private animateValue: boolean;
  private speedValue: number;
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
  private switching: Switching | null = null;
  private destroyed = false;

  constructor(options: ReaderOptions) {
    const {
      onEvent,
      renderer,
      decodeWhole,
      measureAtLoad,
      modeSwitchMs,
      animate,
      speed,
      ...playerOptions
    } = options;
    this.onEvent = onEvent;
    this.decodeWhole = decodeWhole ?? ((blob) => createImageBitmap(blob));
    this.measureAtLoad = measureAtLoad ?? true;
    this.modeSwitchMsValue = switchMs(modeSwitchMs ?? DEFAULT_MODE_SWITCH_MS);
    this.animateValue = animate ?? true;
    this.speedValue = checkSpeed(speed ?? 1);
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

  /** Whether anything moves; see `ReaderOptions`. Applies from the next move. */
  get animate(): boolean {
    return this.animateValue;
  }

  set animate(value: boolean) {
    this.animateValue = value;
    this.applyPace();
  }

  /**
   * How fast guided mode moves between steps; see `ReaderOptions`. Applies
   * from the next move.
   * @throws RangeError if it is not positive and finite.
   */
  get speed(): number {
    return this.speedValue;
  }

  set speed(value: number) {
    this.speedValue = checkSpeed(value);
    this.applyPace();
  }

  /** What to multiply the player's step durations by in `mode`. */
  private pace(mode: ReaderMode | null): number {
    if (!this.animateValue) return 0;
    return mode === "guided" ? 1 / this.speedValue : 1;
  }

  private applyPace(): void {
    if (this.player) this.player.durationScale = this.pace(this.modeValue);
  }

  /** How long a mode switch or zoom reset takes now. */
  private get switchDuration(): number {
    return this.animateValue ? this.modeSwitchMsValue : 0;
  }

  /**
   * Camera padding in both modes, as in `Player.padding`: a new value applies
   * at once, keeps the reader's place, and is used for books opened later.
   * @throws RangeError if it is not from 0 to below 0.5.
   */
  get padding(): number {
    return this.playerOptions.padding ?? DEFAULT_PADDING;
  }

  set padding(value: number) {
    this.playerOptions.padding = checkPadding(value);
    if (this.player) this.player.padding = value;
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

  /** How many pages the open book has, in either mode; 0 when there is none. */
  get pageCount(): number {
    return this.modeValue === null ? 0 : this.open!.files.length;
  }

  /**
   * The page the reader is at or heading for, as an index into the book's
   * pages, in either mode. Null when there is none.
   */
  get pageIndex(): number | null {
    const { open, place } = this;
    if (!open || this.modeValue === null) return null;
    const asked = this.waitingSwitch?.page ?? null;
    if (asked !== null) return asked;
    const step = open.steps[place];
    const index =
      this.modeValue === "page"
        ? place
        : step
          ? open.files.indexOf(stepPage(step))
          : -1;
    return index in open.files ? index : null;
  }

  get readingDirection(): ReadingDirection {
    return this.modeValue === null ? "ltr" : this.open!.direction;
  }

  /**
   * Opens a book, replacing the current one, at `options.start` or its first
   * step. Resolves when it is open (or superseded), which does not wait for
   * any page: the first `position` event says the first page is ready. The
   * page sizes are read in the background, outward from the current page.
   * It does not reject because of the book's contents: a bad walkthrough
   * becomes page mode (`fallback` of the `loaded` event) and an unreadable page
   * is skipped when the reader gets to it (`error`).
   *
   * If `onEvent` throws, the remaining events are still delivered, the book is
   * open as usual, and the first error is rethrown at the end, as `Player`
   * does.
   */
  async load(source: ReaderBook, options: LoadOptions = {}): Promise<void> {
    if (this.destroyed) return;
    if (this.player) this.clearCanvas();
    const open = this.newBook(source);
    await this.delivering((out) => {
      // Inside `delivering`, so a throwing `onEvent` is handled like the rest.
      // Still runs synchronously: a newer request supersedes this one at once.
      this.reset(out);
      this.open = open;
      return this.openBook(open, options.start, out);
    });
  }

  /**
   * Switches between guided and page mode, keeping the place: the step maps to
   * its page and back. A switch to page mode waits for the size of the page it
   * lands on, if that is not known yet, the current mode staying usable
   * meanwhile. A page without a usable size is reported with an `error` event
   * (`viewIndex` is its page index) and the switch lands on the next page that
   * has one, else the closest earlier one. If there is none, the reader stays
   * in guided mode.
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
    const switching: Switching = { token, mode, page: null };
    this.switching = switching;
    const live = (): boolean =>
      !this.destroyed && this.open === open && this.switchCount === token;
    try {
      await this.delivering((out) =>
        mode === "page"
          ? this.switchToPage(open, switching, live, out)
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

  /** As `Player.setCamera`. Does nothing with no player. */
  setCamera(camera: Camera): void {
    this.player?.setCamera(camera);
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
      this.player!.resetZoom(this.switchDuration);
    } else if (action.type === "page") {
      this.report(this.setMode("page"));
    } else {
      this.report(this.switchToGuidedAt(open!, action.step));
    }
    return true;
  }

  /** Sends a failure of a switch nobody awaits to the host's error reporting. */
  private report(work: Promise<void>): void {
    work.catch((error: unknown) => this.reportError(error));
  }

  private reportError(error: unknown): void {
    if (typeof globalThis.reportError === "function") {
      globalThis.reportError(error);
    } else {
      console.error(error);
    }
  }

  /**
   * During an animated switch to page mode the moves are kept, not sent to the
   * guided player (that would cancel the animation), and are applied to the
   * page player as soon as it exists, in order, as page-mode moves.
   */
  next(): void {
    if (this.exiting) this.exiting.moves.push({ type: "next" });
    else if (!this.turnAskedPage(1)) {
      this.player?.next();
      this.aimSizes();
    }
  }

  prev(): void {
    if (this.exiting) this.exiting.moves.push({ type: "prev" });
    else if (!this.turnAskedPage(-1)) {
      this.player?.previous();
      this.aimSizes();
    }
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
      const waiting = this.waitingSwitch;
      if (waiting) waiting.page = null;
      this.aimSizes();
    }
  }

  /**
   * Goes to a page of the book, in either mode. In guided mode that is the
   * page's first step. Returns false, and stays, if guided mode never shows the
   * page, or with no open book. During a switch to page mode the page is shown
   * when the switch ends.
   * @throws RangeError if `pageIndex` is not a page index of the open book.
   */
  goToPage(pageIndex: number): boolean {
    const { open } = this;
    if (!open || this.modeValue === null) return false;
    if (!(pageIndex in open.files)) {
      throw new RangeError("index is not a page index");
    }
    if (this.exiting) {
      this.exiting.moves.push({ type: "goToPage", index: pageIndex });
      return true;
    }
    const waiting = this.waitingSwitch;
    if (waiting) {
      waiting.page = pageIndex;
      this.aimSizes();
      return true;
    }
    const index =
      this.modeValue === "page"
        ? pageIndex
        : pageStep(open.files[pageIndex]!, open.steps);
    if (index === null) return false;
    this.goTo(index);
    return true;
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
      // Page mode cannot start once every page is known to have no usable size
      // (see `switchToPage`); the tap must then stay a plain tap. Until all
      // are measured this stays optimistic.
      if (open.failedCount === open.files.length) return null;
      return { type: "page" };
    }
    const step = cellOnPage(open.steps, shown, point);
    return step === null ? null : { type: "guided", step };
  }

  /** Where the reader is heading: the step it waits for, else the one shown. */
  private get place(): number {
    return this.player?.target ?? this.startIndex;
  }

  /** The switch to page mode waiting for a page size, before it animates. */
  private get waitingSwitch(): Switching | null {
    return this.modeValue === "guided" &&
      this.targetMode === "page" &&
      !this.exiting
      ? this.switching
      : null;
  }

  /**
   * Turns the page that a waiting switch was asked to land on. False if there
   * is none: the move is the player's then.
   */
  private turnAskedPage(by: 1 | -1): boolean {
    const waiting = this.waitingSwitch;
    if (!waiting || waiting.page === null) return false;
    waiting.page = Math.max(0, Math.min(waiting.page + by, this.pageCount - 1));
    this.aimSizes();
    return true;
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
    if (this.open) {
      this.open.sizer.stop();
      // Whoever waits finds the book gone.
      for (const file of this.open.files.keys()) this.wake(this.open, file);
    }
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

  private newBook(source: ReaderBook): OpenBook {
    const files = source.pages.map((p) => p.path);
    const open: OpenBook = {
      source,
      direction: "ltr",
      walkthrough: undefined,
      missingFiles: undefined,
      steps: [],
      files,
      sizer: new PageSizer({
        files,
        readSize: (file) => source.readPageSize(file),
        decodeSize: async (file) => {
          const blob = await source.readPage(file);
          if (!this.isLive(open)) throw new Error("The book was replaced");
          const image = await this.decodeWhole(blob);
          try {
            return { width: image.width, height: image.height };
          } finally {
            image.close();
          }
        },
        onSettled: (index) => this.sizeSettled(open, index),
      }),
      measuring: this.measureAtLoad,
      failedCount: 0,
      sizeWaiters: new Map(),
      departure: undefined,
    };
    return open;
  }

  private async openBook(
    open: OpenBook,
    start: ReaderStart | undefined,
    out: Delivery,
  ): Promise<void> {
    const { source } = open;
    let fallback: ReaderFallback | null = { reason: "no-walkthrough" };
    let issues: Issue[] = [];
    let suggest = false;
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
          fallback = null;
          suggest = suggestPageMode(walkthrough.views.length, open.steps);
        } else {
          fallback = { reason: "unplayable" };
        }
      }
    }

    const mode =
      open.steps.length > 0 && start?.mode !== "page" ? "guided" : "page";
    const count = mode === "guided" ? open.steps.length : open.files.length;
    const index =
      start?.mode === mode && Number.isInteger(start.index)
        ? Math.max(0, Math.min(start.index, count - 1))
        : 0;
    const player = this.enter(open, mode, index, false, out);
    out.emit({
      type: "loaded",
      mode,
      stepCount: this.stepCountValue,
      issues,
      fallback,
      suggestPageMode: mode === "guided" && suggest,
    });
    this.finish(player, out);
  }

  private async switchToPage(
    open: OpenBook,
    switching: Switching,
    live: () => boolean,
    out: Delivery,
  ): Promise<void> {
    const failed = (i: number): boolean =>
      open.sizer.state(i).status === "failed";
    /** The page to show for `page`, passing over failed ones. */
    const usable = (page: string): number | null =>
      pageLanding(page, open.files, (i) => !failed(i));
    const landing = (step: number): number | null =>
      usable(stepPage(open.steps[step]!));
    open.measuring = true;
    let step: number;
    let wanted: number | null;
    let index: number | null;
    for (;;) {
      // Decided anew after each wait: the reader may have moved meanwhile.
      // There is always one wait, so a request made right after this one can
      // still stop the switch.
      step = this.place;
      wanted = switching.page;
      index = wanted === null ? landing(step) : usable(open.files[wanted]!);
      await (index === null ? Promise.resolve() : this.sizeOf(open, index));
      if (!live()) return;
      if (this.place !== step || switching.page !== wanted) continue;
      if (index === null || !failed(index)) break;
    }
    const asked = wanted ?? open.files.indexOf(stepPage(open.steps[step]!));
    const passed = asked === index ? undefined : open.sizer.state(asked);
    const reportPassed = (): void => {
      if (passed?.status !== "failed") return;
      const { cause } = passed;
      const file = open.files[asked]!;
      out.emit({ type: "error", viewIndex: asked, file, cause });
    };
    if (index === null) {
      reportPassed();
      return;
    }
    const page = open.files[index]!;
    // On a page asked for, the step left behind is not the place to resume.
    open.departure = wanted === null ? { step, page } : undefined;
    const exit = await this.animateExit(open, page, live);
    if (exit === false) return;
    // With an animation, the mode event comes at the swap, when the camera has
    // reached the page; until then the reader is still in guided mode.
    const player = this.enter(open, "page", index, true, out);
    out.emit({ type: "mode", mode: "page", stepCount: this.stepCountValue });
    reportPassed();
    this.finish(player, out);
    if (exit && player) {
      for (const move of exit.moves) {
        // A callback may have replaced the player.
        if (this.player !== player) break;
        // Each move on its own, so a throwing callback keeps the rest.
        if (move.type === "next") out.run(() => player.next());
        else if (move.type === "prev") out.run(() => player.previous());
        else if (move.type === "goToPage") {
          out.run(() => player.goTo(move.index));
        } else {
          // The host still counted guided steps when this was asked, so it
          // lands on that step's page, as the switch itself does.
          const to = landing(move.index);
          if (to !== null) out.run(() => player.goTo(to));
        }
      }
      this.aimSizes();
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
    const ms = this.switchDuration;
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
    const page = open.files[this.place]!;
    const step = stepLanding(page, open.files, open.steps, open.departure);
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
    const ms = this.switchDuration;
    const file = this.modeValue === "page" ? open.files[this.place] : undefined;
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

  /** Reads the page sizes outward from the page the reader is heading for. */
  private aimSizes(): void {
    const { open } = this;
    if (!open?.measuring || this.modeValue === null) return;
    open.sizer.aim(this.pageIndex ?? 0);
  }

  /**
   * Resolves once the size of page `index` is known or has failed, reading it
   * next, or once the book is replaced.
   */
  private sizeOf(open: OpenBook, index: number): Promise<void> {
    if (open.sizer.state(index).status !== "unknown") return Promise.resolve();
    return new Promise((resolve) => {
      const waiters = open.sizeWaiters.get(index) ?? [];
      waiters.push(resolve);
      open.sizeWaiters.set(index, waiters);
      open.sizer.aim(index);
    });
  }

  private wake(open: OpenBook, index: number): void {
    const waiters = open.sizeWaiters.get(index) ?? [];
    open.sizeWaiters.delete(index);
    for (const resolve of waiters) resolve();
  }

  private sizeSettled(open: OpenBook, index: number): void {
    if (!this.isLive(open)) return;
    const state = open.sizer.state(index);
    if (state.status === "failed") open.failedCount++;
    this.wake(open, index);
    if (this.modeValue !== "page" || !this.player) return;
    try {
      this.passSize(this.player, open.files[index]!, state);
    } catch (error) {
      // From the host's `onEvent`; there is no caller to throw to.
      this.reportError(error);
    }
  }

  private passSize(player: Player, file: string, state: PageSizeState): void {
    if (state.status === "known") player.setPageSize(file, state.size);
    else if (state.status === "failed") player.failPage(file, state.cause);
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
    const { files, sizer } = open;
    this.dropPlayer(out);
    this.modeValue = mode;
    this.startIndex = startIndex;
    this.stepCountValue = guided ? open.steps.length : files.length;
    // Nothing to play: no player, so nothing draws; `load` has cleared the canvas.
    if (this.stepCountValue === 0) return null;
    if (hold) this.renderer.hold();
    const walkthrough = guided
      ? open.walkthrough!
      : buildPageWalkthrough(
          files.map((file, i) => {
            const state = sizer.state(i);
            const size =
              state.status === "known" ? state.size : UNMEASURED_SIZE;
            return { file, width: size.width, height: size.height };
          }),
          { readingDirection: open.direction },
        );
    const player: Player = new Player({
      ...this.playerOptions,
      durationScale: this.pace(mode),
      renderer: this.renderer,
      walkthrough,
      source: { readPage: (path) => open.source.readPage(path) },
      missingFiles: guided ? open.missingFiles : undefined,
      unmeasured: guided
        ? undefined
        : files.filter((_, i) => sizer.state(i).status !== "known"),
      startIndex,
      enterFrom,
      onEvent: (event) => {
        if (this.player !== player) return;
        // Nothing shown and nothing left to try: the held picture of the other
        // mode would stay up for good.
        if (event.type === "error" && player.target === null) {
          if (this.renderer.release()) this.clearCanvas();
        }
        // The player may have moved on by itself, past a failed page.
        this.aimSizes();
        this.forward(mode, event);
      },
    });
    this.player = player;
    if (!guided) {
      open.measuring = true;
      files.forEach((file, i) => {
        const state = sizer.state(i);
        if (state.status === "failed") this.passSize(player, file, state);
      });
    }
    this.aimSizes();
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
