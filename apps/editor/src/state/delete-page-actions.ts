import {
  deletePage,
  deletePageBlock,
  type DeletePageBlock,
} from "../model/index.js";
import {
  pageOrderOf,
  type EditorState,
  type EditorStore,
} from "./editor-store.js";

/** What deleting a page would do: how many cells go, or why it can't be done. */
export type DeletePageCheck =
  | { ok: true; removedCells: number }
  | { ok: false; reason: DeletePageBlock | "loading" };

/** Looks at deleting a page without doing it. */
export function checkDeletePage(
  state: Pick<EditorState, "book" | "walkthrough" | "pageOrder" | "status">,
  file: string,
): DeletePageCheck {
  const { book, walkthrough, status } = state;
  if (status === "loading") return { ok: false, reason: "loading" };
  if (!book || !walkthrough) return { ok: false, reason: "missing" };
  const order = pageOrderOf(state);
  const reason = deletePageBlock(walkthrough, order, file);
  if (reason) return { ok: false, reason };
  const { removedCells } = deletePage(walkthrough, order, file);
  return { ok: true, removedCells };
}

/**
 * Deletes a page from the comic, with every view that shows it, in one undo
 * step. The selection stays on the same view and cell; if that view goes, the
 * one that takes its place is selected. Returns false if nothing was deleted
 * (see `checkDeletePage`). Does not ask first: the caller must.
 */
export function deletePageFromBook(store: EditorStore, file: string): boolean {
  const state = store.getState();
  const { walkthrough, selectedView, selectedCell } = state;
  if (!walkthrough || !checkDeletePage(state, file).ok) return false;
  const result = deletePage(walkthrough, pageOrderOf(state), file);
  const views = result.walkthrough.views;
  const selected = walkthrough.views[selectedView];
  const kept = selected ? views.indexOf(selected) : -1;
  const before = walkthrough.views
    .slice(0, selectedView)
    .filter((view) => views.includes(view)).length;
  state.applyEdit(result, {
    select: kept >= 0 ? kept : before,
    selectCell: kept >= 0 ? selectedCell : null,
    pageOrder: result.pageOrder,
    deletedPage: file,
  });
  return true;
}
