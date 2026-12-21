import { describe, expect, it, vi } from "vitest";
import { CbzError } from "@cellwalker/cbz";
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

const file = (name: string) => new File([""], name);

describe("createBookOpener", () => {
  it("opens a file, loads it and reports it", async () => {
    const book = fakeBook();
    const load = vi.fn(async () => {});
    const onLoaded = vi.fn();
    const open = createBookOpener({
      openCbz: async () => book,
      reader: { load },
      onLoaded,
    });
    const f = file("a.cbz");
    expect(await open(f)).toBe(true);
    expect(load).toHaveBeenCalledWith(book);
    expect(onLoaded).toHaveBeenCalledWith(book, f);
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

  it("closes the new book and reports when the reader fails to load it", async () => {
    const book = fakeBook();
    const error = new Error("boom");
    const onError = vi.fn();
    const onLoaded = vi.fn();
    const onLoading = vi.fn();
    const open = createBookOpener({
      openCbz: async () => book,
      reader: {
        load: async () => {
          throw error;
        },
      },
      onLoading,
      onLoaded,
      onError,
    });
    const f = file("a.cbz");
    expect(await open(f)).toBe(false);
    expect(onLoading).toHaveBeenCalledWith(book, f);
    expect(book.close).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(error, f);
    expect(onLoaded).not.toHaveBeenCalled();
  });
});
