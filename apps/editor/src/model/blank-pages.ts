import type { BlankPageColor, PageSize } from "@panelwalker/cbz";
import type { Walkthrough } from "@panelwalker/format";
import { isWidePage } from "./layout.js";
import type { EditResult } from "./types.js";

/** What it takes to draw a blank page again. */
export interface BlankPage extends PageSize {
  color: BlankPageColor;
}

/** Where a page goes, seen from a view. */
export type InsertSide = "before" | "after";

/** The sizes a new blank page can have. */
export interface BlankPageSizes {
  single: PageSize;
  wide: PageSize;
}

/**
 * The position in `pageOrder` for a page inserted next to view `viewIndex`:
 * before the view's first page or after its last one. If the archive has none of
 * the view's pages, it is after the pages of the nearest earlier view it does have.
 */
export function pageInsertionIndex(
  doc: Walkthrough,
  pageOrder: readonly string[],
  viewIndex: number,
  side: InsertSide,
): number {
  for (let v = viewIndex; v >= 0; v--) {
    const at = doc.views[v]!.pages.map((file) => pageOrder.indexOf(file));
    const found = at.filter((i) => i >= 0);
    if (found.length === 0) continue;
    return v === viewIndex && side === "before"
      ? Math.min(...found)
      : Math.max(...found) + 1;
  }
  return 0;
}

/**
 * The sizes to offer for a page inserted at `index` of `pageOrder`: those of the
 * nearest single and the nearest wide page. Of two pages just as near, the one
 * on the side of the view it is inserted next to wins. If the book has no wide
 * page, wide is two singles side by side; if it has only wide ones, single is
 * half of one. Null if no page has a known size.
 */
export function blankPageSizes(
  pageOrder: readonly string[],
  sizeOf: (file: string) => PageSize | null,
  index: number,
  side: InsertSide,
): BlankPageSizes | null {
  let single: PageSize | undefined;
  let wide: PageSize | undefined;
  for (let d = 0; d < pageOrder.length && !(single && wide); d++) {
    const near = [pageOrder[index - 1 - d], pageOrder[index + d]];
    if (side === "before") near.reverse();
    for (const file of near) {
      const size = file === undefined ? null : sizeOf(file);
      if (!size) continue;
      if (isWidePage(size)) wide ??= size;
      else single ??= size;
    }
  }
  if (single) {
    wide ??= { width: single.width * 2, height: single.height };
  } else if (wide) {
    const half = Math.max(1, Math.round(wide.width / 2));
    // Never wide itself, even next to a panorama.
    single = { width: Math.min(half, wide.height), height: wide.height };
  }
  return single && wide ? { single, wide } : null;
}

/**
 * Inserts a page that is new to the book as its own view, before or after view
 * `viewIndex`, and into the page order at `pageIndex`. No other view changes.
 */
export function insertPageAsView(
  doc: Walkthrough,
  pageOrder: readonly string[],
  page: PageSize & { file: string },
  at: { viewIndex: number; side: InsertSide; pageIndex: number },
): EditResult & { pageOrder: readonly string[]; viewIndex: number } {
  if (!doc.views[at.viewIndex]) throw new RangeError("no such view");
  const { file, width, height } = page;
  if (pageOrder.includes(file) || doc.pages.some((p) => p.file === file)) {
    throw new RangeError(`page "${file}" is already in the book`);
  }
  const viewIndex = at.viewIndex + (at.side === "after" ? 1 : 0);
  return {
    walkthrough: {
      ...doc,
      pages: [...doc.pages, { file, width, height }],
      views: doc.views.toSpliced(viewIndex, 0, { pages: [file], cells: [] }),
    },
    removedCells: 0,
    droppedSettings: 0,
    pageOrder: pageOrder.toSpliced(at.pageIndex, 0, file),
    viewIndex,
  };
}
