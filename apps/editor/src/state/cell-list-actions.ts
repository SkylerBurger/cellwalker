import type { Walkthrough } from "@cellwalker/format";
import { moveCell, removeCell } from "../model/index.js";
import type { EditorStore } from "./editor-store.js";

export interface CellRow {
  /** Stable id (filled on open and by addCell); the list's key. */
  id: string;
  index: number;
  /** Reading-order number shown to the user (index + 1). */
  number: number;
  label: string;
}

function shapeLabel(type: string): string {
  switch (type) {
    case "rect":
      return "Box";
    case "polygon":
      return "Polygon";
    case "full":
      return "Full view";
    default:
      return type;
  }
}

/** The rows of a view's cell list, in reading order. */
export function cellRows(
  walkthrough: Walkthrough | null,
  viewIndex: number,
): CellRow[] {
  const cells = walkthrough?.views[viewIndex]?.cells ?? [];
  return cells.map((cell, index) => {
    // The store guarantees ids (open and applyEdit fill them); fail loudly
    // rather than key rows by position, which would break reorder.
    if (cell.id === undefined) {
      throw new Error(`Cell ${index} of view ${viewIndex} has no id`);
    }
    return {
      id: cell.id,
      index,
      number: index + 1,
      label: shapeLabel(cell.shape.type),
    };
  });
}

/** Where a cell at `index` ends up when the cell at `from` moves to `to`. */
function indexAfterMove(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (from < to && index > from && index <= to) return index - 1;
  if (from > to && index >= to && index < from) return index + 1;
  return index;
}

/**
 * Moves a cell as one edit. The selection follows the same cell it was on.
 * Does nothing without a book, or when `from` equals `to`.
 */
export function reorderCell(
  store: EditorStore,
  from: number,
  to: number,
): void {
  const { walkthrough, selectedView, selectedCell, applyEdit } =
    store.getState();
  if (!walkthrough || from === to) return;
  applyEdit(moveCell(walkthrough, selectedView, from, to), {
    selectCell:
      selectedCell === null ? null : indexAfterMove(selectedCell, from, to),
  });
}

/** Deletes a cell as one edit, keeping the selection on the same cell. */
export function deleteCell(store: EditorStore, index: number): void {
  const { walkthrough, selectedView, selectedCell, applyEdit } =
    store.getState();
  if (!walkthrough) return;
  const next =
    selectedCell === null || selectedCell === index
      ? null
      : selectedCell > index
        ? selectedCell - 1
        : selectedCell;
  applyEdit(removeCell(walkthrough, selectedView, index), {
    selectCell: next,
  });
}

/** Selects a cell (it stays selected if clicked again). */
export function selectRow(store: EditorStore, index: number): void {
  store.getState().selectCell(index);
}
