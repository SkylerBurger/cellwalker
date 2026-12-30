import type { Viewport } from "@panelwalker/geometry";
import type { ImageLookup, Renderer } from "./renderer.js";
import type { Frame } from "./transition.js";

/**
 * Wraps a renderer so a new player can take over a canvas without a blank
 * flash. A player draws its plain background (a frame with no layers) while
 * its first pages decode; while holding, those frames are dropped and the old
 * picture stays up until the first frame with layers.
 *
 * A size change clears the canvas, so holding stops there: the old picture is
 * gone and the background is the better thing to show.
 */
export class HoldingRenderer implements Renderer {
  private holding = false;
  private size: { viewport: Viewport; pixelRatio: number } | null = null;

  constructor(private readonly inner: Renderer) {}

  /** Drops layer-less frames until the first frame with layers. */
  hold(): void {
    this.holding = true;
  }

  /** Stops holding; returns whether it was. */
  release(): boolean {
    const was = this.holding;
    this.holding = false;
    return was;
  }

  resize(viewport: Viewport, pixelRatio: number): void {
    const { size } = this;
    if (
      size &&
      (size.viewport.width !== viewport.width ||
        size.viewport.height !== viewport.height ||
        size.pixelRatio !== pixelRatio)
    ) {
      this.holding = false;
    }
    this.size = { viewport: { ...viewport }, pixelRatio };
    this.inner.resize(viewport, pixelRatio);
  }

  render(frame: Frame, images: ImageLookup): void {
    if (this.holding) {
      if (frame.layers.length === 0) return;
      this.holding = false;
    }
    this.inner.render(frame, images);
  }
}
