import type { PolygonShape } from "@panelwalker/format";
import { removeVertex, type VertexRefusal } from "../canvas/shape-edit.js";
import { updateCellShape } from "../model/index.js";
import { selectedVertexIndex, type EditorStore } from "./editor-store.js";

const REFUSED: Record<VertexRefusal, string> = {
  "too-few": "A polygon needs at least 3 points.",
  flat: "Without this point, the polygon would be flat.",
  crosses: "Without this point, the outline would cross itself.",
};

/**
 * The polygon without vertex `index`, and the vertex to select next (the one
 * before), or the message that says why it can't be removed.
 */
export function withoutVertex(
  shape: PolygonShape,
  index: number,
): { shape: PolygonShape; select: number } | { refused: string } {
  const result = removeVertex(shape.points, index);
  if ("refused" in result) return { refused: REFUSED[result.refused] };
  const points = result.points as PolygonShape["points"];
  return {
    shape: { ...shape, points },
    select: index === 0 ? points.length - 1 : index - 1,
  };
}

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
  const result = withoutVertex(shape, vertex);
  if ("refused" in result) {
    state.showToast(result.refused);
    return true;
  }
  state.applyEdit(
    updateCellShape(walkthrough, selectedView, selectedCell, result.shape),
    { selectCell: selectedCell, selectVertex: result.select },
  );
  return true;
}
