// Pure helpers for the select tool's drag gestures. No React, no store.

import type { PolygonShape, RectShape, Shape } from "@panelwalker/format";
import { clamp, type Point } from "@panelwalker/geometry";
import { lockedCorner, type CornerLock } from "./axis-lock.js";
import {
  moveShape,
  insertVertex,
  moveVertex,
  nearestOnOutline,
  polygonFromRect,
  resizeRect,
  type OutlineSpot,
  type RectHandle,
} from "./shape-edit.js";
import { viewUnits } from "./tools.js";

/** What a drag grabbed: the whole shape, a rect handle or a polygon vertex. */
export type Drag =
  | { kind: "move" }
  | { kind: "resize"; handle: RectHandle }
  | { kind: "vertex"; index: number };

export const RECT_HANDLES: readonly RectHandle[] = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];

/** The 8 handles of a rect: corners and edge midpoints, in view units. */
export function rectHandlePoints(
  rect: RectShape,
): Array<{ handle: RectHandle; point: Point }> {
  const { x, y, w, h } = rect;
  const mx = x + w / 2;
  const my = y + h / 2;
  return [
    { handle: "nw", point: [x, y] },
    { handle: "n", point: [mx, y] },
    { handle: "ne", point: [x + w, y] },
    { handle: "e", point: [x + w, my] },
    { handle: "se", point: [x + w, y + h] },
    { handle: "s", point: [mx, y + h] },
    { handle: "sw", point: [x, y + h] },
    { handle: "w", point: [x, my] },
  ];
}

/**
 * Where a resize by `handle` puts what is dragged, for the magnifier: the
 * corner, or the point of the edge level with `pointer` and within the edge's
 * length. `rect` is the resized rect, so limits on the resize are followed.
 */
export function rectLanding(
  { x, y, w, h }: RectShape,
  handle: RectHandle,
  pointer: Point,
): Point {
  const on = (
    low: boolean,
    high: boolean,
    at: number,
    from: number,
    to: number,
  ) => (low ? from : high ? to : clamp(at, from, to));
  return [
    on(handle.includes("w"), handle.includes("e"), pointer[0], x, x + w),
    on(handle.includes("n"), handle.includes("s"), pointer[1], y, y + h),
  ];
}

/** The CSS cursor for a rect handle. */
export function handleCursor(handle: RectHandle): string {
  switch (handle) {
    case "nw":
    case "se":
      return "nwse-resize";
    case "ne":
    case "sw":
      return "nesw-resize";
    case "n":
    case "s":
      return "ns-resize";
    default:
      return "ew-resize";
  }
}

/** How close to the outline the pointer must be to add a vertex, screen px. */
export const ADD_REACH_PX = 10;
/** A new vertex stays this far from the others, whose handles win, screen px. */
export const ADD_CLEAR_PX = 12;

/** Where a press at `p` (view units) would add a vertex to the shape, or null. */
export function addSpot(
  shape: Shape | null | undefined,
  p: Point,
  zoom: number,
): OutlineSpot | null {
  if (shape?.type !== "polygon") return null;
  return nearestOnOutline(
    (shape as PolygonShape).points,
    p,
    viewUnits(ADD_REACH_PX, zoom),
    viewUnits(ADD_CLEAR_PX, zoom),
  );
}

/** The polygon with a vertex added at the spot. */
export function withVertexAt(shape: Shape, spot: OutlineSpot): PolygonShape {
  const poly = shape as PolygonShape;
  return {
    ...poly,
    points: insertVertex(
      poly.points,
      spot.index,
      spot.point,
    ) as PolygonShape["points"],
  };
}

/** What a press with Alt held does to the selected shape. */
export interface AltPress {
  /** The polygon it makes, before any drag. */
  base: PolygonShape;
  /** The vertex of `base` that is pressed. */
  index: number;
  /** Where that vertex is, view units. */
  point: Point;
  /** The box corner that converts the box, or null when a vertex is added. */
  corner: RectHandle | null;
}

/** The corners in the order `polygonFromRect` puts them. */
const CORNERS: readonly RectHandle[] = ["nw", "ne", "se", "sw"];

/**
 * What a press at `p` (view units) with Alt held does: adds a vertex to a
 * polygon's outline, or turns a box into a polygon at one of its corners. Null
 * if it does neither. On a small box, the nearest handle decides, so the edge
 * handles still resize.
 */
export function altPress(
  shape: Shape | null | undefined,
  p: Point,
  zoom: number,
): AltPress | null {
  if (shape?.type !== "rect") {
    const spot = addSpot(shape, p, zoom);
    return (
      spot && {
        base: withVertexAt(shape!, spot),
        index: spot.index,
        point: spot.point,
        corner: null,
      }
    );
  }
  const rect = shape as RectShape;
  let nearest: RectHandle | null = null;
  let distance = viewUnits(ADD_REACH_PX, zoom);
  for (const { handle, point } of rectHandlePoints(rect)) {
    const d = Math.hypot(point[0] - p[0], point[1] - p[1]);
    if (d < distance) {
      nearest = handle;
      distance = d;
    }
  }
  const index = nearest ? CORNERS.indexOf(nearest) : -1;
  if (index < 0) return null;
  const base = polygonFromRect(rect);
  return { base, index, point: base.points[index]!, corner: nearest };
}

const sameRect = (a: RectShape, b: RectShape) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * The shape a drag makes, from the ORIGINAL shape and the pointer's start and
 * current positions (view units). Anything that does not apply (a resize of a
 * non-rect, a vertex of a non-polygon, a move of `full`) and any drag that
 * ends up changing nothing returns `original` itself. `lock` limits a vertex to
 * one direction; other drags ignore it.
 */
export function dragShape(
  drag: Drag,
  original: Shape,
  start: Point,
  current: Point,
  W: number,
  minSize: number,
  lock: CornerLock | null = null,
): Shape {
  switch (drag.kind) {
    case "move":
      return moveShape(
        original,
        current[0] - start[0],
        current[1] - start[1],
        W,
      );
    case "resize": {
      if (original.type !== "rect") return original;
      const rect = original as RectShape;
      const next = resizeRect(rect, drag.handle, current, W, minSize);
      return sameRect(rect, next) ? original : next;
    }
    case "vertex": {
      if (original.type !== "polygon") return original;
      const poly = original as PolygonShape;
      const from = poly.points[drag.index];
      if (!from) return original;
      const points = moveVertex(
        poly.points,
        drag.index,
        lockedCorner(lock, current),
        W,
        lock?.at,
      );
      const to = points[drag.index]!;
      if (to[0] === from[0] && to[1] === from[1]) return original;
      return { ...poly, points: points as PolygonShape["points"] };
    }
  }
}
