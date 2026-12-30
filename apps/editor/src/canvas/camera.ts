// Pure camera math for the editor canvas. A camera is `{ center, zoom }` over
// view space (page height = 1); `zoom` is screen pixels per view unit. Screen
// points are in pixels from the canvas's top-left corner.

import {
  clamp,
  type Camera,
  type Point,
  type Viewport,
} from "@panelwalker/geometry";

/** A box in view units. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Furthest zoom out, as a fraction of the fit zoom. */
export const MIN_ZOOM_RATIO = 0.25;
/** Furthest zoom in, as a multiple of the fit zoom. */
export const MAX_ZOOM_RATIO = 20;
/** At least this much of the content (in screen px) stays on screen. */
export const MIN_VISIBLE_PX = 64;

export interface ZoomLimits {
  min: number;
  max: number;
}

/** Zoom limits for a view whose fit zoom is `fitZoom`. */
export function zoomLimits(fitZoom: number): ZoomLimits {
  return { min: fitZoom * MIN_ZOOM_RATIO, max: fitZoom * MAX_ZOOM_RATIO };
}

/** The view point shown under a screen point. */
export function screenToView(
  camera: Camera,
  viewport: Viewport,
  screen: Point,
): Point {
  return [
    camera.center[0] + (screen[0] - viewport.width / 2) / camera.zoom,
    camera.center[1] + (screen[1] - viewport.height / 2) / camera.zoom,
  ];
}

/** The screen point where a view point is shown. */
export function viewToScreen(
  camera: Camera,
  viewport: Viewport,
  point: Point,
): Point {
  return [
    viewport.width / 2 + (point[0] - camera.center[0]) * camera.zoom,
    viewport.height / 2 + (point[1] - camera.center[1]) * camera.zoom,
  ];
}

/**
 * Keeps the zoom within `limits`, and the camera where at least
 * `MIN_VISIBLE_PX` of `content` (or all of it, if it is smaller on screen)
 * stays in the viewport, so the view can never be lost off screen.
 */
export function constrainCamera(
  camera: Camera,
  viewport: Viewport,
  content: Rect,
  limits: ZoomLimits,
): Camera {
  const zoom = clamp(camera.zoom, limits.min, limits.max);
  const axis = (
    center: number,
    start: number,
    size: number,
    extent: number,
  ) => {
    const half = extent / (2 * zoom);
    const keep = Math.min(MIN_VISIBLE_PX, size * zoom) / zoom;
    return clamp(center, start + keep - half, start + size - keep + half);
  };
  return {
    center: [
      axis(camera.center[0], content.x, content.w, viewport.width),
      axis(camera.center[1], content.y, content.h, viewport.height),
    ],
    zoom,
  };
}

/**
 * Moves the content by `(dx, dy)` screen pixels, as when dragging it. The
 * result is not constrained: pass it through `constrainCamera`.
 */
export function panByScreen(camera: Camera, dx: number, dy: number): Camera {
  return {
    center: [
      camera.center[0] - dx / camera.zoom,
      camera.center[1] - dy / camera.zoom,
    ],
    zoom: camera.zoom,
  };
}

/** Pans by screen pixels and constrains the result. */
export function panCamera(
  camera: Camera,
  viewport: Viewport,
  content: Rect,
  limits: ZoomLimits,
  dx: number,
  dy: number,
): Camera {
  return constrainCamera(
    panByScreen(camera, dx, dy),
    viewport,
    content,
    limits,
  );
}

/**
 * Zooms by `factor` around a screen point: the view point under it stays
 * under it, also when the zoom limit stops the zoom short. (Only the pan
 * constraint can move it, and only when the camera was already past it.)
 */
export function zoomAtScreenPoint(
  camera: Camera,
  viewport: Viewport,
  content: Rect,
  limits: ZoomLimits,
  factor: number,
  screen: Point,
): Camera {
  if (!Number.isFinite(factor) || factor <= 0) return camera;
  const zoom = clamp(camera.zoom * factor, limits.min, limits.max);
  const anchor = screenToView(camera, viewport, screen);
  return constrainCamera(
    {
      center: [
        anchor[0] - (screen[0] - viewport.width / 2) / zoom,
        anchor[1] - (screen[1] - viewport.height / 2) / zoom,
      ],
      zoom,
    },
    viewport,
    content,
    limits,
  );
}

/** Zoom as a percentage of the fit zoom (100 = fit). */
export function zoomPercent(zoom: number, fitZoom: number): number {
  return fitZoom > 0 ? Math.round((zoom / fitZoom) * 100) : 100;
}

// ---- Wheel ----

/** Pixels per line for wheels that report lines. */
export const WHEEL_LINE_PX = 16;
/** Zoom exponent per wheel pixel: factor = exp(-deltaY * rate). */
export const WHEEL_ZOOM_RATE = 0.01;
/** Largest zoom exponent for one event (about 1.28x), so a mouse notch is a step. */
export const MAX_WHEEL_EXPONENT = 0.25;

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  /** 0 pixels, 1 lines, 2 pages. */
  deltaMode: number;
}

/** A wheel event's deltas in pixels, whatever its `deltaMode`. */
export function normalizeWheel(
  event: WheelLike,
  page: { width: number; height: number },
): { dx: number; dy: number } {
  const [sx, sy] =
    event.deltaMode === 1
      ? [WHEEL_LINE_PX, WHEEL_LINE_PX]
      : event.deltaMode === 2
        ? [page.width, page.height]
        : [1, 1];
  return { dx: event.deltaX * sx, dy: event.deltaY * sy };
}

/**
 * Zoom factor for a wheel or pinch event with vertical delta `dy` (pixels).
 * Exponential, so equal gestures zoom by equal ratios and in/out cancel;
 * capped per event. Scrolling up (negative dy) zooms in.
 */
export function wheelZoomFactor(dy: number): number {
  if (!Number.isFinite(dy)) return 1;
  return Math.exp(
    clamp(-dy * WHEEL_ZOOM_RATE, -MAX_WHEEL_EXPONENT, MAX_WHEEL_EXPONENT),
  );
}
