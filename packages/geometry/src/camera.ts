import type { Point } from "./shapes.js";

/** Size of the on-screen viewport, in screen pixels. */
export interface Viewport {
  width: number;
  height: number;
}

/** A camera over view space. */
export interface Camera {
  /** View-space point shown at the center of the viewport. */
  center: Point;
  /** Screen pixels per view unit. */
  zoom: number;
}

/**
 * Computes the camera that fits a view-space box inside a viewport.
 *
 * `bounds` is in view units (page height = 1). `viewport` is in screen
 * pixels. `padding` is a margin in screen pixels applied on every side of the
 * viewport (default 0). The box is centered, and the limiting axis touches the
 * padded edges exactly; the other axis has slack. A box with zero width (or
 * height) is fitted using the other axis only.
 *
 * @throws RangeError on non-finite input, a negative box size, a box with
 *   zero width and height, a non-positive viewport, negative padding, or
 *   padding that leaves no room in the viewport.
 */
export function fitBounds(
  bounds: { x: number; y: number; w: number; h: number },
  viewport: Viewport,
  padding = 0,
): Camera {
  const { x, y, w, h } = bounds;
  const { width, height } = viewport;
  for (const v of [x, y, w, h, width, height, padding]) {
    if (!Number.isFinite(v)) {
      throw new RangeError("fitBounds inputs must be finite numbers");
    }
  }
  if (w < 0 || h < 0) {
    throw new RangeError("bounds width and height must not be negative");
  }
  if (w === 0 && h === 0) {
    throw new RangeError("bounds must have a non-zero width or height");
  }
  if (width <= 0 || height <= 0) {
    throw new RangeError("viewport width and height must be positive");
  }
  if (padding < 0) {
    throw new RangeError("padding must not be negative");
  }
  const aw = width - 2 * padding;
  const ah = height - 2 * padding;
  if (aw <= 0 || ah <= 0) {
    throw new RangeError("padding leaves no room in the viewport");
  }
  const zoom = w === 0 ? ah / h : h === 0 ? aw / w : Math.min(aw / w, ah / h);
  return { center: [x + w / 2, y + h / 2], zoom };
}

/**
 * Maps a screen point to view space; the inverse of the camera projection
 * `screen = viewport / 2 + (view - center) * zoom`.
 *
 * `point` is in CSS pixels relative to the viewport's top-left corner.
 */
export function screenToView(
  camera: Camera,
  viewport: Viewport,
  point: Point,
): Point {
  const { center, zoom } = camera;
  return [
    center[0] + (point[0] - viewport.width / 2) / zoom,
    center[1] + (point[1] - viewport.height / 2) / zoom,
  ];
}

/**
 * Maps a view-space point to screen space; the inverse of `screenToView`.
 *
 * The result is in CSS pixels relative to the viewport's top-left corner.
 */
export function viewToScreen(
  camera: Camera,
  viewport: Viewport,
  point: Point,
): Point {
  const { center, zoom } = camera;
  return [
    viewport.width / 2 + (point[0] - center[0]) * zoom,
    viewport.height / 2 + (point[1] - center[1]) * zoom,
  ];
}
