// Shape is an open union (it has a catch-all member for unknown future types),
// so `shape.type` does not narrow it; the casts to RectShape/PolygonShape after
// a type check mirror the canvas code.
//
// Pure model for editing a cell's shape over the Reader in Preview. Handles
// and pointers are in screen space (CSS px from the canvas top-left); shapes
// are in view space (x in [0, W], y in [0, 1]), the same space the player's
// ViewTransform maps to. No React and no store access.

import type {
  PolygonShape,
  RectShape,
  Shape,
  Walkthrough,
} from "@panelwalker/format";
import type { ViewTransform } from "@panelwalker/player";
import type { Point } from "@panelwalker/geometry";
import { nextVertexLock, type CornerLock } from "../canvas/axis-lock.js";
import {
  addSpot,
  dragShape,
  rectHandlePoints,
  withVertexAt,
  type Drag,
} from "../canvas/select-gesture.js";
import type { RectHandle } from "../canvas/shape-edit.js";
import { MIN_BOX_PX, viewUnits } from "../canvas/tools.js";
import { updateCellShape, type EditResult } from "../model/index.js";
import { DRAG_THRESHOLD_PX } from "../ui/drag-threshold.js";

/** A draggable point on the shape, placed in screen space. */
export type PreviewHandle =
  | {
      kind: "vertex";
      /** Index in the polygon's `points`. */
      index: number;
      screen: Point;
    }
  | { kind: "rect"; handle: RectHandle; screen: Point };

/** Vertex handles for a polygon, the 8 resize handles for a rect, else none. */
export function previewHandles(
  shape: Shape,
  transform: ViewTransform,
): PreviewHandle[] {
  if (shape.type === "polygon") {
    return (shape as PolygonShape).points.map((p, index) => ({
      kind: "vertex",
      index,
      screen: transform.viewToScreen(p),
    }));
  }
  if (shape.type === "rect") {
    return rectHandlePoints(shape as RectShape).map(({ handle, point }) => ({
      kind: "rect",
      handle,
      screen: transform.viewToScreen(point),
    }));
  }
  return [];
}

/** The shape's outline in screen space; null for a full-view cell. */
export function previewOutline(
  shape: Shape,
  transform: ViewTransform,
): Point[] | null {
  if (shape.type === "polygon") {
    return (shape as PolygonShape).points.map((p) => transform.viewToScreen(p));
  }
  if (shape.type === "rect") {
    const { x, y, w, h } = shape as RectShape;
    const corners: Point[] = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    return corners.map((p) => transform.viewToScreen(p));
  }
  return null;
}

/**
 * The handle nearest `screenPoint` within `radiusPx` screen pixels (so the hit
 * size does not change with zoom), or null. Equal distances go to the lowest
 * index in `handles`.
 */
export function hitPreviewHandle(
  handles: readonly PreviewHandle[],
  screenPoint: Point,
  radiusPx: number,
): PreviewHandle | null {
  let best: PreviewHandle | null = null;
  let bestDist = Infinity;
  for (const h of handles) {
    const d = Math.hypot(
      h.screen[0] - screenPoint[0],
      h.screen[1] - screenPoint[1],
    );
    if (d <= radiusPx && d < bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

/** A handle drag in progress. Treat as immutable; update returns a new one. */
export interface PreviewDrag {
  handle: PreviewHandle;
  /** The shape when the drag began. */
  original: Shape;
  /** What the drag changes: `original`, plus the vertex this press added. */
  base: Shape;
  /** Pointer position at pointer-down, screen px. */
  startScreen: Point;
  /** Handle position minus pointer-down position, screen px (no jump). */
  grabOffset: Point;
  /** The latest pointer position, screen px. */
  screen: Point;
  /** Set while Shift limits a vertex's movement. */
  lock: CornerLock | null;
  /** Whether the pointer has moved past the drag threshold (stays true). */
  active: boolean;
  /** The shape to preview: `base` until `active`. */
  shape: Shape;
}

export function startPreviewDrag(
  shape: Shape,
  handle: PreviewHandle,
  screenPoint: Point,
): PreviewDrag {
  return {
    handle,
    original: shape,
    base: shape,
    startScreen: screenPoint,
    grabOffset: [
      handle.screen[0] - screenPoint[0],
      handle.screen[1] - screenPoint[1],
    ],
    screen: screenPoint,
    lock: null,
    active: false,
    shape,
  };
}

/**
 * A press that adds a vertex to a polygon where the outline is nearest to
 * `screenPoint`, and then drags it. Null where the canvas would not add one
 * either: too far from the outline, too close to a vertex, or not a polygon.
 */
export function startPreviewAdd(
  shape: Shape,
  screenPoint: Point,
  transform: ViewTransform,
): PreviewDrag | null {
  const spot = addSpot(
    shape,
    transform.screenToView(screenPoint),
    transform.zoom,
  );
  if (!spot) return null;
  const handle: PreviewHandle = {
    kind: "vertex",
    index: spot.index,
    screen: transform.viewToScreen(spot.point),
  };
  const base = withVertexAt(shape, spot);
  return {
    ...startPreviewDrag(shape, handle, screenPoint),
    base,
    shape: base,
  };
}

/**
 * The drag after the pointer moved to `screenPoint`. Below the threshold the
 * shape is unchanged. After it, the handle follows the pointer (keeping the
 * grab offset) through the canvas's `dragShape`: a vertex is clamped to the
 * view `[0, viewWidth] x [0, 1]` and stops short of self-intersection; a rect
 * handle resizes with `resizeRect`, clamped to the view, never inverting, and
 * keeping each side at least `MIN_BOX_PX` screen px (`MIN_BOX_PX / zoom` view
 * units) from the fixed edge. While `shift` is held, a vertex moves in one
 * direction only, as on the canvas; call this with the same point when Shift
 * alone changes.
 */
export function updatePreviewDrag(
  drag: PreviewDrag,
  screenPoint: Point,
  transform: ViewTransform,
  viewWidth: number,
  shift = false,
): PreviewDrag {
  const active =
    drag.active ||
    Math.hypot(
      screenPoint[0] - drag.startScreen[0],
      screenPoint[1] - drag.startScreen[1],
    ) >= DRAG_THRESHOLD_PX;
  const target = transform.screenToView([
    screenPoint[0] + drag.grabOffset[0],
    screenPoint[1] + drag.grabOffset[1],
  ]);
  const h = drag.handle;
  const at =
    h.kind === "vertex"
      ? (drag.shape as PolygonShape).points[h.index]
      : undefined;
  const lock = at
    ? nextVertexLock(
        drag.lock,
        shift,
        at,
        drag.screen,
        screenPoint,
        DRAG_THRESHOLD_PX,
      )
    : null;
  const next = { ...drag, screen: screenPoint, lock, active };
  if (!active) return next;
  const kind: Drag =
    h.kind === "vertex"
      ? { kind: "vertex", index: h.index }
      : { kind: "resize", handle: h.handle };
  // `start` only matters for "move" drags, which Preview does not use.
  const shape = dragShape(
    kind,
    drag.base,
    target,
    target,
    viewWidth,
    viewUnits(MIN_BOX_PX, transform.zoom),
    lock,
  );
  return { ...next, shape };
}

/**
 * The edit that applies the drag to cell `cellIndex` of view `viewIndex`, or
 * null if it left the shape unchanged. A press that added a vertex counts even
 * if it never passed the threshold.
 */
export function commitPreviewDrag(
  doc: Walkthrough,
  viewIndex: number,
  cellIndex: number,
  drag: PreviewDrag,
): EditResult | null {
  // `dragShape` returns the base itself when nothing changed, and without an
  // added vertex that is the original.
  if (drag.shape === drag.original) return null;
  return updateCellShape(doc, viewIndex, cellIndex, drag.shape);
}
