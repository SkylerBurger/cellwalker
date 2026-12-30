import type { Camera, Point, Viewport } from "@panelwalker/geometry";

/** An axis-aligned box in view units. */
export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Highest reader zoom, as a multiple of the step's fit zoom. */
export const MAX_ZOOM_FACTOR = 5;
/**
 * Zoom factors this close to 1 snap to the fit camera. Kept tiny so it only
 * absorbs float error: wheel and pinch apply small factors repeatedly, and a
 * wider window would throw each small step back to fit.
 */
export const FIT_EPSILON = 1e-6;
/** Pixels per line for wheels that report lines. */
export const WHEEL_LINE_PX = 16;
/** Pixels per page for wheels that report pages. */
export const WHEEL_PAGE_PX = 400;
/** Zoom exponent per wheel pixel: factor = exp(-deltaY * rate). */
export const WHEEL_ZOOM_RATE = 0.01;
/** Largest zoom exponent for one wheel event (about 1.28x). */
export const MAX_WHEEL_EXPONENT = 0.25;

/** The view-space area visible at the fit camera; the zoomed view stays inside. */
export function fitArea(fit: Camera, viewport: Viewport): ViewRect {
  const w = viewport.width / fit.zoom;
  const h = viewport.height / fit.zoom;
  return { x: fit.center[0] - w / 2, y: fit.center[1] - h / 2, w, h };
}

/** How far `camera` is zoomed in relative to `fit` (1 is fit). */
export function zoomFactor(camera: Camera, fit: Camera): number {
  return camera.zoom / fit.zoom;
}

/** True when `camera` is within the snap tolerance of `fit`. */
export function isAtFit(camera: Camera, fit: Camera): boolean {
  return zoomFactor(camera, fit) <= 1 + FIT_EPSILON;
}

/** Limits zoom to [fit, fit * MAX_ZOOM_FACTOR], keeps the view inside the fit area, and snaps to fit. */
export function clampZoom(
  camera: Camera,
  fit: Camera,
  viewport: Viewport,
): Camera {
  if (!Number.isFinite(camera.zoom) || isAtFit(camera, fit)) {
    return { center: fit.center, zoom: fit.zoom };
  }
  const zoom = Math.min(camera.zoom, fit.zoom * MAX_ZOOM_FACTOR);
  const area = fitArea(fit, viewport);
  const halfW = viewport.width / zoom / 2;
  const halfH = viewport.height / zoom / 2;
  const [cx, cy] = camera.center;
  return {
    center: [
      clamp(cx, area.x + halfW, area.x + area.w - halfW),
      clamp(cy, area.y + halfH, area.y + area.h - halfH),
    ],
    zoom,
  };
}

/** Multiplies zoom by `factor`, keeping the view point under `screen` fixed, then clamps. */
export function zoomAtScreen(
  camera: Camera,
  fit: Camera,
  viewport: Viewport,
  factor: number,
  screen: Point,
): Camera {
  if (!Number.isFinite(factor) || factor <= 0) {
    return clampZoom(camera, fit, viewport);
  }
  // Clamp the zoom first so the anchor stays fixed at the real new zoom.
  const zoom = clamp(
    camera.zoom * factor,
    fit.zoom,
    fit.zoom * MAX_ZOOM_FACTOR,
  );
  const ox = screen[0] - viewport.width / 2;
  const oy = screen[1] - viewport.height / 2;
  // view = center + offset / zoom must hold before and after.
  const center: Point = [
    camera.center[0] + ox / camera.zoom - ox / zoom,
    camera.center[1] + oy / camera.zoom - oy / zoom,
  ];
  return clampZoom({ center, zoom }, fit, viewport);
}

/** Pans so content follows the finger by (`dx`, `dy`) screen px, then clamps. */
export function panByScreen(
  camera: Camera,
  fit: Camera,
  viewport: Viewport,
  dx: number,
  dy: number,
): Camera {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    return clampZoom(camera, fit, viewport);
  }
  return clampZoom(
    {
      center: [
        camera.center[0] - dx / camera.zoom,
        camera.center[1] - dy / camera.zoom,
      ],
      zoom: camera.zoom,
    },
    fit,
    viewport,
  );
}

/** Zoom factor for a wheel event; `deltaMode` 0 is pixels, 1 lines, 2 pages. Scrolling up zooms in. */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  if (!Number.isFinite(deltaY)) return 1;
  const px =
    deltaMode === 1
      ? deltaY * WHEEL_LINE_PX
      : deltaMode === 2
        ? deltaY * WHEEL_PAGE_PX
        : deltaY;
  return Math.exp(
    clamp(-px * WHEEL_ZOOM_RATE, -MAX_WHEEL_EXPONENT, MAX_WHEEL_EXPONENT),
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}
