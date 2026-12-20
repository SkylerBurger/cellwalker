import { describe, expect, it, vi } from "vitest";
import {
  renderThumbnail,
  THUMBNAIL_QUALITY,
  THUMBNAIL_TYPE,
  type BitmapLike,
  type RenderDeps,
} from "./render.js";

function setup(bitmap: { width: number; height: number }, encodeFails = false) {
  const close = vi.fn();
  const draw = vi.fn();
  const encoded = new Blob(["thumb"]);
  const encode = vi.fn(() =>
    encodeFails
      ? Promise.reject(new Error("encode"))
      : Promise.resolve(encoded),
  );
  const createCanvas = vi.fn(() => ({ draw, encode }));
  const bm: BitmapLike = { ...bitmap, close };
  const deps: RenderDeps = {
    createBitmap: () => Promise.resolve(bm),
    createCanvas,
  };
  return { deps, close, draw, encode, createCanvas, encoded, bm };
}

describe("renderThumbnail", () => {
  it("scales to the target height, keeping proportions, and closes the bitmap", async () => {
    const t = setup({ width: 800, height: 1200 });
    const out = await renderThumbnail(new Blob(["x"]), 280, t.deps);
    expect(out).toBe(t.encoded);
    expect(t.createCanvas).toHaveBeenCalledWith(187, 280);
    expect(t.draw).toHaveBeenCalledWith(t.bm);
    expect(t.encode).toHaveBeenCalledWith(THUMBNAIL_TYPE, THUMBNAIL_QUALITY);
    expect(t.close).toHaveBeenCalledTimes(1);
  });

  it("never enlarges a small page", async () => {
    const t = setup({ width: 100, height: 150 });
    await renderThumbnail(new Blob(["x"]), 280, t.deps);
    expect(t.createCanvas).toHaveBeenCalledWith(100, 150);
  });

  it("keeps at least one pixel on a thin page", async () => {
    const t = setup({ width: 1, height: 5000 });
    await renderThumbnail(new Blob(["x"]), 280, t.deps);
    expect(t.createCanvas).toHaveBeenCalledWith(1, 280);
  });

  it("closes the bitmap when encoding fails", async () => {
    const t = setup({ width: 800, height: 1200 }, true);
    await expect(renderThumbnail(new Blob(["x"]), 280, t.deps)).rejects.toThrow(
      "encode",
    );
    expect(t.close).toHaveBeenCalledTimes(1);
  });

  it("rejects when decoding fails", async () => {
    const deps: RenderDeps = {
      createBitmap: () => Promise.reject(new Error("decode")),
      createCanvas: () => {
        throw new Error("unused");
      },
    };
    await expect(renderThumbnail(new Blob(["x"]), 280, deps)).rejects.toThrow(
      "decode",
    );
  });
});
