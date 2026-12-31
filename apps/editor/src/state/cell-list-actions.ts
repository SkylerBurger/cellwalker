import type { RectShape, Walkthrough } from "@panelwalker/format";
import { polygonFromRect } from "../canvas/shape-edit.js";
import {
  duplicateCell as copyCell,
  moveCell,
  removeCell,
  updateCellShape,
} from "../model/index.js";
import type { EditorStore } from "./editor-store.js";

export interface CellRow {
  /** Stable id (filled on open and by addCell); the list's key. */
  id: string;
  index: number;
  /** Reading-order number shown to the user (index + 1). */
  number: number;
  label: string;
  /** Whether the cell is a box, which can become a polygon. */
  isBox: boolean;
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
      isBox: cell.shape.type === "rect",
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

/** What a reorder drag grabbed: the view it started in and the cell's id. */
export interface CellDrag {
  viewIndex: number;
  /** The view's id, when it has one, to tell views apart if indices shift. */
  viewId: string | undefined;
  cellId: string;
}

/** Notes the selected view and the dragged cell; null if the cell is not there. */
export function beginCellDrag(
  store: EditorStore,
  cellId: string,
): CellDrag | null {
  const { walkthrough, selectedView } = store.getState();
  const view = walkthrough?.views[selectedView];
  if (!view?.cells.some((c) => c.id === cellId)) return null;
  return { viewIndex: selectedView, viewId: view.id, cellId };
}

/**
 * Finishes a drag by moving the dragged cell to index `to`. The source index
 * is looked up by id in the current walkthrough, since an undo or redo during
 * the drag may have moved it. Ignored (returns false) if the selected view is
 * no longer the one the drag began in, or the cell is gone.
 */
export function dropCell(
  store: EditorStore,
  drag: CellDrag,
  to: number,
): boolean {
  const { walkthrough, selectedView } = store.getState();
  const view = walkthrough?.views[selectedView];
  if (!view || selectedView !== drag.viewIndex || view.id !== drag.viewId) {
    return false;
  }
  const from = view.cells.findIndex((c) => c.id === drag.cellId);
  if (from < 0) return false;
  const target = Math.max(0, Math.min(to, view.cells.length - 1));
  reorderCell(store, from, target);
  return true;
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

/**
 * Duplicates a cell as one edit and selects the copy. The copy hides the
 * original, so the select tool is switched on to show its handles.
 */
export function duplicateCell(store: EditorStore, index: number): void {
  const { walkthrough, selectedView, applyEdit, setTool } = store.getState();
  if (!walkthrough) return;
  applyEdit(copyCell(walkthrough, selectedView, index), {
    selectCell: index + 1,
  });
  // The store drops edits while a book loads; leave the tool alone then.
  if (store.getState().walkthrough !== walkthrough) setTool("select");
}

/**
 * Turns a box into a polygon with the same corners, as one edit. The cell is
 * selected in the select tool, so its points can be dragged straight away.
 * Does nothing to other shapes.
 */
export function convertToPolygon(store: EditorStore, index: number): void {
  const { walkthrough, selectedView, applyEdit, setTool } = store.getState();
  const shape = walkthrough?.views[selectedView]?.cells[index]?.shape;
  if (!walkthrough || shape?.type !== "rect") return;
  applyEdit(
    updateCellShape(
      walkthrough,
      selectedView,
      index,
      polygonFromRect(shape as RectShape),
    ),
    { selectCell: index },
  );
  // The store drops edits while a book loads; leave the tool alone then.
  if (store.getState().walkthrough !== walkthrough) setTool("select");
}

/** Selects a cell (it stays selected if clicked again). */
export function selectRow(store: EditorStore, index: number): void {
  store.getState().selectCell(index);
}
