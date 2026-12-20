import {
  addPageAsView,
  knownPageSize,
  viewInsertionIndex,
} from "../model/index.js";
import type { EditorStore } from "./editor-store.js";

/**
 * Adds an unused page as its own view and selects that view. Returns the new
 * view's index, or null if nothing was added (no book, a book is loading, page
 * already used, not in the archive, or its size is unknown).
 */
export function addUnusedPageAsView(
  store: EditorStore,
  file: string,
): number | null {
  const { book, walkthrough, status, applyEdit } = store.getState();
  if (!book || !walkthrough || status === "loading") return null;
  const size = knownPageSize(walkthrough, book.sizes, file);
  if (!size) return null;
  const archiveOrder = book.pages.map((p) => p.path);
  if (
    !archiveOrder.includes(file) ||
    walkthrough.views.some((v) => v.pages.includes(file))
  ) {
    return null;
  }
  const at = viewInsertionIndex(walkthrough, file, archiveOrder);
  applyEdit(addPageAsView(walkthrough, { file, ...size }, archiveOrder), {
    select: at,
  });
  return at;
}
