// Pure helpers for the canvas drawing tools. No React, no store.

import type { RectShape } from "@cellwalker/format";
import type { Point } from "@cellwalker/geometry";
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

export type DeleteKeyAction = "undo-point" | "delete-cell" | "none";

/**
 * What Delete or Backspace does on the canvas. Backspace in the polygon tool
 * only steps back through the draft, never deleting a cell. Nothing is
 * deleted during a drag (indices would shift under it) or on key repeat.
 */
export function deleteKeyAction(input: {
  key: string;
  repeat: boolean;
  tool: Tool;
  hasPolygonDraft: boolean;
  dragging: boolean;
  selectedCell: number | null;
}): DeleteKeyAction {
  const { key, repeat, tool, hasPolygonDraft, dragging, selectedCell } = input;
  if (key !== "Delete" && key !== "Backspace") return "none";
  if (dragging) return "none";
  if (key === "Backspace" && tool === "polygon") {
    return hasPolygonDraft ? "undo-point" : "none";
  }
  if (repeat || selectedCell === null) return "none";
  return "delete-cell";
}
