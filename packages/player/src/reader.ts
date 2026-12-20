import type {
  Issue,
  ParseResult,
  ReadingDirection,
  Walkthrough,
} from "@cellwalker/format";
import { buildPageWalkthrough } from "./page-walkthrough.js";
import { Player, type PlayerEvent, type PlayerOptions } from "./player.js";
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
   * A book is open. `stepCount` is 0 if nothing in it can be shown. `issues`
   * are the walkthrough's parse issues, empty if there were none.
   */
  | {
      type: "loaded";
      mode: ReaderMode;
      stepCount: number;
      issues: Issue[];
      fallback: ReaderFallback | null;
    }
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
  | Exclude<PlayerEvent, { type: "step" }>;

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
}

/** Page sizes read at once; headers are small, so a few in flight are enough. */
const PAGE_SIZE_CONCURRENCY = 6;

function isSize(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * Opens books and plays them on a canvas: guided from the book's walkthrough,
 * or page by page if it has none that can be played. Each `load` makes a new
 * `Player`; the reader keeps what must outlive it (the canvas size).
 *
 * The book belongs to the caller: the reader never closes it, and it must stay
 * open while it is being read, until `load` of another book or `destroy`.
 *
 * Loading a book over a shown one clears the canvas at once. `destroy` leaves
 * it to the host.
 *
 * Only the newest `load` counts. Starting one destroys the current player, and
 * an older load still waiting on the book stops quietly. Callbacks may call
 * any method.
 */
export class Reader {
  private readonly onEvent: ((event: ReaderEvent) => void) | undefined;
  private readonly playerOptions: Omit<ReaderOptions, "onEvent">;
  private modeValue: ReaderMode | null = null;
  private stepCountValue = 0;
  private directionValue: ReadingDirection = "ltr";
  private player: Player | null = null;
  /** The last size given, hidden ones included; applied to each new player. */
  private size: { width: number; height: number; pixelRatio: number } | null =
    null;
  /** Counts loads, to tell the newest from the ones it superseded. */
  private loadCount = 0;
  private destroyed = false;

  constructor(options: ReaderOptions) {
    const { onEvent, ...playerOptions } = options;
    this.onEvent = onEvent;
    this.playerOptions = playerOptions;
  }

  /** The mode of the open book; null when there is none. */
  get mode(): ReaderMode | null {
    return this.modeValue;
  }

  /** The step shown or being animated to; null until the first is shown. */
  get index(): number | null {
    return this.player?.index ?? null;
  }

  get stepCount(): number {
    return this.stepCountValue;
  }

  get readingDirection(): ReadingDirection {
    return this.directionValue;
  }

  /**
   * Opens a book, replacing the current one. Resolves when it is open (or
   * superseded); it does not reject because of the book's contents: a bad
   * walkthrough becomes page mode (`fallback` of the `loaded` event) and an
   * unreadable page is left out (`page-skipped`).
   *
   * If `onEvent` throws, the remaining events are still delivered, the book is
   * open as usual, and the first error is rethrown at the end, as `Player`
   * does.
   */
  async load(book: ReaderBook): Promise<void> {
    if (this.destroyed) return;
    const id = ++this.loadCount;
    if (this.player) this.clearCanvas();
    this.reset();
    let failure: { error: unknown } | undefined;
    const attempt = (action: () => void): void => {
      try {
        action();
      } catch (error) {
        failure ??= { error };
      }
    };
    await this.open(book, id, attempt);
    if (failure) throw failure.error;
  }

  next(): void {
    this.player?.next();
  }

  prev(): void {
    this.player?.previous();
  }

  /** @throws RangeError if `stepIndex` is not a step index of the open book. */
  goTo(stepIndex: number): void {
    this.player?.goTo(stepIndex);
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
    this.reset();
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

  private isCurrent(id: number): boolean {
    return !this.destroyed && id === this.loadCount;
  }

  /** Drops the open book, if any. */
  private reset(): void {
    this.player?.destroy();
    this.player = null;
    this.modeValue = null;
    this.stepCountValue = 0;
    this.directionValue = "ltr";
  }

  private async open(
    book: ReaderBook,
    id: number,
    attempt: (action: () => void) => void,
  ): Promise<void> {
    const emit = (event: ReaderEvent): void =>
      attempt(() => this.onEvent?.(event));

    let fallback: ReaderFallback;
    let issues: Issue[] = [];
    let result: ParseResult | undefined;
    try {
      result = await book.readWalkthrough();
    } catch (cause) {
      result = undefined;
      fallback = { reason: "unreadable", cause };
    }
    if (!this.isCurrent(id)) return;

    let walkthrough: Walkthrough | undefined;
    if (result === undefined) {
      fallback ??= { reason: "no-walkthrough" };
    } else {
      issues = result.issues;
      if (!result.ok) {
        fallback = {
          reason: issues.some((i) => i.code === "unsupported_version")
            ? "unsupported-version"
            : "invalid",
        };
      } else {
        walkthrough = result.walkthrough;
        const present = new Set(book.pages.map((p) => p.path));
        const missingFiles = new Set(
          walkthrough.pages.map((p) => p.file).filter((f) => !present.has(f)),
        );
        if (buildSteps(walkthrough, { missingFiles }).length > 0) {
          this.start(book, "guided", walkthrough, missingFiles);
          emit({
            type: "loaded",
            mode: "guided",
            stepCount: this.stepCountValue,
            issues,
            fallback: null,
          });
          this.finish(attempt);
          return;
        }
        fallback = { reason: "unplayable" };
      }
    }

    const skipped: { file: string; cause: unknown }[] = [];
    const pages = await this.readPageSizes(book, id, skipped);
    if (!this.isCurrent(id)) return;
    for (const { file, cause } of skipped) {
      emit({ type: "page-skipped", file, cause });
      if (!this.isCurrent(id)) return;
    }
    this.start(
      book,
      "page",
      buildPageWalkthrough(pages, {
        readingDirection: walkthrough?.readingDirection,
      }),
    );
    emit({
      type: "loaded",
      mode: "page",
      stepCount: this.stepCountValue,
      issues,
      fallback,
    });
    this.finish(attempt);
  }

  /**
   * Reads the size of every page, a few at a time. The result keeps page
   * order; pages without a usable size go to `skipped`, also in page order.
   * Stops starting reads once `id` is no longer the newest load.
   */
  private async readPageSizes(
    book: ReaderBook,
    id: number,
    skipped: { file: string; cause: unknown }[],
  ): Promise<{ file: string; width: number; height: number }[]> {
    const { pages } = book;
    const sizes: ({ width: number; height: number } | null)[] = pages.map(
      () => null,
    );
    const causes = new Map<number, unknown>();
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < pages.length && this.isCurrent(id)) {
        const i = next++;
        try {
          const size = await book.readPageSize(pages[i]!.path);
          if (size && isSize(size.width) && isSize(size.height)) {
            sizes[i] = { width: size.width, height: size.height };
          }
        } catch (cause) {
          causes.set(i, cause);
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(PAGE_SIZE_CONCURRENCY, pages.length) },
        () => worker(),
      ),
    );

    const result: { file: string; width: number; height: number }[] = [];
    pages.forEach(({ path }, i) => {
      const size = sizes[i];
      if (size) result.push({ file: path, ...size });
      else skipped.push({ file: path, cause: causes.get(i) });
    });
    return result;
  }

  /** Makes `walkthrough` the open book; the getters describe it from now on. */
  private start(
    book: ReaderBook,
    mode: ReaderMode,
    walkthrough: Walkthrough,
    missingFiles?: ReadonlySet<string>,
  ): void {
    this.modeValue = mode;
    this.directionValue = walkthrough.readingDirection ?? "ltr";
    this.stepCountValue = buildSteps(walkthrough, { missingFiles }).length;
    // Nothing to play: no player, so nothing draws; `load` has cleared the canvas.
    if (this.stepCountValue === 0) return;
    const player: Player = new Player({
      ...this.playerOptions,
      walkthrough,
      source: { readPage: (path) => book.readPage(path) },
      missingFiles,
      onEvent: (event) => {
        if (this.player !== player) return;
        this.forward(mode, event);
      },
    });
    this.player = player;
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
   * Gives the new player the canvas size, which starts its loading. A callback
   * that loaded or destroyed meanwhile has dropped the player already.
   */
  private finish(attempt: (action: () => void) => void): void {
    const { player, size } = this;
    if (!player || !size) return;
    attempt(() => player.resize(size.width, size.height, size.pixelRatio));
  }
}
