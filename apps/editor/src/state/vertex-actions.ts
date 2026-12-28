import type { PolygonShape } from "@cellwalker/format";
import { removeVertex, type VertexRefusal } from "../canvas/shape-edit.js";
import { updateCellShape } from "../model/index.js";
import { selectedVertexIndex, type EditorStore } from "./editor-store.js";

const REFUSED: Record<VertexRefusal, string> = {
  "too-few": "A polygon needs at least 3 points.",
  flat: "Without this point, the polygon would be flat.",
  crosses: "Without this point, the outline would cross itself.",
};

/**
 * Deletes the selected vertex as one edit and selects the one before it, so
 * pressing Delete again never deletes the cell. When it can't be deleted, it
 * stays selected and a toast says why. Returns whether a vertex was selected.
 */
export function deleteSelectedVertex(store: EditorStore): boolean {
  const state = store.getState();
  const { walkthrough, selectedView, selectedCell } = state;
  const vertex = selectedVertexIndex(state);
  if (!walkthrough || selectedCell === null || vertex === null) return false;
  const shape = walkthrough.views[selectedView]!.cells[selectedCell]!
    .shape as PolygonShape;
  const result = removeVertex(shape.points, vertex);
  if ("refused" in result) {
    state.showToast(REFUSED[result.refused]);
    return true;
  }
  const points = result.points as PolygonShape["points"];
  state.applyEdit(
    updateCellShape(walkthrough, selectedView, selectedCell, {
      ...shape,
      points,
    }),
    {
      selectCell: selectedCell,
      selectVertex: vertex === 0 ? points.length - 1 : vertex - 1,
    },
  );
  return true;
}
