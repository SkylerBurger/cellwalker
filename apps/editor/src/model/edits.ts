import type {
  Cell,
  ReadingDirection,
  View,
  Walkthrough,
} from "@panelwalker/format";
import {
  composeView,
  effectiveDirection,
  isKnownShapeType,
  layoutOfPages,
  pageIndexOfShape,
  pageOf,
  translateShape,
  type Slot,
} from "./remap.js";
import { isWidePage } from "./layout.js";
import type { EditResult } from "./types.js";

// Pure, immutable edits of a walkthrough. Each returns the new walkthrough and
// how many cells it removes. A no-op returns the same reference and 0, and
// views an edit does not touch keep their object identity.

function isIndex(doc: Walkthrough, i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < doc.views.length;
}

/** Whether view `i` and the next are single pages of different files. */
export function canPairWithNext(doc: Walkthrough, i: number): boolean {
  if (!isIndex(doc, i) || i + 1 >= doc.views.length) return false;
  const a = doc.views[i]!;
  const b = doc.views[i + 1]!;
  return (
    a.pages.length === 1 && b.pages.length === 1 && a.pages[0] !== b.pages[0]
  );
}

/** Whether view `i` is a two-page spread. */
export function canSplit(doc: Walkthrough, i: number): boolean {
  return isIndex(doc, i) && doc.views[i]!.pages.length === 2;
}

/** Merges view `i` and the next single-page view into one spread. */
export function pairWithNext(doc: Walkthrough, i: number): EditResult {
  if (!canPairWithNext(doc, i)) {
    throw new RangeError(`views ${i} and ${i + 1} cannot be paired`);
  }
  const removed = new Set<string>();
  const dropped = new Set<number>();
  const view = composeView(
    doc,
    effectiveDirection(doc),
    [
      { view: i, page: 0 },
      { view: i + 1, page: 0 },
    ],
    removed,
    dropped,
  );
  return {
    walkthrough: {
      ...doc,
      views: [...doc.views.slice(0, i), view, ...doc.views.slice(i + 2)],
    },
    removedCells: removed.size,
    droppedSettings: dropped.size,
  };
}

/** Splits spread `i` into two single-page views, in reading order. */
export function splitView(doc: Walkthrough, i: number): EditResult {
  if (!canSplit(doc, i)) throw new RangeError(`view ${i} is not a spread`);
  const removed = new Set<string>();
  const dropped = new Set<number>(); // stays empty: both halves share a source
  const direction = effectiveDirection(doc);
  const first = composeView(
    doc,
    direction,
    [{ view: i, page: 0 }],
    removed,
    dropped,
  );
  const second = composeView(
    doc,
    direction,
    [{ view: i, page: 1 }],
    removed,
    dropped,
  );
  return {
    walkthrough: {
      ...doc,
      views: [
        ...doc.views.slice(0, i),
        first,
        second,
        ...doc.views.slice(i + 1),
      ],
    },
    removedCells: removed.size,
    droppedSettings: 0,
  };
}

/**
 * Switches the reading direction. Spreads swap sides on screen, so their
 * cells move with their pages; gutter-crossing cells and unknown shapes are
 * removed. Single-page views are unchanged.
 */
export function setReadingDirection(
  doc: Walkthrough,
  direction: ReadingDirection,
): EditResult {
  const from = effectiveDirection(doc);
  if (direction === from)
    return { walkthrough: doc, removedCells: 0, droppedSettings: 0 };

  let removedCells = 0;
  const views = doc.views.map((view): View => {
    if (view.pages.length !== 2 || view.cells.length === 0) return view;
    const before = layoutOfPages(doc, view.pages, from);
    const after = layoutOfPages(doc, view.pages, direction);
    const cells: Cell[] = [];
    for (const cell of view.cells) {
      const type = cell.shape.type;
      if (type === "full") {
        cells.push(cell);
        continue;
      }
      const owner = isKnownShapeType(type)
        ? pageIndexOfShape(cell.shape, before, from)
        : -1;
      if (owner === -1) {
        removedCells++;
        continue;
      }
      const dx = after.pages[owner]!.offsetX - before.pages[owner]!.offsetX;
      const shape = translateShape(cell.shape, dx);
      cells.push(shape === cell.shape ? cell : { ...cell, shape });
    }
    const same =
      cells.length === view.cells.length &&
      cells.every((c, k) => c === view.cells[k]);
    return same ? view : { ...view, cells };
  });

  return {
    walkthrough: { ...doc, readingDirection: direction, views },
    removedCells,
    droppedSettings: 0,
  };
}

export interface AutoPairOptions {
  /** Pages at the start that stay single (cover, blank). Default 1. */
  leadingSingles?: number;
}

/**
 * Re-pairs the pages of the current views (in reading order): the first
 * `leadingSingles` pages are single, then consecutive pages are paired. Wide
 * pages stay single, as does a page whose partner is wide, missing or the same
 * file. Views whose page set already matches are left untouched.
 */
export function autoPair(
  doc: Walkthrough,
  options: AutoPairOptions = {},
): EditResult {
  const leading = options.leadingSingles ?? 1;
  if (!Number.isInteger(leading) || leading < 0) {
    throw new RangeError("leadingSingles must be an integer >= 0");
  }
  const direction = effectiveDirection(doc);

  const slots: Slot[] = [];
  doc.views.forEach((view, v) =>
    view.pages.forEach((_, p) => slots.push({ view: v, page: p })),
  );
  const fileOf = (s: Slot) => doc.views[s.view]!.pages[s.page]!;
  slots.forEach((s) => pageOf(doc, fileOf(s))); // every page must be listed
  const isWide = (s: Slot) => isWidePage(pageOf(doc, fileOf(s)));

  const groups: Slot[][] = [];
  for (let i = 0; i < slots.length;) {
    const here = slots[i]!;
    const next = slots[i + 1];
    const pairs =
      i >= leading &&
      next !== undefined &&
      !isWide(here) &&
      !isWide(next) &&
      fileOf(here) !== fileOf(next);
    groups.push(pairs ? [here, next] : [here]);
    i += pairs ? 2 : 1;
  }

  const removed = new Set<string>();
  const dropped = new Set<number>();
  const views = groups.map((group): View => {
    const source = doc.views[group[0]!.view]!;
    const whole =
      group.length === source.pages.length &&
      group.every((s, k) => s.view === group[0]!.view && s.page === k);
    return whole
      ? source
      : composeView(doc, direction, group, removed, dropped);
  });

  const same =
    views.length === doc.views.length &&
    views.every((v, k) => v === doc.views[k]);
  return {
    walkthrough: same ? doc : { ...doc, views },
    removedCells: removed.size,
    droppedSettings: dropped.size,
  };
}
