import type { Walkthrough } from "@panelwalker/format";
import type { StripItem } from "./strip.js";

/** True if both list the same pages in the same order. */
export function samePageOrder(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.length === b.length && a.every((file, i) => file === b[i]);
}

/**
 * True if `order` lists every one of `pages` exactly once and nothing else,
 * except that any of the `optional` pages may be in it or not.
 */
export function isPageOrderOf(
  order: readonly string[],
  pages: readonly string[],
  optional: { has(file: string): boolean } = new Set(),
): boolean {
  const listed = new Set(order);
  const known = new Set(pages);
  return (
    listed.size === order.length &&
    order.every((file) => known.has(file) || optional.has(file)) &&
    pages.every((file) => listed.has(file) || optional.has(file))
  );
}

/**
 * The page order after `doc` is imported. `order` is the current one, `archive`
 * the CBZ's own pages, `blankPages` the inserted ones, undone or not, and
 * `deletedPages` the deleted ones, undone or not. An unsaved blank page that
 * `doc` does not list goes, since the import clears the undo history that could
 * remove it. A blank page that was undone, or a page that was deleted, comes
 * back if `doc` uses it: next to its neighbor in the views, else at its place in
 * the archive, else next to its neighbor in the pages `doc` lists. Every other page stays where it is.
 */
export function importedPageOrder(
  order: readonly string[],
  doc: Walkthrough,
  archive: readonly string[],
  blankPages: { has(file: string): boolean },
  deletedPages: { has(file: string): boolean } = new Set(),
): readonly string[] {
  const shown = doc.views.flatMap((v) => v.pages);
  const used = new Set([...doc.pages.map((p) => p.file), ...shown]);
  const inArchive = new Set(archive);
  const next = order.filter(
    (file) => inArchive.has(file) || used.has(file) || deletedPages.has(file),
  );
  const canReturn = (file: string) =>
    blankPages.has(file) || deletedPages.has(file);
  // Pages that no view shows and a save left out are in neither of the first two.
  const listed = doc.pages.map((p) => p.file);
  for (const sequence of [shown, archive, listed]) {
    sequence.forEach((file, i) => {
      if (!used.has(file) || !canReturn(file) || next.includes(file)) {
        return;
      }
      const before = sequence.slice(0, i).findLast((f) => next.includes(f));
      const after = sequence.slice(i + 1).find((f) => next.includes(f));
      const at =
        before !== undefined
          ? next.indexOf(before) + 1
          : after !== undefined
            ? next.indexOf(after)
            : next.length;
      next.splice(at, 0, file);
    });
  }
  return next;
}

export interface StripMoveResult {
  /** The same object if no view moved. */
  walkthrough: Walkthrough;
  pageOrder: readonly string[];
}

/**
 * Moves the strip item at `from` to index `to`. A view moves whole, with its
 * cells. Its pages, or the unused page, move in `pageOrder` to right after the
 * pages of the item now before them. Unused pages shown right after it move
 * along if they would otherwise come before it (one can sit between the two
 * pages of a spread). No other page changes its relative order, and a page that
 * another view also shows stays where it is, so a few moves are not possible.
 */
export function moveStripItem(
  doc: Walkthrough,
  pageOrder: readonly string[],
  items: readonly StripItem[],
  from: number,
  to: number,
): StripMoveResult {
  const moved = items[from];
  if (!moved || !items[to]) throw new RangeError("no such strip item");
  if (from === to) return { walkthrough: doc, pageOrder };

  const after = items.toSpliced(from, 1).toSpliced(to, 0, moved);

  let walkthrough = doc;
  if (moved.kind === "view") {
    const views = after.flatMap((item) =>
      item.kind === "view" ? [doc.views[item.viewIndex]!] : [],
    );
    if (views.some((view, i) => view !== doc.views[i])) {
      walkthrough = { ...doc, views };
    }
  }

  const filesOf = (item: StripItem) =>
    item.kind === "view" ? item.pages.map((p) => p.file) : [item.page.file];
  const elsewhere = new Set(
    items.filter((item) => item !== moved).flatMap(filesOf),
  );
  const moving = new Set(filesOf(moved).filter((f) => !elsewhere.has(f)));
  const block = pageOrder.filter((file) => moving.has(file));
  const rest = pageOrder.filter((file) => !moving.has(file));
  // The nearest item before it that has a page in the archive.
  let insertAt = 0;
  for (let i = to - 1; i >= 0 && insertAt === 0; i--) {
    const files = new Set(filesOf(after[i]!));
    insertAt = rest.findLastIndex((file) => files.has(file)) + 1;
  }
  if (block.length > 0) {
    const early = new Set<string>();
    for (const item of after.slice(to + 1)) {
      if (item.kind === "view") break;
      if (rest.indexOf(item.page.file) < insertAt) early.add(item.page.file);
    }
    block.push(...rest.filter((file) => early.has(file)));
    return {
      walkthrough,
      pageOrder: [
        ...rest.slice(0, insertAt).filter((file) => !early.has(file)),
        ...block,
        ...rest.slice(insertAt),
      ],
    };
  }
  return { walkthrough, pageOrder };
}
