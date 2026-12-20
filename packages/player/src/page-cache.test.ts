import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PageCache,
  type DecodePage,
  type PageCacheOptions,
  type PageRequest,
} from "./index.js";

interface FakeBitmap {
  id: number;
  file: string;
  height: number;
  closed: number;
  close(): void;
}

interface PendingRead {
  file: string;
  resolve(): void;
  reject(cause: unknown): void;
}

const req = (file: string, height = 100): PageRequest => ({
  file,
  width: height / 2,
  height,
});

/** Let promise callbacks run. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function harness(options: Partial<PageCacheOptions> = {}, decode?: DecodePage) {
  const reads: PendingRead[] = [];
  const bitmaps: FakeBitmap[] = [];
  const changes: string[] = [];
  const state = { inflight: 0, maxInflight: 0 };
  const defaultDecode: DecodePage = (_blob, request) => {
    const bitmap: FakeBitmap = {
      id: bitmaps.length,
      file: request.file,
      height: request.height,
      closed: 0,
      close() {
        this.closed++;
      },
    };
    bitmaps.push(bitmap);
    return Promise.resolve(bitmap as unknown as ImageBitmap);
  };
  const run = decode ?? defaultDecode;
  const cache = new PageCache({
    source: {
      readPage(file) {
        state.inflight++;
        state.maxInflight = Math.max(state.maxInflight, state.inflight);
        return new Promise<Blob>((resolve, reject) => {
          reads.push({
            file,
            resolve: () => resolve(new Blob([file])),
            reject,
          });
        });
      },
    },
    decode: (blob, request) => {
      const done = () => void state.inflight--;
      const p = run(blob, request);
      p.then(done, done);
      return p;
    },
    onChange: (file) => changes.push(file),
    ...options,
  });
  /** Settles the oldest pending read of `file`. */
  const finish = async (file: string, cause?: unknown) => {
    const i = reads.findIndex((r) => r.file === file);
    if (i < 0) throw new Error(`no pending read of ${file}`);
    const [read] = reads.splice(i, 1);
    if (cause === undefined) read!.resolve();
    else {
      state.inflight--;
      read!.reject(cause);
    }
    await flush();
  };
  const open = () => bitmaps.filter((b) => b.closed === 0);
  const pending = () => reads.map((r) => r.file);
  return { cache, reads, bitmaps, changes, state, finish, open, pending };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loading", () => {
  it("loads in priority order with limited concurrency", async () => {
    const h = harness();
    h.cache.update([req("a"), req("b"), req("c"), req("d")]);
    expect(h.pending()).toEqual(["a", "b"]);
    expect(h.cache.status("c")).toBe("loading");
    await h.finish("b");
    expect(h.pending()).toEqual(["a", "c"]);
    await h.finish("a");
    expect(h.pending()).toEqual(["c", "d"]);
    expect(h.cache.status("a")).toBe("ready");
    expect(h.cache.get("a")).toBeDefined();
  });

  it("honours the concurrency option", () => {
    const h = harness({ concurrency: 3 });
    h.cache.update([req("a"), req("b"), req("c"), req("d")]);
    expect(h.pending()).toEqual(["a", "b", "c"]);
  });

  it("drops queued work that is no longer wanted", async () => {
    const h = harness();
    h.cache.update([req("a"), req("b"), req("c")]);
    h.cache.update([req("a"), req("b")]);
    await h.finish("a");
    await h.finish("b");
    expect(h.pending()).toEqual([]);
    expect(h.cache.status("c")).toBe("absent");
  });

  it("follows the latest priority order for queued work", async () => {
    const h = harness();
    h.cache.update([req("a"), req("b"), req("c"), req("d")]);
    h.cache.update([req("d"), req("c"), req("a"), req("b")]);
    await h.finish("a");
    expect(h.pending()).toEqual(["b", "d"]);
  });

  it("reports the status of unknown files as absent", () => {
    const h = harness();
    expect(h.cache.status("x")).toBe("absent");
    expect(h.cache.get("x")).toBeUndefined();
    expect(h.cache.error("x")).toBeUndefined();
  });

  it("lists duplicate requests once, at the largest size", async () => {
    const h = harness();
    h.cache.update([req("a", 100), req("a", 300)]);
    await h.finish("a");
    expect(h.bitmaps).toHaveLength(1);
    expect(h.bitmaps[0]!.height).toBe(300);
  });
});

describe("eviction and keep", () => {
  it("closes the bitmap of a page that is no longer wanted", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    await h.finish("a");
    const bitmap = h.cache.get("a");
    h.cache.update([]);
    expect((bitmap as unknown as FakeBitmap).closed).toBe(1);
    expect(h.cache.get("a")).toBeUndefined();
    expect(h.cache.status("a")).toBe("absent");
  });

  it("keeps the bitmap of a kept page and starts no load for it", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    await h.finish("a");
    h.cache.update([req("b")], new Set(["a", "z"]));
    expect(h.cache.status("a")).toBe("ready");
    expect(h.open()).toHaveLength(1);
    expect(h.pending()).toEqual(["b"]);
    h.cache.update([req("b")]);
    expect(h.cache.get("a")).toBeUndefined();
    expect(h.bitmaps[0]!.closed).toBe(1);
  });

  it("lets the running load of a kept page finish and keeps its result", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    h.cache.update([], new Set(["a"]));
    expect(h.cache.status("a")).toBe("loading");
    await h.finish("a");
    expect(h.cache.status("a")).toBe("ready");
    expect(h.changes).toEqual(["a"]);
  });

  it("starts no new load for a kept page that has none running", () => {
    const h = harness({ concurrency: 1 });
    h.cache.update([req("a"), req("b")]);
    h.cache.update([req("c")], new Set(["a", "b"]));
    // b was queued, kept, and unwanted: nothing to do for it.
    expect(h.pending()).toEqual(["a"]);
    expect(h.cache.status("b")).toBe("absent");
  });

  it("closes a bitmap that arrives after its page was evicted", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    h.cache.update([]);
    await h.finish("a");
    expect(h.bitmaps).toHaveLength(1);
    expect(h.bitmaps[0]!.closed).toBe(1);
    expect(h.cache.get("a")).toBeUndefined();
    expect(h.changes).toEqual([]);
  });

  it("closes a bitmap that arrives after destroy, without a callback", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    h.cache.destroy();
    await h.finish("a");
    expect(h.bitmaps[0]!.closed).toBe(1);
    expect(h.changes).toEqual([]);
  });

  it("ends with one live bitmap when a dropped page is wanted again", async () => {
    const h = harness({ concurrency: 2 });
    h.cache.update([req("a")]);
    h.cache.update([]);
    h.cache.update([req("a")]);
    expect(h.pending()).toEqual(["a", "a"]);
    await h.finish("a");
    await h.finish("a");
    expect(h.bitmaps).toHaveLength(2);
    expect(h.open()).toHaveLength(1);
    expect(h.bitmaps.every((b) => b.closed <= 1)).toBe(true);
    expect(h.cache.get("a")).toBe(h.open()[0]);
    expect(h.changes).toEqual(["a"]);
  });

  it("counts a dropped page's running load against the limit", async () => {
    const h = harness({ concurrency: 1 });
    h.cache.update([req("a")]);
    h.cache.update([req("b")]);
    expect(h.pending()).toEqual(["a"]);
    await h.finish("a");
    expect(h.pending()).toEqual(["b"]);
  });
});

describe("larger sizes", () => {
  it("decodes again at a clearly larger size, keeping the old bitmap", async () => {
    const h = harness();
    h.cache.update([req("a", 100)]);
    await h.finish("a");
    const old = h.cache.get("a");
    h.cache.update([req("a", 200)]);
    expect(h.cache.status("a")).toBe("ready");
    expect(h.cache.get("a")).toBe(old);
    expect(h.pending()).toEqual(["a"]);
    await h.finish("a");
    expect((old as unknown as FakeBitmap).closed).toBe(1);
    expect((h.cache.get("a") as unknown as FakeBitmap).height).toBe(200);
    expect(h.changes).toEqual(["a", "a"]);
  });

  it("ignores smaller and almost equal sizes", async () => {
    const h = harness();
    h.cache.update([req("a", 100)]);
    await h.finish("a");
    h.cache.update([req("a", 50)]);
    h.cache.update([req("a", 100)]);
    h.cache.update([req("a", 110)]);
    expect(h.pending()).toEqual([]);
    expect(h.bitmaps).toHaveLength(1);
  });

  it("keeps the old bitmap if the second decode fails, without retrying", async () => {
    const h = harness();
    h.cache.update([req("a", 100)]);
    await h.finish("a");
    h.cache.update([req("a", 200)]);
    const cause = new Error("boom");
    await h.finish("a", cause);
    expect(h.cache.status("a")).toBe("ready");
    expect(h.cache.get("a")).toBe(h.bitmaps[0] as unknown as ImageBitmap);
    expect(h.bitmaps[0]!.closed).toBe(0);
    expect(h.pending()).toEqual([]);
    h.cache.update([req("a", 200)]);
    h.cache.update([req("a", 400)]);
    expect(h.pending()).toEqual([]);
    // Leaving the wanted set (and the cache) and coming back tries again.
    h.cache.update([]);
    h.cache.update([req("a", 200)]);
    expect(h.pending()).toEqual(["a"]);
  });

  it("meets a bigger size asked for while the first load runs", async () => {
    const h = harness();
    h.cache.update([req("a", 100)]);
    h.cache.update([req("a", 300)]);
    await h.finish("a");
    expect(h.pending()).toEqual(["a"]);
    await h.finish("a");
    expect(h.cache.status("a")).toBe("ready");
    expect((h.cache.get("a") as unknown as FakeBitmap).height).toBe(300);
    expect(h.open()).toHaveLength(1);
  });

  it("does not decode again if the bigger size was dropped meanwhile", async () => {
    const h = harness();
    h.cache.update([req("a", 100)]);
    h.cache.update([req("a", 300)]);
    h.cache.update([req("a", 100)]);
    await h.finish("a");
    expect(h.pending()).toEqual([]);
  });
});

describe("failure", () => {
  it("fails when readPage rejects", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    const cause = new Error("read");
    await h.finish("a", cause);
    expect(h.cache.status("a")).toBe("failed");
    expect(h.cache.error("a")).toBe(cause);
    expect(h.changes).toEqual(["a"]);
  });

  it("fails when decode rejects", async () => {
    const cause = new Error("decode");
    const h = harness({}, () => Promise.reject(cause));
    h.cache.update([req("a")]);
    await h.finish("a");
    expect(h.cache.status("a")).toBe("failed");
    expect(h.cache.error("a")).toBe(cause);
    expect(h.changes).toEqual(["a"]);
  });

  it("fails when readPage throws synchronously", async () => {
    const cause = new Error("sync");
    const changes: string[] = [];
    const cache = new PageCache({
      source: {
        readPage() {
          throw cause;
        },
      },
      decode: () => Promise.reject(new Error("unused")),
      onChange: (f) => changes.push(f),
    });
    expect(() => cache.update([req("a"), req("b")])).not.toThrow();
    await flush();
    expect(cache.status("a")).toBe("failed");
    expect(cache.error("a")).toBe(cause);
    expect(cache.status("b")).toBe("failed");
    expect(changes).toEqual(["a", "b"]);
  });

  it("does not retry while wanted, and retries after leaving", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    await h.finish("a", new Error("x"));
    h.cache.update([req("a")]);
    h.cache.update([req("a", 500)]);
    expect(h.pending()).toEqual([]);
    expect(h.cache.status("a")).toBe("failed");
    h.cache.update([req("b")]);
    expect(h.cache.status("a")).toBe("absent");
    expect(h.cache.error("a")).toBeUndefined();
    h.cache.update([req("a")]);
    expect(h.pending()).toEqual(["b", "a"]);
    expect(h.cache.status("a")).toBe("loading");
  });

  it("clears a failure when the page is only kept", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    await h.finish("a", new Error("x"));
    h.cache.update([], new Set(["a"]));
    expect(h.cache.status("a")).toBe("absent");
  });

  it("does not block other pages", async () => {
    const h = harness({ concurrency: 1 });
    h.cache.update([req("a"), req("b")]);
    await h.finish("a", new Error("x"));
    expect(h.pending()).toEqual(["b"]);
    await h.finish("b");
    expect(h.cache.status("b")).toBe("ready");
  });

  it("ignores a failure for a page that left meanwhile", async () => {
    const h = harness();
    h.cache.update([req("a")]);
    h.cache.update([], new Set(["a"]));
    await h.finish("a", new Error("x"));
    expect(h.cache.status("a")).toBe("absent");
    h.cache.update([req("a")]);
    expect(h.pending()).toEqual(["a"]);
  });
});

describe("callbacks and destroy", () => {
  it("allows update from onChange", async () => {
    const ref: { cache?: PageCache } = {};
    const h = harness({
      onChange: (file) => {
        if (file === "a") ref.cache!.update([req("b")]);
      },
    });
    ref.cache = h.cache;
    const { cache } = h;
    cache.update([req("a")]);
    await h.finish("a");
    expect(cache.status("a")).toBe("absent");
    expect(h.bitmaps[0]!.closed).toBe(1);
    expect(h.pending()).toEqual(["b"]);
  });

  it("allows destroy from onChange", async () => {
    const ref: { cache?: PageCache } = {};
    const h = harness({ onChange: () => ref.cache!.destroy() });
    ref.cache = h.cache;
    const { cache } = h;
    cache.update([req("a"), req("b")]);
    await h.finish("a");
    await h.finish("b");
    expect(h.bitmaps.every((b) => b.closed === 1)).toBe(true);
  });

  it("closes everything on destroy and then does nothing", async () => {
    const h = harness();
    h.cache.update([req("a"), req("b")]);
    await h.finish("a");
    h.cache.destroy();
    expect(h.bitmaps[0]!.closed).toBe(1);
    expect(h.cache.get("a")).toBeUndefined();
    expect(h.cache.status("a")).toBe("absent");
    h.cache.update([req("c")]);
    h.cache.destroy();
    expect(h.pending()).toEqual(["b"]);
    expect(h.bitmaps[0]!.closed).toBe(1);
  });
});

describe("default decode", () => {
  it("resizes with high quality", async () => {
    const bitmap = { close() {} };
    const create = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal("createImageBitmap", create);
    const cache = new PageCache({
      source: { readPage: () => Promise.resolve(new Blob(["x"])) },
    });
    cache.update([{ file: "a", width: 50, height: 100 }]);
    await flush();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toEqual({
      resizeWidth: 50,
      resizeHeight: 100,
      resizeQuality: "high",
    });
    expect(cache.get("a")).toBe(bitmap);
  });

  it("tries once without options if resizing is rejected", async () => {
    const bitmap = { close() {} };
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error("unsupported"))
      .mockResolvedValue(bitmap);
    vi.stubGlobal("createImageBitmap", create);
    const cache = new PageCache({
      source: { readPage: () => Promise.resolve(new Blob(["x"])) },
    });
    cache.update([{ file: "a", width: 50, height: 100 }]);
    await flush();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]).toHaveLength(1);
    expect(cache.get("a")).toBe(bitmap);
  });

  it("fails if both attempts reject", async () => {
    const cause = new Error("bad image");
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(cause));
    const cache = new PageCache({
      source: { readPage: () => Promise.resolve(new Blob(["x"])) },
    });
    cache.update([{ file: "a", width: 50, height: 100 }]);
    await flush();
    expect(cache.status("a")).toBe("failed");
    expect(cache.error("a")).toBe(cause);
  });
});

/** Small seeded generator (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("randomised", () => {
  const names = ["a", "b", "c", "d", "e", "f"];

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "keeps its invariants (seed %i)",
    async (seed) => {
      const rnd = seeded(seed);
      const pick = <T>(xs: readonly T[]): T =>
        xs[Math.floor(rnd() * xs.length)]!;
      const concurrency = 1 + Math.floor(rnd() * 3);
      const ref: { cache?: PageCache } = {};
      let wantedNow = new Set<string>();
      let keepNow = new Set<string>();

      const randomUpdate = () => {
        const files = names.filter(() => rnd() < 0.5);
        // Shuffle the order.
        files.sort(() => rnd() - 0.5);
        const keep = new Set(names.filter(() => rnd() < 0.3));
        wantedNow = new Set(files);
        keepNow = keep;
        ref.cache!.update(
          files.map((f) => req(f, pick([100, 105, 200, 400]))),
          keep,
        );
      };

      const h = harness(
        {
          concurrency,
          onChange: () => {
            if (rnd() < 0.1) randomUpdate();
          },
        },
        (_blob, request) => {
          if (rnd() < 0.15) return Promise.reject(new Error("decode"));
          const bitmap: FakeBitmap = {
            id: h.bitmaps.length,
            file: request.file,
            height: request.height,
            closed: 0,
            close() {
              this.closed++;
            },
          };
          h.bitmaps.push(bitmap);
          return Promise.resolve(bitmap as unknown as ImageBitmap);
        },
      );
      ref.cache = h.cache;
      const { cache } = h;

      const check = () => {
        expect(h.state.maxInflight).toBeLessThanOrEqual(concurrency);
        expect(h.bitmaps.every((b) => b.closed <= 1)).toBe(true);
        const shown = new Set<unknown>();
        for (const file of names) {
          const bitmap = cache.get(file);
          if (bitmap) {
            expect((bitmap as unknown as FakeBitmap).closed).toBe(0);
            expect(cache.status(file)).toBe("ready");
            shown.add(bitmap);
          }
          if (!wantedNow.has(file) && !keepNow.has(file)) {
            expect(bitmap).toBeUndefined();
          }
        }
        // Every open bitmap is one that the cache still hands out.
        expect(new Set(h.open())).toEqual(shown);
      };

      for (let step = 0; step < 300; step++) {
        const roll = rnd();
        if (roll < 0.35 || h.reads.length === 0) {
          randomUpdate();
        } else {
          const read = pick(h.reads);
          await h.finish(
            read.file,
            rnd() < 0.15 ? new Error("read") : undefined,
          );
        }
        await flush();
        check();
      }

      while (h.reads.length > 0) {
        await h.finish(h.reads[0]!.file);
        check();
      }
      cache.destroy();
      await flush();
      expect(h.bitmaps.length).toBeGreaterThan(0);
      expect(h.bitmaps.every((b) => b.closed === 1)).toBe(true);
    },
  );
});
