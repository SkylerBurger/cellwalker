// Makes small thumbnails of pages, a few at a time, newest request first.
// Framework-free: the image work is injected so tests need no browser.

export type ThumbnailState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "unreadable" };

export interface ThumbnailDeps {
  /** Reads a page's bytes from the archive. */
  readPage(path: string): Promise<Blob>;
  /** Decodes and downscales a page to a small image. */
  makeThumbnail(page: Blob): Promise<Blob>;
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

export interface ThumbnailProviderOptions {
  /** Pages worked on at once. Default 3. */
  concurrency?: number;
}

export interface ThumbnailProvider {
  /**
   * Asks for a page's thumbnail. `listener` gets the current state at once
   * (a cached result, or "loading"), then each change. The returned function
   * withdraws the request: a job that has not started is dropped if nobody
   * else wants it. Does nothing after `dispose`.
   */
  request(path: string, listener: (state: ThumbnailState) => void): () => void;
  /** The finished state for a page, if there is one. */
  peek(path: string): ThumbnailState | undefined;
  /**
   * Drops queued work, ignores late results and revokes every object URL.
   * Safe to call twice. A disposed provider cannot be used again.
   */
  dispose(): void;
  readonly disposed: boolean;
}

interface Job {
  path: string;
  listeners: Set<(state: ThumbnailState) => void>;
  started: boolean;
}

export const DEFAULT_THUMBNAIL_CONCURRENCY = 3;

const LOADING: ThumbnailState = { status: "loading" };
const UNREADABLE: ThumbnailState = { status: "unreadable" };

export function createThumbnailProvider(
  deps: ThumbnailDeps,
  options: ThumbnailProviderOptions = {},
): ThumbnailProvider {
  const concurrency = Math.max(
    1,
    options.concurrency ?? DEFAULT_THUMBNAIL_CONCURRENCY,
  );
  let disposed = false;
  let running = 0;
  /** Finished pages. */
  const cache = new Map<string, ThumbnailState>();
  /** Queued and running jobs by path. */
  const jobs = new Map<string, Job>();
  /** Jobs waiting to start. The last one is the most recently requested. */
  let queue: Job[] = [];

  function finish(job: Job, state: ThumbnailState) {
    jobs.delete(job.path);
    cache.set(job.path, state);
    for (const listener of [...job.listeners]) listener(state);
    job.listeners.clear();
  }

  async function run(job: Job) {
    let state: ThumbnailState = UNREADABLE;
    try {
      const page = await deps.readPage(job.path);
      if (!disposed) {
        const thumbnail = await deps.makeThumbnail(page);
        // Checked after the last await, so no URL is made for a dead provider.
        if (!disposed) {
          state = { status: "ready", url: deps.createObjectURL(thumbnail) };
        }
      }
    } catch {
      // Unreadable, whatever the reason (including a closed Cbz).
    }
    running--;
    if (disposed) return;
    finish(job, state);
    pump();
  }

  function pump() {
    while (!disposed && running < concurrency) {
      const job = queue.pop();
      if (!job) return;
      job.started = true;
      running++;
      void run(job);
    }
  }

  return {
    get disposed() {
      return disposed;
    },

    peek: (path) => cache.get(path),

    request(path, listener) {
      if (disposed) return () => undefined;
      const done = cache.get(path);
      if (done) {
        listener(done);
        return () => undefined;
      }

      let job = jobs.get(path);
      if (!job) {
        job = { path, listeners: new Set(), started: false };
        jobs.set(path, job);
        queue.push(job);
      } else if (!job.started) {
        // Asked for again: it is now the most recent.
        queue = queue.filter((j) => j !== job);
        queue.push(job);
      }
      const mine = job;
      mine.listeners.add(listener);
      listener(LOADING);
      pump();

      return () => {
        mine.listeners.delete(listener);
        if (!mine.started && mine.listeners.size === 0 && !disposed) {
          queue = queue.filter((j) => j !== mine);
          jobs.delete(path);
        }
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      queue = [];
      jobs.clear();
      for (const state of cache.values()) {
        if (state.status === "ready") deps.revokeObjectURL(state.url);
      }
      cache.clear();
    },
  };
}
