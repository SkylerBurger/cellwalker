import type { Viewport } from "@panelwalker/geometry";
import type { Frame } from "./transition.js";

/** Finds the decoded image of a page file; undefined if it is not ready. */
export type ImageLookup = (file: string) => CanvasImageSource | undefined;

/**
 * Paints frames. It makes no playback decisions: it draws exactly the frame it
 * is given, and skips pages whose image the lookup does not have.
 */
export interface Renderer {
  /**
   * Sets the drawing size: `viewport` in CSS pixels, `pixelRatio` device
   * pixels per CSS pixel. Must be called before the first `render`.
   */
  resize(viewport: Viewport, pixelRatio: number): void;
  /**
   * Paints `frame` in full. Each page image is stretched to its page's
   * rectangle, whatever the image's own pixel size.
   */
  render(frame: Frame, images: ImageLookup): void;
}
