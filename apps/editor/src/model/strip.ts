import type { PageSize } from "@panelwalker/cbz";
import type { Walkthrough } from "@panelwalker/format";
import { layoutKind, type LayoutKind } from "./layout.js";
import { effectiveDirection } from "./remap.js";
import { viewNumber } from "./view-identity.js";
import { viewInsertionIndex } from "./walkthrough.js";

export interface StripPage {
  file: string;
  /** Position in the page order, 1-based. Null if the archive has no such page. */
  number: number | null;
  /** Width over height, or null if the size is not known. */
  aspect: number | null;
  /** False if the archive has no such page (a view refers to a missing one). */
  exists: boolean;
}

export interface StripViewItem {
  kind: "view";
  /**
   * Names the view by its first page, so it stays the same when views move.
   * Views that start with the same page are also told apart by a number.
   */
  key: string;
  viewIndex: number;
  /** In screen order: for an rtl spread the page read first is last. */
  pages: StripPage[];
  cellCount: number;
  layout: LayoutKind;
}

export interface StripUnusedItem {
  kind: "unused";
  key: string;
  page: StripPage;
  /** The size to add the page with, or null if unknown (it can't be added). */
  size: PageSize | null;
}

export type StripItem = StripViewItem | StripUnusedItem;

export interface StripInput {
  walkthrough: Walkthrough;
  /** Archive page paths in reading order. */
  archiveOrder: readonly string[];
  /** Actual sizes by path. The walkthrough's own `pages` are the fallback. */
  sizes: ReadonlyMap<string, PageSize>;
}

/** The size of a page: measured in the archive, else as listed in the walkthrough. */
export function knownPageSize(
  doc: Walkthrough,
  sizes: ReadonlyMap<string, PageSize>,
  file: string,
): PageSize | null {
  const measured = sizes.get(file);
  if (measured) return { width: measured.width, height: measured.height };
  const listed = doc.pages.find((p) => p.file === file);
  return listed ? { width: listed.width, height: listed.height } : null;
}

/**
 * The thumbnail strip's items: one per view, in view order, with each unused
 * archive page placed where `addPageAsView` would put it.
 */
export function buildStrip(input: StripInput): StripItem[] {
  const { walkthrough: doc, archiveOrder, sizes } = input;
  const number = new Map(archiveOrder.map((file, i) => [file, i + 1]));

  const stripPage = (file: string): StripPage => {
    const size = knownPageSize(doc, sizes, file);
    return {
      file,
      number: number.get(file) ?? null,
      aspect: size ? size.width / size.height : null,
      exists: number.has(file),
    };
  };

  const used = new Set(doc.views.flatMap((v) => v.pages));
  // Unused pages by the view index they go before, in archive order.
  const before = new Map<number, StripUnusedItem[]>();
  for (const file of archiveOrder) {
    if (used.has(file)) continue;
    const at = viewInsertionIndex(doc, file, archiveOrder, used);
    const list = before.get(at) ?? [];
    list.push({
      kind: "unused",
      key: `unused:${file}`,
      page: stripPage(file),
      size: knownPageSize(doc, sizes, file),
    });
    before.set(at, list);
  }

  const rtl = effectiveDirection(doc) === "rtl";
  const items: StripItem[] = [];
  const starts = new Map<string, number>();
  for (const { pages } of doc.views) {
    const first = pages[0] ?? "";
    starts.set(first, (starts.get(first) ?? 0) + 1);
  }
  doc.views.forEach((view, viewIndex) => {
    items.push(...(before.get(viewIndex) ?? []));
    const pages = view.pages.map(stripPage);
    const first = view.pages[0] ?? "";
    const number = starts.get(first)! > 1 ? viewNumber(view) : 0;
    items.push({
      kind: "view",
      key: `view:${number}:${first}`,
      viewIndex,
      pages: rtl ? pages.reverse() : pages,
      cellCount: view.cells.length,
      layout: layoutKind(doc, view),
    });
  });
  items.push(...(before.get(doc.views.length) ?? []));
  return items;
}

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Like `buildStrip`, but an item equal to the one at the same key last time is
 * returned as that same object, so memoized components skip re-rendering.
 */
export function createStripBuilder(): (input: StripInput) => StripItem[] {
  let previous = new Map<string, StripItem>();
  return (input) => {
    const items = buildStrip(input).map((item) => {
      const old = previous.get(item.key);
      return old && sameJson(old, item) ? old : item;
    });
    previous = new Map(items.map((item) => [item.key, item]));
    return items;
  };
}
