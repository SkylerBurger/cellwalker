import type { Cell, Shape, View, Walkthrough } from "@panelwalker/format";
import { withFreshBounds } from "../canvas/shape-edit.js";
import { collectCellIds, newCellId } from "./cell-ids.js";
import type { EditResult } from "./types.js";
import { asSameView } from "./view-identity.js";

// Pure, immutable cell edits. The other views stay the same objects, and the
// edited one keeps its `viewIdentity`.

function viewAt(doc: Walkthrough, viewIndex: number): View {
  const v = Number.isInteger(viewIndex) ? doc.views[viewIndex] : undefined;
  if (!v) throw new RangeError(`view ${viewIndex} does not exist`);
  return v;
}

function cellAt(view: View, viewIndex: number, cellIndex: number): Cell {
  const c = Number.isInteger(cellIndex) ? view.cells[cellIndex] : undefined;
  if (!c) {
    throw new RangeError(
      `cell ${cellIndex} does not exist in view ${viewIndex}`,
    );
  }
  return c;
}

function withCells(
  doc: Walkthrough,
  viewIndex: number,
  cells: Cell[],
  removedCells: number,
): EditResult {
  return {
    walkthrough: {
      ...doc,
      views: doc.views.map((v, i) =>
        i === viewIndex ? asSameView(v, { ...v, cells }) : v,
      ),
    },
    removedCells,
    droppedSettings: 0,
  };
}

/** Appends a cell with `shape` and a new unique id to the view. */
export function addCell(
  doc: Walkthrough,
  viewIndex: number,
  shape: Shape,
): EditResult {
  const view = viewAt(doc, viewIndex);
  return withCells(
    doc,
    viewIndex,
    [...view.cells, { shape, id: newCellId(collectCellIds(doc)) }],
    0,
  );
}

/**
 * Copies a cell, with every field except its id, to the place right after it.
 * The copy covers the original exactly.
 */
export function duplicateCell(
  doc: Walkthrough,
  viewIndex: number,
  cellIndex: number,
): EditResult {
  const view = viewAt(doc, viewIndex);
  const cell = cellAt(view, viewIndex, cellIndex);
  const copy: Cell = { ...cell, id: newCellId(collectCellIds(doc)) };
  return withCells(
    doc,
    viewIndex,
    view.cells.toSpliced(cellIndex + 1, 0, copy),
    0,
  );
}

/** Replaces a cell's shape, keeping its other fields; refreshes `bounds`. */
export function updateCellShape(
  doc: Walkthrough,
  viewIndex: number,
  cellIndex: number,
  shape: Shape,
): EditResult {
  const view = viewAt(doc, viewIndex);
  const cell = cellAt(view, viewIndex, cellIndex);
  if (shape === cell.shape) {
    return { walkthrough: doc, removedCells: 0, droppedSettings: 0 };
  }
  const cells = view.cells.map((c, i) =>
    i === cellIndex ? { ...c, shape: withFreshBounds(shape) } : c,
  );
  return withCells(doc, viewIndex, cells, 0);
}

/** Removes a cell. */
export function removeCell(
  doc: Walkthrough,
  viewIndex: number,
  cellIndex: number,
): EditResult {
  const view = viewAt(doc, viewIndex);
  cellAt(view, viewIndex, cellIndex);
  return withCells(
    doc,
    viewIndex,
    view.cells.filter((_, i) => i !== cellIndex),
    1,
  );
}

/**
 * Moves the cell at `from` so it ends up at index `to` (array-move
 * semantics), keeping the cell object as-is. One edit, however far it moves.
 */
export function moveCell(
  doc: Walkthrough,
  viewIndex: number,
  from: number,
  to: number,
): EditResult {
  const view = viewAt(doc, viewIndex);
  const cell = cellAt(view, viewIndex, from);
  cellAt(view, viewIndex, to);
  if (from === to) {
    return { walkthrough: doc, removedCells: 0, droppedSettings: 0 };
  }
  const cells = view.cells.filter((_, i) => i !== from);
  cells.splice(to, 0, cell);
  return withCells(doc, viewIndex, cells, 0);
}
