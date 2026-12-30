import { insertedPageName, type BlankPageColor } from "@panelwalker/cbz";
import {
  blankPageSizes,
  insertPageAsView,
  knownPageSize,
  pageInsertionIndex,
  type BlankPageSizes,
  type InsertSide,
} from "../model/index.js";
import {
  pageOrderOf,
  pageSizesOf,
  type EditorState,
  type EditorStore,
} from "./editor-store.js";

/** What the author chooses for a blank page. */
export interface BlankPageChoice {
  color: BlankPageColor;
  /** Which side of the selected view it goes. */
  side: InsertSide;
  size: keyof BlankPageSizes;
}

/** Where a page next to the selected view goes, and the sizes it can have. */
function placeFor(
  state: Pick<
    EditorState,
    | "book"
    | "walkthrough"
    | "pageOrder"
    | "blankPages"
    | "deletedPages"
    | "selectedView"
  >,
  side: InsertSide,
) {
  const { book, walkthrough, selectedView } = state;
  if (!book || !walkthrough?.views[selectedView]) return null;
  const order = pageOrderOf(state);
  const known = pageSizesOf(state);
  const pageIndex = pageInsertionIndex(walkthrough, order, selectedView, side);
  const sizes = blankPageSizes(
    order,
    (file) => knownPageSize(walkthrough, known, file),
    pageIndex,
    side,
  );
  return sizes && { pageIndex, sizes };
}

/**
 * The sizes to offer for a blank page on that side of the selected view. Null
 * if none can be inserted: no book, no view, or no page of a known size.
 */
export function blankPageSizeOptions(
  state: Parameters<typeof placeFor>[0],
  side: InsertSide,
): BlankPageSizes | null {
  return placeFor(state, side)?.sizes ?? null;
}

/**
 * Inserts a blank page next to the selected view as its own view, in one undo
 * step, and selects it. Its image is made when it is shown or saved. Returns the
 * new view's index, or null if nothing was inserted (see `blankPageSizeOptions`,
 * or a book is loading).
 */
export function insertBlankPage(
  store: EditorStore,
  choice: BlankPageChoice,
): number | null {
  const state = store.getState();
  const { book, walkthrough, blankPages, pendingDraft, selectedView } = state;
  const place = placeFor(state, choice.side);
  if (!book || !walkthrough || !place || state.status === "loading") {
    return null;
  }
  const { width, height } = place.sizes[choice.size];
  const order = pageOrderOf(state);
  // Undone blank pages and deleted pages can come back, and an undecided draft gets
  // renamed along with this book, so none of their names is free.
  const file = insertedPageName(order, place.pageIndex, [
    ...book.pages.map((p) => p.path),
    ...walkthrough.pages.map((p) => p.file),
    ...blankPages.keys(),
    ...state.deletedPages.keys(),
    ...(pendingDraft?.walkthrough.pages.map((p) => p.file) ?? []),
    ...(pendingDraft?.blankPages?.keys() ?? []),
    ...(pendingDraft?.deletedPages?.keys() ?? []),
  ]);
  const result = insertPageAsView(
    walkthrough,
    order,
    { file, width, height },
    { viewIndex: selectedView, side: choice.side, pageIndex: place.pageIndex },
  );
  state.applyEdit(result, {
    select: result.viewIndex,
    pageOrder: result.pageOrder,
    blankPage: { file, width, height, color: choice.color },
  });
  return result.viewIndex;
}
