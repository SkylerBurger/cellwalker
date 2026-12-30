import {
  FORMAT_ID,
  FORMAT_VERSION,
  type Page,
  type Walkthrough,
} from "@panelwalker/format";
import type { EditResult } from "./types.js";

/** A new walkthrough with one empty single-page view per page, in order. */
export function createWalkthrough(pages: Page[]): Walkthrough {
  const seen = new Set<string>();
  for (const page of pages) {
    if (seen.has(page.file)) {
      throw new RangeError(`page "${page.file}" is listed twice`);
    }
    seen.add(page.file);
  }
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    pages: [...pages],
    views: pages.map((p) => ({ pages: [p.file], cells: [] })),
  };
}

function usedFiles(doc: Walkthrough): Set<string> {
  return new Set(doc.views.flatMap((v) => v.pages));
}

/** Archive pages that no view shows, in archive order. */
export function unusedPages(
  doc: Walkthrough,
  archiveOrder: readonly string[],
): string[] {
  const used = usedFiles(doc);
  return archiveOrder.filter((file) => !used.has(file));
}

/**
 * Where a view for an unused page goes: right after the last view holding the
 * nearest preceding archive page that is used, or 0 if there is none. Pass
 * `used` to avoid recomputing it for many pages.
 */
export function viewInsertionIndex(
  doc: Walkthrough,
  file: string,
  archiveOrder: readonly string[],
  used: ReadonlySet<string> = usedFiles(doc),
): number {
  const at = archiveOrder.indexOf(file);
  for (let k = at - 1; k >= 0; k--) {
    const earlier = archiveOrder[k]!;
    if (!used.has(earlier)) continue;
    return doc.views.findLastIndex((v) => v.pages.includes(earlier)) + 1;
  }
  return 0;
}

/**
 * Inserts a single-page view for a page that is in no view, right after the
 * last view holding the nearest preceding archive page that is used (or at the
 * start if there is none). Lists the page in `pages` if it is not yet; if it is
 * listed with another size, the listed size is updated (and its `sha256`, which
 * no longer matches, removed).
 */
export function addPageAsView(
  doc: Walkthrough,
  page: Page,
  archiveOrder: readonly string[],
): EditResult {
  const used = usedFiles(doc);
  if (used.has(page.file)) {
    throw new RangeError(`page "${page.file}" is already in a view`);
  }
  const at = archiveOrder.indexOf(page.file);
  if (at === -1) {
    throw new RangeError(`page "${page.file}" is not in the archive order`);
  }

  const insertAt = viewInsertionIndex(doc, page.file, archiveOrder, used);

  const listedAt = doc.pages.findIndex((p) => p.file === page.file);
  let pages: Page[];
  if (listedAt === -1) {
    pages = [...doc.pages, page];
  } else {
    const entry = doc.pages[listedAt]!;
    if (entry.width === page.width && entry.height === page.height) {
      pages = doc.pages;
    } else {
      // The listed size is stale: take the real one. A hash of the old file is
      // no longer trustworthy, so it goes.
      const updated: Page = {
        ...entry,
        width: page.width,
        height: page.height,
      };
      delete updated.sha256;
      pages = doc.pages.map((p, k) => (k === listedAt ? updated : p));
    }
  }
  return {
    walkthrough: {
      ...doc,
      pages,
      views: [
        ...doc.views.slice(0, insertAt),
        { pages: [page.file], cells: [] },
        ...doc.views.slice(insertAt),
      ],
    },
    removedCells: 0,
    droppedSettings: 0,
  };
}
