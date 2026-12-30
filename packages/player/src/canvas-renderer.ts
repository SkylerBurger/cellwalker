import type { Viewport } from "@panelwalker/geometry";
import type { PlaybackView } from "./steps.js";
import type { ImageLookup, Renderer } from "./renderer.js";
import type { Frame } from "./transition.js";

/** How far past the canvas edges the covering rectangle reaches, in pixels. */
const COVER_MARGIN = 2;

/** View-to-device mapping of one frame. */
interface Projection {
  /** Device x of view x = 0. */
  originX: number;
  originY: number;
  /** Device pixels per view unit, per axis. */
  scaleX: number;
  scaleY: number;
}

/**
 * Canvas 2D renderer. The app sets the canvas's CSS size; this sets only the
 * backing store size, from the viewport and the pixel ratio.
 */
export class CanvasRenderer implements Renderer {
  /**
   * Opacity of the cover painted outside the mask, 0 to 1. Below 1 the artwork
   * around the cell shows through. Takes effect on the next `render`.
   */
  maskOpacity = 1;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private viewport: Viewport | null = null;
  /** Device pixels per CSS pixel, per axis, from the actual backing size. */
  private pixelScaleX = 1;
  private pixelScaleY = 1;
  private readonly projection: Projection = {
    originX: 0,
    originY: 0,
    scaleX: 1,
    scaleY: 1,
  };

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("CanvasRenderer: the canvas has no 2D context");
    }
    this.canvas = canvas;
    this.ctx = ctx;
  }

  resize(viewport: Viewport, pixelRatio: number): void {
    const width = Math.max(1, Math.round(viewport.width * pixelRatio));
    const height = Math.max(1, Math.round(viewport.height * pixelRatio));
    // Assigning either size clears the canvas, so only do it on a change.
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.viewport = { width: viewport.width, height: viewport.height };
    // From the real backing size, so rounding leaves no uncovered edge.
    this.pixelScaleX = width / viewport.width;
    this.pixelScaleY = height / viewport.height;
  }

  render(frame: Frame, images: ImageLookup): void {
    const { viewport, ctx } = this;
    if (!viewport) {
      throw new Error("CanvasRenderer: call resize() before render()");
    }
    const { width, height } = this.canvas;

    const { center, zoom } = frame.camera;
    const p = this.projection;
    p.scaleX = zoom * this.pixelScaleX;
    p.scaleY = zoom * this.pixelScaleY;
    p.originX = (viewport.width / 2 - center[0] * zoom) * this.pixelScaleX;
    p.originY = (viewport.height / 2 - center[1] * zoom) * this.pixelScaleY;

    ctx.fillStyle = frame.background;
    ctx.fillRect(0, 0, width, height);

    for (const layer of frame.layers) {
      ctx.globalAlpha = layer.alpha;
      this.drawView(layer.view, p, images);
    }
    ctx.globalAlpha = 1;

    // Hide everything outside the mask by painting the background over it: a
    // rectangle plus the mask polygon, filled "evenodd", leaves the polygon's
    // inside untouched. Unlike clip(), a filled path has anti-aliased edges,
    // where a clip can look jagged.
    ctx.fillStyle = frame.background;
    ctx.beginPath();
    ctx.moveTo(-COVER_MARGIN, -COVER_MARGIN);
    ctx.lineTo(width + COVER_MARGIN, -COVER_MARGIN);
    ctx.lineTo(width + COVER_MARGIN, height + COVER_MARGIN);
    ctx.lineTo(-COVER_MARGIN, height + COVER_MARGIN);
    ctx.closePath();
    const { mask } = frame;
    for (let i = 0; i < mask.length; i++) {
      const [x, y] = mask[i]!;
      const sx = p.originX + x * p.scaleX;
      const sy = p.originY + y * p.scaleY;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    if (mask.length > 0) ctx.closePath();
    ctx.globalAlpha = this.maskOpacity;
    ctx.fill("evenodd");
    ctx.globalAlpha = 1;
  }

  private drawView(view: PlaybackView, p: Projection, images: ImageLookup) {
    const { pages } = view.layout;
    const spread = pages.length === 2;
    // In a spread, draw the left page first so the overlap lies under its
    // neighbour.
    const swap = spread && pages[1]!.offsetX < pages[0]!.offsetX;
    for (let k = 0; k < pages.length; k++) {
      const page = pages[swap ? pages.length - 1 - k : k]!;
      const file = view.files[page.pageIndex];
      const image = file === undefined ? undefined : images(file);
      if (!image) continue;
      const x = p.originX + page.offsetX * p.scaleX;
      const width = page.scaledWidth * p.scaleX;
      // Two pages meeting at a fractional pixel can leave a hairline of the
      // background between them. The left page is drawn one device pixel
      // wider, under its neighbour, which closes it.
      const overlap = spread && k === 0 ? 1 : 0;
      this.ctx.drawImage(image, x, p.originY, width + overlap, p.scaleY);
    }
  }
}
