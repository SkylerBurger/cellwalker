// Keeps full-size images of the pages near the selected view as object URLs,
// and nothing else. Framework-free: the reading is injected so tests need no
// browser.

export type PageImageState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "unreadable" };

export interface PageImageDeps {
  /** Reads a page's bytes from the archive. */
  readPage(path: string): Promise<Blob>;
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

export interface PageImages {
  /**
   * Sets the pages to keep: `current` loads first, then `near`. Anything
   * else is dropped (its URL revoked, an unfinished read ignored). Does
   * nothing after `dispose`.
   */
  setWindow(current: readonly string[], near: readonly string[]): void;
  /** Immutable; replaced by a new map on every change (for subscribers). */
  getSnapshot(): ReadonlyMap<string, PageImageState>;
  subscribe(listener: () => void): () => void;
  /** Revokes every URL and ignores late results. Safe to call twice. */
  dispose(): void;
  readonly disposed: boolean;
}

export const DEFAULT_PAGE_IMAGE_CONCURRENCY = 2;

interface Entry {
  state: PageImageState;
  started: boolean;
}

export function createPageImages(
  deps: PageImageDeps,
  options: { concurrency?: number } = {},
): PageImages {
  const concurrency = Math.max(
    1,
    options.concurrency ?? DEFAULT_PAGE_IMAGE_CONCURRENCY,
  );
  let disposed = false;
  let running = 0;
  let wanted: string[] = [];
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let snapshot: ReadonlyMap<string, PageImageState> = new Map();

  function publish() {
    snapshot = new Map([...entries].map(([path, e]) => [path, e.state]));
    for (const listener of [...listeners]) listener();
  }

  async function load(path: string, entry: Entry) {
    let state: PageImageState = { status: "unreadable" };
    try {
      const blob = await deps.readPage(path);
      // Checked after the last await: no URL is made for a dropped entry.
      if (!disposed && entries.get(path) === entry) {
        state = { status: "ready", url: deps.createObjectURL(blob) };
      }
    } catch {
      // Unreadable, whatever the reason (including a closed Cbz).
    }
    running--;
    if (disposed) return;
    if (entries.get(path) === entry) {
      entry.state = state;
      publish();
    }
    pump();
  }

  function pump() {
    for (const path of wanted) {
      if (disposed || running >= concurrency) return;
      const entry = entries.get(path)!;
      if (entry.started) continue;
      entry.started = true;
      running++;
      void load(path, entry);
    }
  }

  return {
    get disposed() {
      return disposed;
    },

    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setWindow(current, near) {
      if (disposed) return;
      wanted = [...new Set([...current, ...near])];
      const keep = new Set(wanted);
      let changed = false;
      for (const [path, entry] of entries) {
        if (keep.has(path)) continue;
        if (entry.state.status === "ready")
          deps.revokeObjectURL(entry.state.url);
        entries.delete(path);
        changed = true;
      }
      for (const path of wanted) {
        if (entries.has(path)) continue;
        entries.set(path, { state: { status: "loading" }, started: false });
        changed = true;
      }
      if (changed) publish();
      pump();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      wanted = [];
      for (const entry of entries.values()) {
        if (entry.state.status === "ready")
          deps.revokeObjectURL(entry.state.url);
      }
      entries.clear();
      snapshot = new Map();
      listeners.clear();
    },
  };
}
