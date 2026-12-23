import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReaderBook } from "@cellwalker/player";
import { MIN_COVER_MS, createCover } from "./cover.js";

function setup(decode: () => Promise<void> = async () => {}) {
  const image = {
    src: "",
    hidden: true,
    decode: vi.fn(decode),
    removeAttribute: vi.fn(() => void (image.src = "")),
  };
  const readPage = vi.fn(async (path: string) => new Blob([path]));
  const book = {
    pages: [{ path: "p0" }, { path: "p1" }],
    readPage,
  } as unknown as ReaderBook;
  return { image, readPage, book, cover: createCover(image) };
}

describe("createCover", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows the first page and keeps it up for its minimum time", async () => {
    const h = setup();
    const then = vi.fn();
    await h.cover.show(h.book);
    expect(h.readPage).toHaveBeenCalledWith("p0");
    expect(h.image.hidden).toBe(false);
    vi.advanceTimersByTime(100);
    h.cover.finish(then);
    vi.advanceTimersByTime(MIN_COVER_MS - 101);
    expect(then).not.toHaveBeenCalled();
    expect(h.image.hidden).toBe(false);
    vi.advanceTimersByTime(1);
    expect(then).toHaveBeenCalledTimes(1);
    expect(h.image.hidden).toBe(true);
  });

  it("adds no wait once the minimum time has passed", async () => {
    const h = setup();
    const then = vi.fn();
    await h.cover.show(h.book);
    vi.advanceTimersByTime(MIN_COVER_MS);
    h.cover.finish(then);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it("is skipped when the page is ready first", async () => {
    let decoded!: () => void;
    const h = setup(() => new Promise<void>((r) => (decoded = r)));
    const then = vi.fn();
    const showing = h.cover.show(h.book);
    await vi.waitFor(() => expect(h.image.decode).toHaveBeenCalled());
    h.cover.finish(then);
    expect(then).toHaveBeenCalledTimes(1);
    decoded();
    await showing;
    expect(h.image.hidden).toBe(true);
  });

  it("leaves the splash alone when the cover cannot be shown", async () => {
    const h = setup(() => Promise.reject(new Error("bad image")));
    const then = vi.fn();
    await h.cover.show(h.book);
    expect(h.image.hidden).toBe(true);
    h.cover.finish(then);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it("forgets a waiting finish on reset, and frees the image", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const h = setup();
    const then = vi.fn();
    await h.cover.show(h.book);
    h.cover.finish(then);
    h.cover.reset();
    vi.advanceTimersByTime(MIN_COVER_MS * 2);
    expect(then).not.toHaveBeenCalled();
    expect(h.image.hidden).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});
