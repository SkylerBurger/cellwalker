import {
  comparePagePaths,
  isPagePath,
  mimeTypeFor,
  pageExtension,
} from "./pages.js";

/**
 * The new name of every page whose name changes when a CBZ's pages are put in
 * `pageOrder` (the paths of all its pages, each once). Empty if they already
 * sort that way.
 *
 * The existing names are reused: the page now at position n takes the name that
 * sorts nth, but keeps its own extension. If those names would clash or sort
 * wrongly (`1.jpg` next to `1.png`, say), every page gets a plain number
 * instead. `reserved` holds names that must not be given to a page, such as
 * files a walkthrough lists that are not in the CBZ.
 */
export function planPageRenames(
  pageOrder: readonly string[],
  reserved: Iterable<string> = [],
): ReadonlyMap<string, string> {
  const slots = [...pageOrder].sort(comparePagePaths);
  if (slots.every((slot, i) => slot === pageOrder[i])) return new Map();

  const taken = new Set(reserved);
  let names = pageOrder.map((page, i) => {
    const slot = slots[i]!;
    if (slot === page) return page;
    const stem = slot.slice(0, slot.length - pageExtension(slot).length);
    return stem + pageExtension(page);
  });
  if (!areUsable(names, pageOrder, taken)) {
    const width = Math.max(3, String(pageOrder.length).length);
    // Ends: each try uses new names, and only so many are taken.
    for (let attempt = 0; ; attempt++) {
      const prefix = attempt === 0 ? "" : `page-${attempt}-`;
      names = pageOrder.map(
        (page, i) =>
          prefix +
          String(i + 1).padStart(width, "0") +
          pageExtension(page).toLowerCase(),
      );
      if (areUsable(names, pageOrder, taken)) break;
    }
  }

  const renames = new Map<string, string>();
  pageOrder.forEach((page, i) => {
    if (names[i] !== page) renames.set(page, names[i]!);
  });
  return renames;
}

/** True if the names are free, keep each page's type and sort in this order. */
function areUsable(
  names: readonly string[],
  pages: readonly string[],
  taken: ReadonlySet<string>,
): boolean {
  return names.every((name, i) => {
    if (taken.has(name) || !isPagePath(name)) return false;
    if (mimeTypeFor(name) !== mimeTypeFor(pages[i]!)) return false;
    if (i === 0) return true;
    const previous = names[i - 1]!;
    // Other readers may ignore the extension, so the rest must differ too.
    return (
      comparePagePaths(previous, name) < 0 &&
      withoutExtension(previous) !== withoutExtension(name)
    );
  });
}

const withoutExtension = (path: string) =>
  path.slice(0, path.length - pageExtension(path).length).toLowerCase();
