import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReaderBook } from "@panelwalker/player";
import { MIN_COVER_MS, createCover } from "./cover.js";

function setup(
  options: { decode?: () => Promise<void>; motion?: boolean } = {},
) {
  const { decode = async () => {}, motion = true } = options;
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
  /** The slides started; `end` finishes one, as the browser would. */
  const slides: { end(): Promise<void>; cancel: () => void }[] = [];
  const slideOff = () => {
    if (!motion) return null;
    let resolve!: () => void;
    let reject!: (cause: unknown) => void;
    const finished = new Promise<Animation>((res, rej) => {
      resolve = () => res({} as Animation);
      reject = rej;
    });
    const cancel = vi.fn(() => reject(new Error("cancelled")));
    const end = async () => {
      resolve();
      await finished;
    };
    slides.push({ end, cancel });
    return { finished, cancel };
  };
  const reveal = vi.fn();
  const done = vi.fn();
  const cover = createCover(image, slideOff);
  return { image, readPage, book, cover, slides, reveal, done };
}

describe("createCover", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows the first page for its minimum time, then slides it off", async () => {
    const h = setup();
    await h.cover.show(h.book);
    expect(h.readPage).toHaveBeenCalledWith("p0");
    expect(h.image.hidden).toBe(false);
    vi.advanceTimersByTime(100);
    h.cover.finish(h.reveal, h.done);
    vi.advanceTimersByTime(MIN_COVER_MS - 101);
    expect(h.reveal).not.toHaveBeenCalled();
    expect(h.slides).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(h.reveal).toHaveBeenCalledTimes(1);
    expect(h.slides).toHaveLength(1);
    expect(h.image.hidden).toBe(false);
    expect(h.done).not.toHaveBeenCalled();
    await h.slides[0]!.end();
    expect(h.done).toHaveBeenCalledTimes(1);
    expect(h.image.hidden).toBe(true);
  });

  it("slides off at once when the minimum time has passed", async () => {
    const h = setup();
    await h.cover.show(h.book);
    vi.advanceTimersByTime(MIN_COVER_MS);
    h.cover.finish(h.reveal, h.done);
    expect(h.slides).toHaveLength(1);
  });

  it("goes without a slide when there is to be no motion", async () => {
    const h = setup({ motion: false });
    await h.cover.show(h.book);
    h.cover.finish(h.reveal, h.done);
    vi.advanceTimersByTime(MIN_COVER_MS);
    expect(h.reveal).toHaveBeenCalledTimes(1);
    expect(h.done).toHaveBeenCalledTimes(1);
    expect(h.image.hidden).toBe(true);
  });

  it("is skipped when the page is ready first", async () => {
    let decoded!: () => void;
    const h = setup({ decode: () => new Promise((r) => (decoded = r)) });
    const showing = h.cover.show(h.book);
    await vi.waitFor(() => expect(h.image.decode).toHaveBeenCalled());
    h.cover.finish(h.reveal, h.done);
    expect(h.done).toHaveBeenCalledTimes(1);
    expect(h.slides).toHaveLength(0);
    decoded();
    await showing;
    expect(h.image.hidden).toBe(true);
  });

  it("leaves the splash alone when the cover cannot be shown", async () => {
    const h = setup({ decode: () => Promise.reject(new Error("bad image")) });
    await h.cover.show(h.book);
    expect(h.image.hidden).toBe(true);
    h.cover.finish(h.reveal, h.done);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("forgets a waiting finish on reset, and frees the image", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const h = setup();
    await h.cover.show(h.book);
    h.cover.finish(h.reveal, h.done);
    h.cover.reset();
    vi.advanceTimersByTime(MIN_COVER_MS * 2);
    expect(h.reveal).not.toHaveBeenCalled();
    expect(h.done).not.toHaveBeenCalled();
    expect(h.image.hidden).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("cancels a running slide on reset, without calling done", async () => {
    const h = setup();
    await h.cover.show(h.book);
    vi.advanceTimersByTime(MIN_COVER_MS);
    h.cover.finish(h.reveal, h.done);
    h.cover.reset();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.slides[0]!.cancel).toHaveBeenCalledTimes(1);
    expect(h.done).not.toHaveBeenCalled();
    expect(h.image.hidden).toBe(true);
  });
});
