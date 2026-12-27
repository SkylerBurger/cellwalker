import { blankPageImage, type Cbz } from "@cellwalker/cbz";
import type { BlankPage } from "../model/index.js";
import type { PreviewSource } from "../preview/preview-book.js";

/** Reads the image of any page the book shows. */
export type PageReader = Pick<Cbz, "readPage">;

/**
 * Reads pages from the CBZ, and draws the inserted blank pages it does not have
 * yet. `blankPages` is asked on every read, so one reader (and what is cached
 * from it) stays good while pages are inserted.
 */
export function pageReader(
  cbz: Pick<Cbz, "readPage" | "pages">,
  blankPages: () => ReadonlyMap<string, BlankPage>,
): PageReader {
  const inArchive = new Set(cbz.pages.map((p) => p.path));
  return {
    readPage(page) {
      const path = typeof page === "string" ? page : page.path;
      const blank = inArchive.has(path) ? undefined : blankPages().get(path);
      return blank ? blankPageImage(blank, blank.color) : cbz.readPage(path);
    },
  };
}

/** What Preview reads: the pages as they are now, in their current order. */
export function previewSource(
  cbz: Pick<Cbz, "readPage" | "readPageSize" | "pages">,
  pageOrder: readonly string[],
  blankPages: ReadonlyMap<string, BlankPage>,
): PreviewSource {
  const inArchive = new Set(cbz.pages.map((p) => p.path));
  const reader = pageReader(cbz, () => blankPages);
  return {
    pages: pageOrder.map((path) => ({ path })),
    readPage: (path) => reader.readPage(path),
    readPageSize: (path) => {
      const blank = inArchive.has(path) ? undefined : blankPages.get(path);
      return blank
        ? Promise.resolve({ width: blank.width, height: blank.height })
        : cbz.readPageSize(path);
    },
  };
}
