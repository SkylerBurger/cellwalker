import { blankPageImage, type Cbz } from "@panelwalker/cbz";
import type { ExtraPages } from "../model/index.js";
import type { PreviewSource } from "../preview/preview-book.js";

/** Reads the image of any page the book shows. */
export type PageReader = Pick<Cbz, "readPage">;

/**
 * The image of a page that the CBZ does not have: an inserted blank page, which
 * is drawn, or a deleted one that came back. Undefined if it is neither.
 */
export function extraPageImage(
  path: string,
  { blankPages, deletedPages }: ExtraPages,
): Promise<Blob> | undefined {
  const blank = blankPages.get(path);
  if (blank) return blankPageImage(blank, blank.color);
  const image = deletedPages.get(path)?.image;
  return image && Promise.resolve(image);
}

/**
 * Reads pages from the CBZ, and those it does not have from `extraPages`. That
 * is asked on every read, so one reader (and what is cached from it) stays good
 * while pages are inserted and deleted.
 */
export function pageReader(
  cbz: Pick<Cbz, "readPage" | "pages">,
  extraPages: () => ExtraPages,
): PageReader {
  const inArchive = new Set(cbz.pages.map((p) => p.path));
  return {
    readPage(page) {
      const path = typeof page === "string" ? page : page.path;
      const extra = inArchive.has(path)
        ? undefined
        : extraPageImage(path, extraPages());
      return extra ?? cbz.readPage(path);
    },
  };
}

/** What Preview reads: the pages as they are now, in their current order. */
export function previewSource(
  cbz: Pick<Cbz, "readPage" | "readPageSize" | "pages">,
  pageOrder: readonly string[],
  extraPages: ExtraPages,
): PreviewSource {
  const inArchive = new Set(cbz.pages.map((p) => p.path));
  const reader = pageReader(cbz, () => extraPages);
  return {
    pages: pageOrder.map((path) => ({ path })),
    readPage: (path) => reader.readPage(path),
    readPageSize: (path) => {
      const size = inArchive.has(path)
        ? undefined
        : (extraPages.blankPages.get(path) ??
          extraPages.deletedPages.get(path)?.size);
      return size
        ? Promise.resolve({ width: size.width, height: size.height })
        : cbz.readPageSize(path);
    },
  };
}
