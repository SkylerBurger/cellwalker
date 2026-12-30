// Camera limits for Preview while a shape is being edited. The player's own
// limits suit reading, so Preview works the camera out here and hands it over
// with `Reader.setCamera`.

import {
  fitBounds,
  shapeBounds,
  type Camera,
  type Point,
  type Viewport,
} from "@panelwalker/geometry";
import {
  DEFAULT_PADDING,
  MAX_ZOOM_FACTOR,
  type ViewTransform,
} from "@panelwalker/player";
import {
  constrainCamera,
  MAX_ZOOM_RATIO,
  panCamera,
  zoomAtScreenPoint,
  type Rect,
  type ZoomLimits,
} from "../canvas/camera.js";
import type { PreviewEditTarget } from "./preview-book.js";

/** The camera behind a resting transform. */
export function cameraOf(transform: ViewTransform, viewport: Viewport): Camera {
  return {
    center: transform.screenToView([viewport.width / 2, viewport.height / 2]),
    zoom: transform.zoom,
  };
}

type EditedCell = Pick<PreviewEditTarget, "shape" | "viewWidth">;

/**
 * The limits for editing `target`. Zooming out stops when the whole view fits,
 * or the cell if it reaches outside the view, with the player's own padding, so
 * no cell's normal framing is out of bounds. Zooming in goes as far as the main
 * canvas does, or as far as reading does if that is further (a small cell). The
 * zoom `camera` has is always allowed: an edit or a resize can move the limits
 * past it, and that must not make the picture jump.
 */
function editLimits(
  camera: Camera,
  viewport: Viewport,
  target: EditedCell,
): { content: Rect; limits: ZoomLimits } {
  const padding = DEFAULT_PADDING * Math.min(viewport.width, viewport.height);
  const cell = shapeBounds(target.shape, target.viewWidth);
  const x = Math.min(0, cell.x);
  const y = Math.min(0, cell.y);
  const content = {
    x,
    y,
    w: Math.max(target.viewWidth, cell.x + cell.w) - x,
    h: Math.max(1, cell.y + cell.h) - y,
  };
  const whole = fitBounds(content, viewport, padding).zoom;
  const reading = fitBounds(cell, viewport, padding).zoom * MAX_ZOOM_FACTOR;
  return {
    content,
    limits: {
      min: Math.min(whole, camera.zoom),
      max: Math.max(whole * MAX_ZOOM_RATIO, reading, camera.zoom),
    },
  };
}

/** How far Preview can zoom in while editing `target`, from `zoom`. */
export const maxEditZoom = (
  zoom: number,
  viewport: Viewport,
  target: EditedCell,
): number => editLimits({ center: [0, 0], zoom }, viewport, target).limits.max;

/**
 * Keeps `camera` where a little of the view, or of a cell reaching outside it,
 * is still on screen. The zoom does not change.
 */
export function constrainEditCamera(
  camera: Camera,
  viewport: Viewport,
  target: EditedCell,
): Camera {
  const { content, limits } = editLimits(camera, viewport, target);
  return constrainCamera(camera, viewport, content, limits);
}

/** Moves the content by (`dx`, `dy`) screen px, within the limits. */
export function panEditCamera(
  camera: Camera,
  viewport: Viewport,
  target: EditedCell,
  dx: number,
  dy: number,
): Camera {
  const { content, limits } = editLimits(camera, viewport, target);
  return panCamera(camera, viewport, content, limits, dx, dy);
}

/** Zooms by `factor` about a screen point, within the limits. */
export function zoomEditCamera(
  camera: Camera,
  viewport: Viewport,
  target: EditedCell,
  factor: number,
  screen: Point,
): Camera {
  const { content, limits } = editLimits(camera, viewport, target);
  return zoomAtScreenPoint(camera, viewport, content, limits, factor, screen);
}
