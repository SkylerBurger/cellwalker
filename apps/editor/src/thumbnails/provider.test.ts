import { describe, expect, it, vi } from "vitest";
import { createThumbnailProvider, type ThumbnailState } from "./provider.js";

interface Deferred<T> {
  resolve(value: T): void;
  reject(error: unknown): void;
  promise: Promise<T>;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { resolve, reject, promise };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Deps whose reads and thumbnail steps finish when the test says so. */
function harness(concurrency?: number) {
  const reads: { path: string; d: Deferred<Blob> }[] = [];
  const makes: { page: Blob; d: Deferred<Blob> }[] = [];
  const created: string[] = [];
  const revoked: string[] = [];
  const provider = createThumbnailProvider(
    {
      readPage(path) {
        const d = deferred<Blob>();
        reads.push({ path, d });
        return d.promise;
      },
      makeThumbnail(page) {
        const d = deferred<Blob>();
        makes.push({ page, d });
        return d.promise;
      },
      createObjectURL() {
        const url = `blob:${created.length}`;
        created.push(url);
        return url;
      },
      revokeObjectURL: (url) => void revoked.push(url),
    },
    { concurrency },
  );
  const blob = (name: string) => new Blob([name]);
  /** Finishes reading `path` and then its thumbnail. */
  async function complete(path: string) {
    const read = reads.find((r) => r.path === path)!;
    const page = blob(path);
    read.d.resolve(page);
    await tick();
    const make = makes.find((m) => m.page === page)!;
    make.d.resolve(blob("t:" + path));
    await tick();
  }
  return { provider, reads, makes, created, revoked, blob, complete };
}

const states = () => {
  const seen: ThumbnailState[] = [];
  return { seen, listener: (s: ThumbnailState) => void seen.push(s) };
};
const readPaths = (h: ReturnType<typeof harness>) => h.reads.map((r) => r.path);

describe("createThumbnailProvider", () => {
  it("reads, makes and returns an object URL", async () => {
    const h = harness();
    const { seen, listener } = states();
    h.provider.request("a", listener);
    expect(seen).toEqual([{ status: "loading" }]);
    await h.complete("a");
    expect(seen.at(-1)).toEqual({ status: "ready", url: "blob:0" });
    expect(h.provider.peek("a")).toEqual({ status: "ready", url: "blob:0" });
  });

  it("works on at most `concurrency` pages, newest request first", async () => {
    const h = harness(2);
    for (const p of ["a", "b", "c", "d", "e"]) h.provider.request(p, () => {});
    // a and b start at once (nothing newer was waiting then).
    expect(readPaths(h)).toEqual(["a", "b"]);
    h.reads[0]!.d.resolve(h.blob("a"));
    await tick();
    h.makes[0]!.d.resolve(h.blob("ta"));
    await tick();
    // One slot freed: the most recently requested waiting page, e, goes next.
    expect(readPaths(h)).toEqual(["a", "b", "e"]);
    h.reads[1]!.d.reject(new Error("x"));
    await tick();
    expect(readPaths(h)).toEqual(["a", "b", "e", "d"]);
  });

  it("defaults to three at once", () => {
    const h = harness();
    for (const p of ["a", "b", "c", "d"]) h.provider.request(p, () => {});
    expect(readPaths(h)).toEqual(["a", "b", "c"]);
  });

  it("moves a queued page to the front when it is requested again", async () => {
    const h = harness(1);
    for (const p of ["a", "b", "c"]) h.provider.request(p, () => {});
    h.provider.request("b", () => {});
    h.reads[0]!.d.reject(new Error());
    await tick();
    expect(readPaths(h)).toEqual(["a", "b"]);
  });

  it("drops a request withdrawn before it starts", async () => {
    const h = harness(1);
    h.provider.request("a", () => {});
    const release = h.provider.request("b", () => {});
    h.provider.request("c", () => {});
    release();
    h.reads[0]!.d.reject(new Error());
    await tick();
    expect(readPaths(h)).toEqual(["a", "c"]);
    // Asking again later starts a fresh job.
    h.provider.request("b", () => {});
    h.reads[1]!.d.reject(new Error());
    await tick();
    expect(readPaths(h)).toEqual(["a", "c", "b"]);
  });

  it("keeps a queued page that still has another listener", async () => {
    const h = harness(1);
    h.provider.request("a", () => {});
    const first = h.provider.request("b", () => {});
    h.provider.request("b", () => {});
    first();
    h.reads[0]!.d.reject(new Error());
    await tick();
    expect(readPaths(h)).toEqual(["a", "b"]);
  });

  it("finishes a started job even if everyone withdrew, and caches it", async () => {
    const h = harness();
    const { seen, listener } = states();
    const release = h.provider.request("a", listener);
    release();
    await h.complete("a");
    expect(seen).toEqual([{ status: "loading" }]);
    expect(h.provider.peek("a")).toEqual({ status: "ready", url: "blob:0" });
  });

  it("shares one job between duplicate requests", async () => {
    const h = harness();
    const one = states();
    const two = states();
    h.provider.request("a", one.listener);
    h.provider.request("a", two.listener);
    expect(h.reads).toHaveLength(1);
    await h.complete("a");
    expect(h.created).toHaveLength(1);
    expect(one.seen.at(-1)).toEqual(two.seen.at(-1));
    expect(one.seen.at(-1)).toMatchObject({ status: "ready" });
  });

  it("answers a finished page from the cache without new work", async () => {
    const h = harness();
    h.provider.request("a", () => {});
    await h.complete("a");
    const { seen, listener } = states();
    h.provider.request("a", listener);
    expect(seen).toEqual([{ status: "ready", url: "blob:0" }]);
    expect(h.reads).toHaveLength(1);
  });

  it("reports unreadable when reading fails, and keeps going", async () => {
    const h = harness(1);
    const a = states();
    h.provider.request("a", a.listener);
    h.provider.request("b", () => {});
    h.reads[0]!.d.reject(new Error("corrupt"));
    await tick();
    expect(a.seen.at(-1)).toEqual({ status: "unreadable" });
    expect(readPaths(h)).toEqual(["a", "b"]);
    expect(h.provider.peek("a")).toEqual({ status: "unreadable" });
  });

  it("reports unreadable when decoding fails and makes no URL", async () => {
    const h = harness();
    const a = states();
    h.provider.request("a", a.listener);
    h.reads[0]!.d.resolve(h.blob("a"));
    await tick();
    h.makes[0]!.d.reject(new Error("bad image"));
    await tick();
    expect(a.seen.at(-1)).toEqual({ status: "unreadable" });
    expect(h.created).toEqual([]);
  });

  it("reports unreadable when the read throws synchronously", async () => {
    const provider = createThumbnailProvider({
      readPage: () => {
        throw new Error("closed");
      },
      makeThumbnail: () => Promise.reject(new Error("unused")),
      createObjectURL: () => "x",
      revokeObjectURL: () => {},
    });
    const { seen, listener } = states();
    provider.request("a", listener);
    await tick();
    expect(seen.at(-1)).toEqual({ status: "unreadable" });
  });

  describe("dispose", () => {
    it("revokes every finished URL, once", async () => {
      const h = harness();
      h.provider.request("a", () => {});
      h.provider.request("b", () => {});
      await h.complete("a");
      await h.complete("b");
      h.provider.dispose();
      h.provider.dispose();
      expect([...h.revoked].sort()).toEqual([...h.created].sort());
      expect(h.revoked).toHaveLength(2);
      expect(h.provider.disposed).toBe(true);
    });

    it("drops queued work and starts nothing more", async () => {
      const h = harness(1);
      h.provider.request("a", () => {});
      h.provider.request("b", () => {});
      h.provider.dispose();
      h.reads[0]!.d.resolve(h.blob("a"));
      await tick();
      expect(readPaths(h)).toEqual(["a"]);
      expect(h.makes).toHaveLength(0);
    });

    it("ignores a read that finishes after disposal", async () => {
      const h = harness();
      const { seen, listener } = states();
      h.provider.request("a", listener);
      h.provider.dispose();
      h.reads[0]!.d.resolve(h.blob("a"));
      await tick();
      expect(h.makes).toHaveLength(0);
      expect(h.created).toEqual([]);
      expect(seen).toEqual([{ status: "loading" }]);
    });

    it("makes no URL for a thumbnail that finishes after disposal", async () => {
      const h = harness();
      h.provider.request("a", () => {});
      h.reads[0]!.d.resolve(h.blob("a"));
      await tick();
      h.provider.dispose();
      h.makes[0]!.d.resolve(h.blob("t"));
      await tick();
      expect(h.created).toEqual([]);
      expect(h.revoked).toEqual([]);
      expect(h.provider.peek("a")).toBeUndefined();
    });

    it("causes no unhandled rejections when jobs fail after disposal", async () => {
      const unhandled = vi.fn();
      process.on("unhandledRejection", unhandled);
      try {
        const h = harness();
        h.provider.request("a", () => {});
        h.provider.request("b", () => {});
        h.reads[0]!.d.resolve(h.blob("a"));
        await tick();
        h.provider.dispose();
        h.makes[0]!.d.reject(new Error("closed"));
        h.reads[1]!.d.reject(new Error("closed"));
        await tick();
        await tick();
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off("unhandledRejection", unhandled);
      }
    });

    it("ignores requests and withdrawals afterwards", async () => {
      const h = harness();
      const release = h.provider.request("a", () => {});
      h.provider.dispose();
      const { seen, listener } = states();
      const late = h.provider.request("b", listener);
      release();
      late();
      expect(seen).toEqual([]);
      expect(h.reads).toHaveLength(1);
    });

    it("does not call listeners of a withdrawn request", async () => {
      const h = harness();
      const { seen, listener } = states();
      const release = h.provider.request("a", listener);
      release();
      h.provider.dispose();
      expect(seen).toEqual([{ status: "loading" }]);
    });
  });
});
