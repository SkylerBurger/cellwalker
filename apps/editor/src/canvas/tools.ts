// Pure helpers for the canvas drawing tools. No React, no store.

import type { RectShape } from "@panelwalker/format";
import type { Point } from "@panelwalker/geometry";
import type { Tool } from "../state/editor-store.js";
import { rectFromDrag } from "./shape-edit.js";

/** The smallest box a drag may make, in screen pixels, per side. */
export const MIN_BOX_PX = 6;

/** The tool a key selects (case-insensitive), or null. */
export function toolForKey(key: string): Tool | null {
  switch (key.toLowerCase()) {
    case "v":
      return "select";
    case "b":
      return "box";
    case "p":
      return "polygon";
    default:
      return null;
  }
}

/** Screen pixels as view units at a zoom (view units to pixels is `* zoom`). */
export function viewUnits(px: number, zoom: number): number {
  return px / zoom;
}

/** The rect to preview while dragging from `start` to `current`, clamped to the view. */
export function draftRect(
  start: Point,
  current: Point,
  W: number,
): RectShape | null {
  return rectFromDrag(start, current, W, 0);
}

/** The rect a finished drag makes, or null if a side is under `MIN_BOX_PX`. */
export function finalRect(
  start: Point,
  end: Point,
  W: number,
  zoom: number,
): RectShape | null {
  return rectFromDrag(start, end, W, viewUnits(MIN_BOX_PX, zoom));
}

/**
 * Whether a box drag is far enough along for Shift to hold its corner: at
 * least `MIN_BOX_PX` in one direction. Any sooner, and the box would be stuck
 * flat. One direction is enough, so a side can be set before the other starts.
 */
export function canLockBox(
  start: Point,
  corner: Point,
  W: number,
  zoom: number,
): boolean {
  const rect = draftRect(start, corner, W);
  return !!rect && Math.max(rect.w, rect.h) >= viewUnits(MIN_BOX_PX, zoom);
}

export type PolygonBackspaceAction = "undo-point" | "swallow" | "none";

/**
 * What Backspace does on the canvas in the polygon tool: step back through
 * the draft, or at least swallow the key (no browser back-navigation, and the
 * global delete shortcut must not remove a cell). Nothing is undone during a
 * drag. Outside the polygon tool the global shortcuts own the key.
 */
export function polygonBackspaceAction(input: {
  key: string;
  tool: Tool;
  hasPolygonDraft: boolean;
  dragging: boolean;
}): PolygonBackspaceAction {
  if (input.key !== "Backspace" || input.tool !== "polygon") return "none";
  return input.hasPolygonDraft && !input.dragging ? "undo-point" : "swallow";
}
