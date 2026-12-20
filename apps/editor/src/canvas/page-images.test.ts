import { describe, expect, it } from "vitest";
import { createPageImages, type PageImageState } from "./page-images.js";

interface Pending {
  path: string;
  resolve(blob: Blob): void;
  reject(error: unknown): void;
}

function setup(concurrency = 2) {
  const pending: Pending[] = [];
  const live = new Set<string>();
  const revoked: string[] = [];
  let made = 0;
  const images = createPageImages(
    {
      readPage: (path) =>
        new Promise<Blob>((resolve, reject) => {
          pending.push({ path, resolve, reject });
        }),
      createObjectURL: () => {
        const url = `blob:${++made}`;
        live.add(url);
        return url;
      },
      revokeObjectURL: (url) => {
        live.delete(url);
        revoked.push(url);
      },
    },
    { concurrency },
  );
  const take = (path: string) => pending.find((p) => p.path === path)!;
  const state = (path: string): PageImageState | undefined =>
    images.getSnapshot().get(path);
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { images, pending, live, revoked, take, state, flush };
}

describe("page images", () => {
  it("starts the current pages before the neighbours", () => {
    const t = setup(2);
    t.images.setWindow(["a", "b"], ["c", "d"]);
    expect(t.pending.map((p) => p.path)).toEqual(["a", "b"]);
    expect(t.state("c")).toEqual({ status: "loading" });
  });

  it("loads the next ones as reads finish, in order", async () => {
    const t = setup(1);
    t.images.setWindow(["a"], ["c", "d"]);
    t.take("a").resolve(new Blob());
    await t.flush();
    expect(t.state("a")).toMatchObject({ status: "ready" });
    expect(t.pending.map((p) => p.path)).toEqual(["a", "c"]);
  });

  it("a new window re-prioritises waiting pages", async () => {
    const t = setup(1);
    t.images.setWindow(["a"], ["b", "c"]);
    t.images.setWindow(["c"], ["a", "b"]);
    t.take("a").resolve(new Blob());
    await t.flush();
    expect(t.pending.map((p) => p.path)).toEqual(["a", "c"]);
  });

  it("evicts pages outside the window and revokes their URLs", async () => {
    const t = setup();
    t.images.setWindow(["a", "b"], []);
    t.take("a").resolve(new Blob());
    t.take("b").resolve(new Blob());
    await t.flush();
    expect(t.live.size).toBe(2);
    t.images.setWindow(["b"], ["c"]);
    expect(t.live.size).toBe(1);
    expect(t.state("a")).toBeUndefined();
    expect(t.state("b")).toMatchObject({ status: "ready" });
  });

  it("keeps a page that stays in the window without reloading it", async () => {
    const t = setup();
    t.images.setWindow(["a"], []);
    t.take("a").resolve(new Blob());
    await t.flush();
    t.images.setWindow([], ["a"]);
    expect(t.pending).toHaveLength(1);
    expect(t.revoked).toEqual([]);
  });

  it("ignores a late result after eviction and makes no URL", async () => {
    const t = setup();
    t.images.setWindow(["a"], []);
    t.images.setWindow(["b"], []);
    t.take("a").resolve(new Blob());
    await t.flush();
    expect(t.live.size).toBe(0);
    expect(t.state("a")).toBeUndefined();
  });

  it("a page evicted and wanted again loads afresh, ignoring the old read", async () => {
    const t = setup(3);
    t.images.setWindow(["a"], []);
    t.images.setWindow(["b"], []);
    t.images.setWindow(["a"], []);
    const reads = t.pending.filter((p) => p.path === "a");
    expect(reads).toHaveLength(2);
    reads[0]!.resolve(new Blob());
    await t.flush();
    expect(t.live.size).toBe(0);
    reads[1]!.resolve(new Blob());
    await t.flush();
    expect(t.live.size).toBe(1);
  });

  it("ignores late results after dispose and revokes everything", async () => {
    const t = setup();
    t.images.setWindow(["a", "b"], []);
    t.take("a").resolve(new Blob());
    await t.flush();
    t.images.dispose();
    t.take("b").resolve(new Blob());
    await t.flush();
    expect(t.live.size).toBe(0);
    expect(t.images.disposed).toBe(true);
    t.images.dispose();
    t.images.setWindow(["z"], []);
    expect(t.pending.map((p) => p.path)).toEqual(["a", "b"]);
  });

  it("reports failures as unreadable, with no unhandled rejection", async () => {
    const t = setup();
    t.images.setWindow(["a"], []);
    t.take("a").reject(new Error("closed"));
    await t.flush();
    expect(t.state("a")).toEqual({ status: "unreadable" });
  });

  it("notifies subscribers with a new snapshot on each change", async () => {
    const t = setup();
    let calls = 0;
    const off = t.images.subscribe(() => calls++);
    const first = t.images.getSnapshot();
    t.images.setWindow(["a"], []);
    expect(calls).toBe(1);
    expect(t.images.getSnapshot()).not.toBe(first);
    t.take("a").resolve(new Blob());
    await t.flush();
    expect(calls).toBe(2);
    off();
    t.images.setWindow([], []);
    expect(calls).toBe(2);
  });

  it("survives a StrictMode style create, dispose, create", () => {
    const a = setup();
    a.images.setWindow(["a"], []);
    a.images.dispose();
    const b = setup();
    b.images.setWindow(["a"], []);
    expect(b.pending).toHaveLength(1);
  });
});
