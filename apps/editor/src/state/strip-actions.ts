import {
  addPageAsView,
  buildStrip,
  knownPageSize,
  moveStripItem,
  viewInsertionIndex,
} from "../model/index.js";
import type { LoadedBook } from "../book/load-book.js";
import { pageOrderOf, pageSizesOf, type EditorStore } from "./editor-store.js";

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
  const size = knownPageSize(walkthrough, pageSizesOf(store.getState()), file);
  if (!size) return null;
  const archiveOrder = pageOrderOf(store.getState());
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

/** The strip's items as they are now; empty without a book. */
function currentStrip(store: EditorStore) {
  const { book, walkthrough, pageOrder, blankPages } = store.getState();
  if (!book || !walkthrough) return [];
  return buildStrip({
    walkthrough,
    archiveOrder: pageOrderOf({ book, pageOrder }),
    sizes: pageSizesOf({ book, blankPages }),
  });
}

/** What a reorder drag in the strip grabbed. */
export interface StripDrag {
  book: LoadedBook;
  /** The strip item's key. */
  key: string;
}

/** Notes the dragged item; null if there is no such item. */
export function beginStripDrag(
  store: EditorStore,
  key: string,
): StripDrag | null {
  const { book } = store.getState();
  if (!book || !currentStrip(store).some((item) => item.key === key)) {
    return null;
  }
  return { book, key };
}

/**
 * Finishes a drag by moving the item to index `to` of the strip, as one edit.
 * The selection stays on the same view and cell. Returns whether the strip now
 * shows the item there: false if another book is open or loading, if the item
 * is gone, or if no page order can put it there (between two views of one page).
 */
export function dropStripItem(
  store: EditorStore,
  drag: StripDrag,
  to: number,
): boolean {
  const state = store.getState();
  const { book, walkthrough, status, selectedView, selectedCell } = state;
  if (!walkthrough || book !== drag.book || status === "loading") return false;
  const items = currentStrip(store);
  const from = items.findIndex((item) => item.key === drag.key);
  if (from < 0) return false;
  const target = Math.max(0, Math.min(to, items.length - 1));
  const moved = moveStripItem(
    walkthrough,
    pageOrderOf(state),
    items,
    from,
    target,
  );
  const selected = walkthrough.views[selectedView];
  state.applyEdit(
    { walkthrough: moved.walkthrough, removedCells: 0, droppedSettings: 0 },
    {
      pageOrder: moved.pageOrder,
      select: selected ? moved.walkthrough.views.indexOf(selected) : 0,
      selectCell: selectedCell,
    },
  );
  const expected = items.toSpliced(from, 1).toSpliced(target, 0, items[from]!);
  const shown = currentStrip(store);
  return expected.every((item, i) => item.key === shown[i]?.key);
}
