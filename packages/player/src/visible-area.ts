/** A rectangle in layout-viewport CSS px, like `getBoundingClientRect()`. */
export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The part of `VisualViewport` the visible-area calculation reads. */
export interface ViewportLike {
  readonly scale: number;
  readonly offsetLeft: number;
  readonly offsetTop: number;
  readonly width: number;
  readonly height: number;
}

/** Scales this close to 1 count as unzoomed; browsers report float noise. */
export const ZOOM_TOLERANCE = 0.01;

/** True when the page is pinch-zoomed in. Without a viewport it is not. */
export function isZoomed(
  viewport: Pick<ViewportLike, "scale"> | null,
): boolean {
  return viewport !== null && viewport.scale > 1 + ZOOM_TOLERANCE;
}

/**
 * The part of `rect` a reader can see and tap, or null if there is none.
 *
 * Unzoomed it is the whole rect: an on-screen keyboard that shrinks the
 * viewport must not move tap zones. Zoomed, the rect is clipped to the visual
 * viewport, since zones laid over the whole element could be off screen. Both
 * are in the same layout-viewport CSS px as `clientX` and `clientY`.
 */
export function visibleArea(
  rect: Area,
  viewport: ViewportLike | null,
): Area | null {
  let { left, top } = rect;
  let right = rect.left + rect.width;
  let bottom = rect.top + rect.height;
  if (isZoomed(viewport) && viewport !== null) {
    left = Math.max(left, viewport.offsetLeft);
    top = Math.max(top, viewport.offsetTop);
    right = Math.min(right, viewport.offsetLeft + viewport.width);
    bottom = Math.min(bottom, viewport.offsetTop + viewport.height);
  }
  const width = right - left;
  const height = bottom - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}
