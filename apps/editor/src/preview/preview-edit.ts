// Pure model for editing a cell's shape over the Reader in Preview. Handles
// and pointers are in screen space (CSS px from the canvas top-left); shapes
// are in view space (x in [0, W], y in [0, 1]), the same space the player's
// ViewTransform maps to. No React and no store access.

import type { Shape, Walkthrough } from "@cellwalker/format";
import type { ViewTransform } from "@cellwalker/player";
import type { Point } from "@cellwalker/geometry";
import { moveVertex } from "../canvas/shape-edit.js";
import { updateCellShape, type EditResult } from "../model/index.js";
import { DRAG_THRESHOLD_PX } from "../ui/drag-threshold.js";

/** A draggable point on the shape, placed in screen space. */
export type PreviewHandle = {
  kind: "vertex";
  /** Index in the polygon's `points`. */
  index: number;
  screen: Point;
};

/** One vertex handle per polygon vertex; none for other shapes yet. */
export function previewHandles(
  shape: Shape,
  transform: ViewTransform,
): PreviewHandle[] {
  if (shape.type !== "polygon") return [];
  return polygonPoints(shape).map((p, index) => ({
    kind: "vertex",
    index,
    screen: transform.viewToScreen(p),
  }));
}

/** The shape's outline in screen space; null for a full-view cell. */
export function previewOutline(
  shape: Shape,
  transform: ViewTransform,
): Point[] | null {
  if (shape.type === "polygon") {
    return polygonPoints(shape).map((p) => transform.viewToScreen(p));
  }
  if (shape.type === "rect") {
    const { x, y, w, h } = shape as {
      x: number;
      y: number;
      w: number;
      h: number;
    };
    return (
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ] as Point[]
    ).map((p) => transform.viewToScreen(p));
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
  /** Pointer position at pointer-down, screen px. */
  startScreen: Point;
  /** Handle position minus pointer-down position, screen px (no jump). */
  grabOffset: Point;
  /** Whether the pointer has moved past the drag threshold (stays true). */
  active: boolean;
  /** The shape to preview: `original` until `active`. */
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
    startScreen: screenPoint,
    grabOffset: [
      handle.screen[0] - screenPoint[0],
      handle.screen[1] - screenPoint[1],
    ],
    active: false,
    shape,
  };
}

/**
 * The drag after the pointer moved to `screenPoint`. Below the threshold the
 * shape is unchanged. After it, the vertex follows the pointer (keeping the
 * grab offset) through `moveVertex`, so it is clamped to the view
 * `[0, viewWidth] x [0, 1]` and stops short of self-intersection.
 */
export function updatePreviewDrag(
  drag: PreviewDrag,
  screenPoint: Point,
  transform: ViewTransform,
  viewWidth: number,
): PreviewDrag {
  const active =
    drag.active ||
    Math.hypot(
      screenPoint[0] - drag.startScreen[0],
      screenPoint[1] - drag.startScreen[1],
    ) >= DRAG_THRESHOLD_PX;
  if (!active || drag.original.type !== "polygon") return { ...drag, active };
  const target = transform.screenToView([
    screenPoint[0] + drag.grabOffset[0],
    screenPoint[1] + drag.grabOffset[1],
  ]);
  const points = moveVertex(
    polygonPoints(drag.original),
    drag.handle.index,
    target,
    viewWidth,
  );
  return { ...drag, active, shape: { ...drag.original, points } as Shape };
}

/**
 * The edit that applies the drag to cell `cellIndex` of view `viewIndex`, or
 * null if the drag never passed the threshold or left the shape unchanged.
 */
export function commitPreviewDrag(
  doc: Walkthrough,
  viewIndex: number,
  cellIndex: number,
  drag: PreviewDrag,
): EditResult | null {
  if (!drag.active || drag.original.type !== "polygon") return null;
  const before = polygonPoints(drag.original);
  const after = polygonPoints(drag.shape);
  if (before.every((p, i) => p[0] === after[i]![0] && p[1] === after[i]![1])) {
    return null;
  }
  return updateCellShape(doc, viewIndex, cellIndex, drag.shape);
}

function polygonPoints(shape: Shape): readonly Point[] {
  return (shape as { points: Point[] }).points;
}
