// Decodes a page and encodes a small copy of it. Browser APIs are injected so
// the steps can be tested without one.

export interface BitmapLike {
  width: number;
  height: number;
  close(): void;
}

export interface CanvasLike {
  /** Draws a bitmap scaled to the whole canvas. */
  draw(bitmap: BitmapLike): void;
  encode(type: string, quality: number): Promise<Blob>;
}

export interface RenderDeps {
  createBitmap(blob: Blob): Promise<BitmapLike>;
  createCanvas(width: number, height: number): CanvasLike;
}

export const THUMBNAIL_TYPE = "image/webp";
export const THUMBNAIL_QUALITY = 0.8;

/**
 * A copy of the page `targetHeight` pixels high (never enlarged), keeping its
 * proportions. The decoded bitmap is always closed.
 */
export async function renderThumbnail(
  page: Blob,
  targetHeight: number,
  deps: RenderDeps,
): Promise<Blob> {
  const bitmap = await deps.createBitmap(page);
  try {
    const scale = Math.min(1, targetHeight / bitmap.height);
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const canvas = deps.createCanvas(width, height);
    canvas.draw(bitmap);
    return await canvas.encode(THUMBNAIL_TYPE, THUMBNAIL_QUALITY);
  } finally {
    bitmap.close();
  }
}

/** The real browser APIs: an OffscreenCanvas where there is one, else a <canvas>. */
export const browserRenderDeps: RenderDeps = {
  createBitmap: (blob) => createImageBitmap(blob),
  createCanvas(width, height) {
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No 2d canvas context");
      return {
        draw: (bitmap) =>
          context.drawImage(bitmap as ImageBitmap, 0, 0, width, height),
        encode: (type, quality) => canvas.convertToBlob({ type, quality }),
      };
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2d canvas context");
    return {
      draw: (bitmap) =>
        context.drawImage(bitmap as ImageBitmap, 0, 0, width, height),
      encode: (type, quality) =>
        new Promise((resolve, reject) =>
          canvas.toBlob(
            (blob) =>
              blob ? resolve(blob) : reject(new Error("Encoding failed")),
            type,
            quality,
          ),
        ),
    };
  },
};

/**
 * Sharp on a 2x screen at the views panel's widest: 28rem shows thumbnails
 * about 245 CSS pixels high (see `.strip-pages` in index.css).
 */
export const THUMBNAIL_RENDER_HEIGHT = 490;

export const renderBrowserThumbnail = (page: Blob) =>
  renderThumbnail(page, THUMBNAIL_RENDER_HEIGHT, browserRenderDeps);
