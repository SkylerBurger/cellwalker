import type { PageSize } from "@panelwalker/cbz";
import type { Walkthrough } from "@panelwalker/format";
import type { BlankPage } from "./blank-pages.js";
import type { EditResult } from "./types.js";

/** What is kept of a deleted page, so that undo can bring it back. */
export interface DeletedPage {
  /** Its image, once the open CBZ does not have it any more. */
  image?: Blob;
  /** Its size, if known. Goes with `image`. */
  size?: PageSize;
  /** Its entry in `ComicInfo.xml` (a bookmark, say), if any. Goes with `image`. */
  comicInfoEntry?: string;
}

/** The pages, by path, that the book can show without the CBZ having them. */
export interface ExtraPages {
  blankPages: ReadonlyMap<string, BlankPage>;
  deletedPages: ReadonlyMap<string, DeletedPage>;
}

/** Both, with an image kept if either has one. */
export function mergeDeletedPages(
  a: ReadonlyMap<string, DeletedPage>,
  b: ReadonlyMap<string, DeletedPage>,
): ReadonlyMap<string, DeletedPage> {
  const merged = new Map(a);
  for (const [file, page] of b) {
    if (page.image || !merged.has(file)) merged.set(file, page);
  }
  return merged;
}

/**
 * What a draft has to keep of the deleted pages. A draft has no undo history, so
 * an image matters only if the order has the page and the archive does not. A
 * page that neither has can't come back.
 */
export function draftDeletedPages(
  deletedPages: ReadonlyMap<string, DeletedPage>,
  archive: readonly string[],
  pageOrder: readonly string[],
): ReadonlyMap<string, DeletedPage> {
  const kept = new Map<string, DeletedPage>();
  for (const [file, page] of deletedPages) {
    if (archive.includes(file)) kept.set(file, {});
    else if (pageOrder.includes(file)) kept.set(file, page);
  }
  return kept;
}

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
