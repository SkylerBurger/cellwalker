// Decisions about when and how the canvas fits the view to its area.

import {
  fitBounds,
  type Camera,
  type Point,
  type Viewport,
} from "@panelwalker/geometry";
import { constrainCamera, zoomLimits, type Rect } from "./camera.js";

/** Screen pixels left around the view when fitted. */
export const FIT_PADDING = 24;

/** Extra space at each side, which keeps a wide view clear of the panel tabs. */
export const FIT_SIDE_PX = 12;

/** What is covered at the top, but never more than half of the viewport. */
const topInset = (viewport: Viewport, top: number) =>
  Math.max(0, Math.min(top, viewport.height / 2));

/**
 * The screen point in the middle of what `top` leaves free, which the zoom
 * buttons and keys zoom around, so that a fitted page stays centred.
 */
export function freeCenter(viewport: Viewport, top: number): Point {
  const inset = topInset(viewport, top);
  return [viewport.width / 2, (viewport.height + inset) / 2];
}

/**
 * The camera that fits `content` in the viewport with padding, or null if
 * there is nothing to fit or no room (zero-size container). `top` is the height
 * of what covers the top of the viewport: the content is fitted below it.
 * `side` is extra space to leave free at the left and at the right.
 */
export function fitCamera(
  content: Rect,
  viewport: Viewport,
  {
    padding = FIT_PADDING,
    top = 0,
    side = 0,
  }: { padding?: number; top?: number; side?: number } = {},
): Camera | null {
  const { width, height } = viewport;
  const sizes = [width, height, content.x, content.y, content.w, content.h];
  if (!sizes.every(Number.isFinite)) return null;
  if (width <= 0 || height <= 0) return null;
  if (content.w < 0 || content.h < 0 || (content.w === 0 && content.h === 0)) {
    return null;
  }
  // Never let the inset or the padding eat the viewport.
  const inset = topInset(viewport, top);
  const free = height - inset;
  const across = width - 2 * Math.max(0, Math.min(side, width / 8));
  const pad = Math.max(0, Math.min(padding, Math.min(across, free) / 4));
  const { center, zoom } = fitBounds(
    content,
    { width: across, height: free },
    pad,
  );
  return { center: [center[0], center[1] - inset / (2 * zoom)], zoom };
}

/** What a fit was made for. A new key means the camera should fit again. */
export interface FitKey {
  /** The open book (compared by identity). */
  book: unknown;
  viewIndex: number;
  /** The view (compared by identity): the same when it only moved. */
  view: unknown;
  /** Changes when the view's pages, their sizes or the direction change. */
  layoutKey: string;
}

/** Refit on a new book, another view, or a changed layout; not on cell edits. */
export function shouldRefit(prev: FitKey | null, next: FitKey): boolean {
  return (
    prev === null ||
    prev.book !== next.book ||
    (prev.viewIndex !== next.viewIndex && prev.view !== next.view) ||
    prev.layoutKey !== next.layoutKey
  );
}

/**
 * The camera after the container is resized: refitted if the user has not
 * moved the camera since the last fit, else the same centre and zoom (kept
 * within the new limits).
 */
export function resizedCamera(
  camera: Camera,
  fitted: boolean,
  fit: Camera,
  viewport: Viewport,
  content: Rect,
): Camera {
  return fitted
    ? fit
    : constrainCamera(camera, viewport, content, zoomLimits(fit.zoom));
}

/** Where the canvas is in the window, in CSS px. */
export interface CanvasBox {
  top: number;
  width: number;
  height: number;
  /** The height of the button bar's strip above it, or 0 without one. */
  strip: number;
}

/**
 * Whether the canvas changed only because the bar's strip did. A banner moves
 * its top edge too, but then a fitted page should fit again.
 */
export function onlyStripChanged(before: CanvasBox, after: CanvasBox): boolean {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const grown = after.strip - before.strip;
  return (
    !same(grown, 0) &&
    same(after.width, before.width) &&
    same(after.top - before.top, grown) &&
    same(before.height - after.height, grown)
  );
}

/**
 * The camera that keeps the page where it is in the window when the canvas's
 * top edge moves, as it does when the button bar's strip grows.
 */
export function heldCamera(
  camera: Camera,
  before: CanvasBox,
  after: CanvasBox,
): Camera {
  const middle = (box: CanvasBox) => box.top + box.height / 2;
  const [x, y] = camera.center;
  return {
    ...camera,
    center: [x, y + (middle(after) - middle(before)) / camera.zoom],
  };
}
