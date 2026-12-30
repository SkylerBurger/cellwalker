import { describe, expect, it, vi } from "vitest";
import { CbzError } from "@panelwalker/cbz";
import { createBookOpener, type OpenableBook } from "./open-book.js";

function fakeBook() {
  const book = {
    pages: [],
    readPage: vi.fn(),
    readPageSize: vi.fn(),
    readWalkthrough: vi.fn(),
    close: vi.fn(),
  } satisfies OpenableBook;
  return book;
}

const findStart = async () => ({});
const file = (name: string) => new File([""], name);

describe("createBookOpener", () => {
  it("opens a file, loads it and reports it", async () => {
    const book = fakeBook();
    const load = vi.fn(async () => {});
    const onLoaded = vi.fn();
    const open = createBookOpener({
      findStart,
      openCbz: async () => book,
      reader: { load },
      onLoaded,
    });
    const f = file("a.cbz");
    expect(await open(f)).toBe(true);
    expect(load).toHaveBeenCalledWith(book, { start: undefined });
    expect(onLoaded).toHaveBeenCalledWith(book, f, {});
  });

  it("loads the book at its saved start", async () => {
    const book = fakeBook();
    const saved = {
      fingerprint: "fp",
      start: { mode: "page" as const, index: 7 },
    };
    const load = vi.fn(async () => {});
    const onLoading = vi.fn();
    const onLoaded = vi.fn();
    const open = createBookOpener({
      openCbz: async () => book,
      findStart: async () => saved,
      reader: { load },
      onLoading,
      onLoaded,
    });
    const f = file("a.cbz");
    await open(f);
    expect(onLoading).toHaveBeenCalledWith(book, saved);
    expect(load).toHaveBeenCalledWith(book, { start: saved.start });
    expect(onLoaded).toHaveBeenCalledWith(book, f, saved);
  });

  it("reports a CbzError and leaves the open book alone", async () => {
    const first = fakeBook();
    const error = new CbzError("invalid-zip", "bad");
    const openCbz = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(error);
    const load = vi.fn(async () => {});
    const onError = vi.fn();
    const open = createBookOpener({
      findStart,
      openCbz,
      reader: { load },
      onError,
    });
    await open(file("a.cbz"));
    const bad = file("b.txt");
    expect(await open(bad)).toBe(false);
    expect(onError).toHaveBeenCalledWith(error, bad);
    expect(load).toHaveBeenCalledTimes(1);
    expect(first.close).not.toHaveBeenCalled();
  });

  it("closes the replaced book once the new one is loaded", async () => {
    const first = fakeBook();
    const second = fakeBook();
    const books = [first, second];
    const open = createBookOpener({
      findStart,
      openCbz: async () => books.shift()!,
      reader: { load: async () => {} },
    });
    await open(file("a.cbz"));
    await open(file("b.cbz"));
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(second.close).not.toHaveBeenCalled();
  });

  it("lets the latest of two overlapping opens win", async () => {
    const slow = fakeBook();
    const fast = fakeBook();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const onLoaded = vi.fn();
    const open = createBookOpener({
      findStart,
      openCbz: async (f) => {
        if (f.name === "slow.cbz") await gate;
        return f.name === "slow.cbz" ? slow : fast;
      },
      reader: { load: async () => {} },
      onLoaded,
    });
    const first = open(file("slow.cbz"));
    expect(await open(file("fast.cbz"))).toBe(true);
    release();
    expect(await first).toBe(false);
    expect(slow.close).toHaveBeenCalled();
    expect(onLoaded).toHaveBeenCalledTimes(1);
    expect(onLoaded.mock.calls[0]?.[0]).toBe(fast);
  });

  it("keeps the book the reader adopted when load rejects, and closes the previous one", async () => {
    const first = fakeBook();
    const book = fakeBook();
    const books = [first, book];
    const error = new Error("boom");
    const onError = vi.fn();
    const onLoaded = vi.fn();
    const onLoading = vi.fn();
    let calls = 0;
    const open = createBookOpener({
      findStart,
      openCbz: async () => books.shift()!,
      reader: {
        load: async () => {
          if (++calls === 2) throw error;
        },
      },
      onLoading,
      onLoaded,
      onError,
    });
    await open(file("a.cbz"));
    const f = file("b.cbz");
    expect(await open(f)).toBe(false);
    expect(onLoading).toHaveBeenLastCalledWith(book, {});
    expect(book.close).not.toHaveBeenCalled();
    expect(first.close).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(error, f);
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });

  it("keeps an in-flight book when a newer file fails to open", async () => {
    const shown = fakeBook();
    const a = fakeBook();
    let finish!: () => void;
    const gate = new Promise<void>((r) => (finish = r));
    const onLoaded = vi.fn();
    const onError = vi.fn();
    const error = new CbzError("invalid-zip", "bad");
    const open = createBookOpener({
      findStart,
      openCbz: async (f) => {
        if (f.name === "bad.txt") throw error;
        return f.name === "shown.cbz" ? shown : a;
      },
      reader: {
        load: async (b) => {
          if (b === a) await gate;
        },
      },
      onLoaded,
      onError,
    });
    await open(file("shown.cbz"));
    const loading = open(file("a.cbz"));
    await Promise.resolve();
    await Promise.resolve();
    expect(await open(file("bad.txt"))).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
    finish();
    expect(await loading).toBe(true);
    expect(a.close).not.toHaveBeenCalled();
    expect(shown.close).toHaveBeenCalledOnce();
    expect(onLoaded).toHaveBeenLastCalledWith(a, expect.anything(), {});
  });

  it("drops an older open that resolves after a newer book has loaded", async () => {
    const a = fakeBook();
    const b = fakeBook();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const onLoaded = vi.fn();
    const open = createBookOpener({
      findStart,
      openCbz: async (f) => {
        if (f.name === "b.cbz") await gate;
        return f.name === "a.cbz" ? a : b;
      },
      reader: { load: async () => {} },
      onLoaded,
    });
    const pending = open(file("b.cbz"));
    expect(await open(file("a.cbz"))).toBe(true);
    release();
    // b requested first, a loaded since: b is the stale one.
    expect(await pending).toBe(false);
    expect(b.close).toHaveBeenCalled();
    expect(a.close).not.toHaveBeenCalled();
  });

  it("completes A when B is requested later and still pending", async () => {
    const a = fakeBook();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const onLoaded = vi.fn();
    const open = createBookOpener({
      findStart,
      openCbz: async (f) => {
        if (f.name === "b.cbz") await gate;
        return a;
      },
      reader: { load: async () => {} },
      onLoaded,
    });
    const first = open(file("a.cbz"));
    const second = open(file("b.cbz"));
    expect(await first).toBe(true);
    expect(a.close).not.toHaveBeenCalled();
    release();
    await second;
  });

  it("closes a book that a newer load replaced, even if its load failed", async () => {
    const a = fakeBook();
    const b = fakeBook();
    let fail!: () => void;
    const gate = new Promise<void>(
      (_, rej) => (fail = () => rej(new Error("x"))),
    );
    const onError = vi.fn();
    const open = createBookOpener({
      findStart,
      openCbz: async (f) => (f.name === "a.cbz" ? a : b),
      reader: {
        load: async (book) => {
          if (book === a) await gate;
        },
      },
      onError,
    });
    const first = open(file("a.cbz"));
    await Promise.resolve();
    await Promise.resolve();
    expect(await open(file("b.cbz"))).toBe(true);
    fail();
    expect(await first).toBe(false);
    expect(a.close).toHaveBeenCalledOnce();
    expect(b.close).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  describe("with a file still being fetched", () => {
    function setUp() {
      const fetched = Promise.withResolvers<File>();
      const load = vi.fn(async () => {});
      const onLoaded = vi.fn();
      const onError = vi.fn();
      const openCbz = vi.fn(async () => fakeBook());
      const reader = { load };
      const open = createBookOpener({
        findStart,
        openCbz,
        reader,
        onLoaded,
        onError,
      });
      return { fetched, open, openCbz, load, onLoaded, onError };
    }

    it("opens it when it arrives", async () => {
      const { fetched, open, onLoaded } = setUp();
      const opened = open(fetched.promise);
      const f = file("sample.cbz");
      fetched.resolve(f);
      expect(await opened).toBe(true);
      expect(onLoaded.mock.calls[0]?.[1]).toBe(f);
    });

    it("does not replace a book opened while it was fetched", async () => {
      const { fetched, open, load } = setUp();
      const opened = open(fetched.promise);
      expect(await open(file("own.cbz"))).toBe(true);
      fetched.resolve(file("sample.cbz"));
      expect(await opened).toBe(false);
      expect(load).toHaveBeenCalledOnce();
    });

    it("rejects if it can't be fetched", async () => {
      const { fetched, open, onError } = setUp();
      const opened = open(fetched.promise);
      fetched.reject(new Error("offline"));
      await expect(opened).rejects.toThrow("offline");
      expect(onError).not.toHaveBeenCalled();
    });

    it("keeps quiet about a failed fetch once a newer open started", async () => {
      const { fetched, open } = setUp();
      const opened = open(fetched.promise);
      await open(file("own.cbz"));
      fetched.reject(new Error("offline"));
      expect(await opened).toBe(false);
    });
  });
});
