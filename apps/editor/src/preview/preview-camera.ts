// Camera limits for Preview while a shape is being edited. The player's own
// limits suit reading, so Preview works the camera out here and hands it over
// with `Reader.setCamera`.

import {
  fitBounds,
  shapeBounds,
  type Camera,
  type Viewport,
} from "@cellwalker/geometry";
import {
  DEFAULT_PADDING,
  MAX_ZOOM_FACTOR,
  type ViewTransform,
} from "@cellwalker/player";
import { constrainCamera, MAX_ZOOM_RATIO } from "../canvas/camera.js";
import type { PreviewEditTarget } from "./preview-book.js";

/** The camera behind a resting transform. */
export function cameraOf(transform: ViewTransform, viewport: Viewport): Camera {
  return {
    center: transform.screenToView([viewport.width / 2, viewport.height / 2]),
    zoom: transform.zoom,
  };
}

/**
 * Keeps `camera` within the limits for editing `target`. Zooming out stops
 * when the whole view fits, with the player's own padding, so no cell's normal
 * framing is out of bounds. Zooming in goes as far as the main canvas does, or
 * as far as reading does if that is further (a small cell). Panning stops while
 * a little of the view is still on screen.
 */
export function constrainEditCamera(
  camera: Camera,
  viewport: Viewport,
  target: Pick<PreviewEditTarget, "shape" | "viewWidth">,
): Camera {
  const padding = DEFAULT_PADDING * Math.min(viewport.width, viewport.height);
  const view = { x: 0, y: 0, w: target.viewWidth, h: 1 };
  const min = fitBounds(view, viewport, padding).zoom;
  const cell = shapeBounds(target.shape, target.viewWidth);
  const reading = fitBounds(cell, viewport, padding).zoom * MAX_ZOOM_FACTOR;
  return constrainCamera(camera, viewport, view, {
    min,
    max: Math.max(min * MAX_ZOOM_RATIO, reading),
  });
}
