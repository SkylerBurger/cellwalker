import type { Walkthrough } from "@cellwalker/format";
import type { StripItem } from "./strip.js";

/** True if both list the same pages in the same order. */
export function samePageOrder(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.length === b.length && a.every((file, i) => file === b[i]);
}

/** True if `order` lists every one of `pages` exactly once. */
export function isPageOrderOf(
  order: readonly string[],
  pages: readonly string[],
): boolean {
  const listed = new Set(order);
  return (
    order.length === pages.length &&
    listed.size === order.length &&
    pages.every((file) => listed.has(file))
  );
}

export interface StripMoveResult {
  /** The same object if no view moved. */
  walkthrough: Walkthrough;
  pageOrder: readonly string[];
}

/**
 * Moves the strip item at `from` to index `to`. A view moves whole, with its
 * cells. Its pages, or the unused page, move in `pageOrder` to right after the
 * pages of the item now before them, and no other page changes its relative
 * order. A page that another view also shows stays where it is.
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
  return { walkthrough, pageOrder: rest.toSpliced(insertAt, 0, ...block) };
}
