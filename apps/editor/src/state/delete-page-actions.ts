import type { Walkthrough } from "@panelwalker/format";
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
 * What to select once `after` has replaced the walkthrough, with some views
 * removed and the others the same objects. The selection stays on the same view
 * and cell; if that view goes, the one that takes its place is selected.
 */
export function selectionAfterRemoval(
  state: Pick<EditorState, "walkthrough" | "selectedView" | "selectedCell">,
  after: Walkthrough,
): { select: number; selectCell: number | null } {
  const views = state.walkthrough?.views ?? [];
  const selected = views[state.selectedView];
  const kept = selected ? after.views.indexOf(selected) : -1;
  if (kept >= 0) return { select: kept, selectCell: state.selectedCell };
  const before = views
    .slice(0, state.selectedView)
    .filter((view) => after.views.includes(view)).length;
  return { select: before, selectCell: null };
}

/**
 * Deletes a page from the comic, with every view that shows it, in one undo
 * step. For the selection, see `selectionAfterRemoval`. Returns false if nothing
 * was deleted (see `checkDeletePage`). Does not ask first: the caller must.
 */
export function deletePageFromBook(store: EditorStore, file: string): boolean {
  const state = store.getState();
  const { walkthrough } = state;
  if (!walkthrough || !checkDeletePage(state, file).ok) return false;
  const result = deletePage(walkthrough, pageOrderOf(state), file);
  state.applyEdit(result, {
    ...selectionAfterRemoval(state, result.walkthrough),
    pageOrder: result.pageOrder,
    deletedPage: file,
  });
  return true;
}
