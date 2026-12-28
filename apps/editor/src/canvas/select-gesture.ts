// Pure helpers for the select tool's drag gestures. No React, no store.

import type { PolygonShape, RectShape, Shape } from "@cellwalker/format";
import type { Point } from "@cellwalker/geometry";
import { lockedCorner, type CornerLock } from "./axis-lock.js";
import {
  moveShape,
  moveVertex,
  resizeRect,
  type RectHandle,
} from "./shape-edit.js";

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
