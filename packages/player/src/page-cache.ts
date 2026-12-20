import type { PageRequest } from "./page-plan.js";

/** Where page images come from; the player's host supplies it. */
export interface PageSource {
  readPage(file: string): Promise<Blob>;
}

export type PageStatus = "absent" | "loading" | "ready" | "failed";

/** Turns a page's file into a bitmap of about the requested pixel size. */
export type DecodePage = (
  blob: Blob,
  request: PageRequest,
) => Promise<ImageBitmap>;

export interface PageCacheOptions {
  source: PageSource;
  /** Called when a page becomes ready, is replaced, or fails. */
  onChange?: (file: string) => void;
  /** Default: `createImageBitmap` with high-quality resizing. */
  decode?: DecodePage;
  /** Most pages read and decoded at once. Default 2. */
  concurrency?: number;
}

const DEFAULT_CONCURRENCY = 2;
/** A ready page is decoded again only when asked for this much more height. */
const UPGRADE_RATIO = 1.1;

/** Resizes while decoding; retries without options if the browser lacks it. */
export const decodeWithResize: DecodePage = async (blob, request) => {
  try {
    return await createImageBitmap(blob, {
      resizeWidth: request.width,
      resizeHeight: request.height,
      resizeQuality: "high",
    });
  } catch {
    return createImageBitmap(blob);
  }
};

interface Entry {
  /** What the player wants now; undefined if the page is only kept. */
  want: PageRequest | undefined;
  bitmap: ImageBitmap | undefined;
  /** The height `bitmap` was requested at. */
  bitmapHeight: number;
  /** A load is running. */
  running: boolean;
  /** The last load failed; no retry until the page leaves the wanted set. */
  failed: boolean;
  error: unknown;
}

/**
 * Holds the decoded pages near the reader. `update` says which pages are
 * wanted, in priority order; the cache loads them with limited concurrency and
 * closes the bitmaps of pages that are no longer wanted.
 *
 * An entry exists while its page is wanted or kept, or has a bitmap or a
 * running load to account for. A load that finishes for an entry that was
 * dropped meanwhile (or after `destroy`) closes its bitmap and does nothing
 * else, so a bitmap is only ever owned by the entry that is current.
 */
export class PageCache {
  private readonly source: PageSource;
  private readonly onChange: ((file: string) => void) | undefined;
  private readonly decode: DecodePage;
  private readonly concurrency: number;
  private readonly entries = new Map<string, Entry>();
  /** Wanted files, highest priority first. */
  private order: string[] = [];
  private running = 0;
  private destroyed = false;

  constructor(options: PageCacheOptions) {
    this.source = options.source;
    this.onChange = options.onChange;
    this.decode = options.decode ?? decodeWithResize;
    this.concurrency = Math.max(
      1,
      Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY),
    );
  }

  /**
   * Sets the wanted pages, highest priority first. Pages neither wanted nor in
   * `keep` are evicted. Pages in `keep` only keep what they have: their bitmap
   * and any running load, and no new load starts for them.
   */
  update(requests: readonly PageRequest[], keep?: ReadonlySet<string>): void {
    if (this.destroyed) return;
    const wanted = new Map<string, PageRequest>();
    for (const { file, width, height } of requests) {
      const known = wanted.get(file);
      if (known) {
        known.width = Math.max(known.width, width);
        known.height = Math.max(known.height, height);
      } else {
        wanted.set(file, { file, width, height });
      }
    }
    this.order = [...wanted.keys()];

    for (const [file, entry] of this.entries) {
      if (wanted.has(file)) continue;
      entry.want = undefined;
      // Leaving the wanted set clears a failure.
      entry.failed = false;
      entry.error = undefined;
      if (!keep?.has(file)) {
        entry.bitmap?.close();
        this.entries.delete(file);
      } else if (!entry.bitmap && !entry.running) {
        this.entries.delete(file);
      }
    }
    for (const [file, request] of wanted) {
      const entry = this.entries.get(file);
      if (entry) {
        entry.want = request;
      } else {
        this.entries.set(file, {
          want: request,
          bitmap: undefined,
          bitmapHeight: 0,
          running: false,
          failed: false,
          error: undefined,
        });
      }
    }
    this.pump();
  }

  status(file: string): PageStatus {
    const entry = this.entries.get(file);
    if (!entry) return "absent";
    if (entry.bitmap) return "ready";
    return entry.failed ? "failed" : "loading";
  }

  /** The decoded page, if ready. Valid until the page is evicted or replaced. */
  get(file: string): ImageBitmap | undefined {
    return this.entries.get(file)?.bitmap;
  }

  /** Why the page's last load failed, while that is the case. */
  error(file: string): unknown {
    const entry = this.entries.get(file);
    return entry?.failed ? entry.error : undefined;
  }

  /** Closes every bitmap. The cache does nothing afterwards. */
  destroy(): void {
    this.destroyed = true;
    for (const entry of this.entries.values()) entry.bitmap?.close();
    this.entries.clear();
    this.order = [];
  }

  private needsLoad(entry: Entry): boolean {
    const { want } = entry;
    if (!want || entry.running || entry.failed) return false;
    return !entry.bitmap || want.height > entry.bitmapHeight * UPGRADE_RATIO;
  }

  /** Starts loads for the highest-priority pages that need one. */
  private pump(): void {
    for (const file of this.order) {
      if (this.running >= this.concurrency) return;
      const entry = this.entries.get(file);
      if (entry && this.needsLoad(entry)) this.start(file, entry);
    }
  }

  private start(file: string, entry: Entry): void {
    const request = entry.want!;
    entry.running = true;
    this.running++;
    // An async function turns a synchronous throw from readPage into a failure.
    const load = async (): Promise<ImageBitmap> =>
      this.decode(await this.source.readPage(file), request);
    load().then(
      (bitmap) => this.finish(file, entry, request, { bitmap }),
      (cause: unknown) => this.finish(file, entry, request, { cause }),
    );
  }

  private finish(
    file: string,
    entry: Entry,
    request: PageRequest,
    result: { bitmap: ImageBitmap } | { cause: unknown },
  ): void {
    this.running--;
    entry.running = false;
    if (this.destroyed || this.entries.get(file) !== entry) {
      if ("bitmap" in result) result.bitmap.close();
      this.pump();
      return;
    }
    if ("bitmap" in result) {
      entry.bitmap?.close();
      entry.bitmap = result.bitmap;
      entry.bitmapHeight = request.height;
    } else if (entry.want) {
      entry.failed = true;
      entry.error = result.cause;
    } else if (!entry.bitmap) {
      // Failed while only kept: nothing to show, nothing wanted.
      this.entries.delete(file);
    }
    // A bigger size may have been asked for while this load ran.
    this.pump();
    this.onChange?.(file);
  }
}
