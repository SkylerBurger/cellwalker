/** A page's own size, in pixels. */
export interface PixelSize {
  width: number;
  height: number;
}

export type PageSizeState =
  | { status: "unknown" }
  | { status: "known"; size: PixelSize }
  /** `cause` is the rejection, or undefined if there was no usable size. */
  | { status: "failed"; cause: unknown };

export interface PageSizerOptions {
  /** The pages of the book, in reading order. */
  files: readonly string[];
  /** Reads a page's size from its header; undefined if the header has none. */
  readSize: (file: string) => Promise<PixelSize | undefined>;
  /** Finds the size by decoding the page, for a header that gives none. */
  decodeSize: (file: string) => Promise<PixelSize>;
  /** Called once per page, when its size is known or has failed. */
  onSettled?: (index: number) => void;
}

/** Headers read at once. */
const READ_CONCURRENCY = 6;
/** Pages decoded in full at once to learn their size; they are memory-heavy. */
const DECODE_CONCURRENCY = 2;

const UNKNOWN: PageSizeState = { status: "unknown" };

function isUsable(size: PixelSize | undefined): size is PixelSize {
  const ok = (n: number): boolean => Number.isFinite(n) && n > 0;
  return size !== undefined && ok(size.width) && ok(size.height);
}

/**
 * When a page is measured, counted from the current page `center`: nearest
 * first, two pages ahead for every one behind (0, +1, +2, -1, +3, +4, -2, ...).
 */
export function measureRank(index: number, center: number): number {
  const distance = index - center;
  return distance <= 0
    ? -3 * distance
    : distance + Math.floor((distance - 1) / 2);
}

/**
 * Measures the pages of a book, outward from the page being read. Nothing
 * starts until the first `aim`; aiming elsewhere moves the work there, apart
 * from the few reads already running. Each page is measured once.
 */
export class PageSizer {
  private readonly options: PageSizerOptions;
  private readonly states: PageSizeState[];
  /** Pages waiting for their header to be read. */
  private readonly unread: Set<number>;
  /** Pages whose header gave no size, waiting to be decoded. */
  private readonly undecoded = new Set<number>();
  private center: number | null = null;
  private reading = 0;
  private decoding = 0;
  private stopped = false;

  constructor(options: PageSizerOptions) {
    this.options = options;
    this.states = options.files.map(() => UNKNOWN);
    this.unread = new Set(options.files.keys());
  }

  /** Measures outward from page `index` from now on. */
  aim(index: number): void {
    this.center = index;
    this.pump();
  }

  state(index: number): PageSizeState {
    return this.states[index] ?? UNKNOWN;
  }

  /** Starts no more work and reports nothing more. */
  stop(): void {
    this.stopped = true;
  }

  private pump(): void {
    while (!this.stopped && this.reading < READ_CONCURRENCY) {
      const index = this.take(this.unread);
      if (index === null) break;
      this.reading++;
      void this.read(index);
    }
    while (!this.stopped && this.decoding < DECODE_CONCURRENCY) {
      const index = this.take(this.undecoded);
      if (index === null) break;
      this.decoding++;
      void this.decode(index);
    }
  }

  /** Removes and returns the page of `waiting` to measure next. */
  private take(waiting: Set<number>): number | null {
    if (this.center === null) return null;
    let best: number | null = null;
    let bestRank = Infinity;
    for (const index of waiting) {
      const rank = measureRank(index, this.center);
      if (rank < bestRank) {
        best = index;
        bestRank = rank;
      }
    }
    if (best !== null) waiting.delete(best);
    return best;
  }

  private async read(index: number): Promise<void> {
    let state: PageSizeState | null = null;
    try {
      const size = await this.options.readSize(this.options.files[index]!);
      if (isUsable(size)) state = { status: "known", size };
    } catch (cause) {
      state = { status: "failed", cause };
    }
    this.reading--;
    if (state) this.settle(index, state);
    else this.undecoded.add(index);
    this.pump();
  }

  private async decode(index: number): Promise<void> {
    let state: PageSizeState;
    try {
      const size = await this.options.decodeSize(this.options.files[index]!);
      state = isUsable(size)
        ? { status: "known", size }
        : { status: "failed", cause: undefined };
    } catch (cause) {
      state = { status: "failed", cause };
    }
    this.decoding--;
    this.settle(index, state);
    this.pump();
  }

  private settle(index: number, state: PageSizeState): void {
    if (this.stopped) return;
    this.states[index] = state;
    this.options.onSettled?.(index);
  }
}
