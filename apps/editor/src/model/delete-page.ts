import type { Walkthrough } from "@cellwalker/format";
import type { EditResult } from "./types.js";

/**
 * Why a page can't be deleted: the CBZ has no such page, it is the comic's last
 * one, or a view shows it in a spread, which has to be split first.
 */
export type DeletePageBlock = "missing" | "last-page" | "spread";

/** What keeps `file` from being deleted, or null if it can be. */
export function deletePageBlock(
  doc: Walkthrough,
  pageOrder: readonly string[],
  file: string,
): DeletePageBlock | null {
  if (!pageOrder.includes(file)) return "missing";
  if (pageOrder.length === 1) return "last-page";
  return doc.views.some((v) => v.pages.length > 1 && v.pages.includes(file))
    ? "spread"
    : null;
}

/**
 * Deletes a page from the comic: from the page order, the walkthrough's pages,
 * and with every view that shows it, cells included. No other view changes.
 * Throws a `RangeError` if `deletePageBlock` gives a reason not to.
 */
export function deletePage(
  doc: Walkthrough,
  pageOrder: readonly string[],
  file: string,
): EditResult & { pageOrder: readonly string[] } {
  const block = deletePageBlock(doc, pageOrder, file);
  if (block) throw new RangeError(`page "${file}" can't be deleted: ${block}`);
  const gone = doc.views.filter((v) => v.pages.includes(file));
  return {
    walkthrough: {
      ...doc,
      pages: doc.pages.filter((p) => p.file !== file),
      views: doc.views.filter((v) => !v.pages.includes(file)),
    },
    removedCells: gone.reduce((n, v) => n + v.cells.length, 0),
    droppedSettings: 0,
    pageOrder: pageOrder.filter((f) => f !== file),
  };
}
