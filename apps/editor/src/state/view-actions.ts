import type { ReadingDirection, Walkthrough } from "@panelwalker/format";
import {
  autoPair,
  canPairWithNext,
  canSplit,
  pairWithNext,
  setReadingDirection,
  splitView,
  type EditResult,
} from "../model/index.js";
import type { EditorStore } from "./editor-store.js";

// View-level edits as "plan, then apply". A plan holds the edit's result and
// the view to select afterwards, so the UI can ask before applying. It is only
// good for the walkthrough and selection it was computed from.

export type ViewEditKind = "pair" | "split" | "direction" | "autopair";

export interface ViewEditPlan {
  kind: ViewEditKind;
  /** The walkthrough the plan was computed from. */
  base: Walkthrough;
  /** The selected view it was computed for. */
  baseSelected: number;
  result: EditResult;
  /** View to select in `result.walkthrough`. */
  select: number;
}

export type ApplyOutcome =
  /** The edit was applied. */
  | "applied"
  /** The edit changed nothing; the book was not marked edited. */
  | "unchanged"
  /** A book is loading; edits are not accepted, nothing happened. */
  | "loading"
  /** The walkthrough or selection changed since the plan; nothing happened. */
  | "stale";

/** Flat position, across all views, of the first page of view `view`. */
export function firstSlotOfView(doc: Walkthrough, view: number): number {
  let slot = 0;
  for (let v = 0; v < view && v < doc.views.length; v++) {
    slot += doc.views[v]!.pages.length;
  }
  return slot;
}

/** The view holding flat page position `slot` (the last view if past the end). */
export function viewOfSlot(doc: Walkthrough, slot: number): number {
  let start = 0;
  for (let v = 0; v < doc.views.length; v++) {
    start += doc.views[v]!.pages.length;
    if (slot < start) return v;
  }
  return Math.max(0, doc.views.length - 1);
}

const inRange = (doc: Walkthrough, selected: number) =>
  Number.isInteger(selected) && selected >= 0 && selected < doc.views.length;

/**
 * Pairing, splitting and auto-pairing keep the flat sequence of page slots, so
 * the selection follows the artwork: the view that now holds the slot that was
 * the selected view's first page. Slots, not file names: a file can be in
 * several views.
 */
function followSlot(base: Walkthrough, selected: number, after: Walkthrough) {
  return viewOfSlot(after, firstSlotOfView(base, selected));
}

export type PairAvailability =
  { ok: true } | { ok: false; reason: string; suggestSplit: boolean };

export const PAIR_REASONS = {
  noView: "No view is selected.",
  last: "This is the last view, so there is no next page to pair with.",
  notSingle: "Only a single page can be paired with the next one.",
  nextSpread:
    "The next view is already a spread. Split it first, then pair its first page.",
  nextNotSingle: "The next view is not a single page.",
  samePage: "The next view shows the same page.",
} as const;

/** Whether the selected view can be paired with the next, and if not, why. */
export function pairAvailability(
  doc: Walkthrough,
  selected: number,
): PairAvailability {
  if (!inRange(doc, selected)) {
    return { ok: false, reason: PAIR_REASONS.noView, suggestSplit: false };
  }
  if (canPairWithNext(doc, selected)) return { ok: true };
  const fail = (reason: string, suggestSplit = false): PairAvailability => ({
    ok: false,
    reason,
    suggestSplit,
  });
  const here = doc.views[selected]!;
  const next = doc.views[selected + 1];
  if (!next) return fail(PAIR_REASONS.last);
  if (here.pages.length !== 1) return fail(PAIR_REASONS.notSingle);
  if (next.pages.length === 2) return fail(PAIR_REASONS.nextSpread, true);
  if (next.pages.length !== 1) return fail(PAIR_REASONS.nextNotSingle);
  return fail(PAIR_REASONS.samePage);
}

/** Which of the two buttons the selected view gets. */
export function primaryAction(
  doc: Walkthrough,
  selected: number,
): "pair" | "split" {
  return canSplit(doc, selected) ? "split" : "pair";
}

function plan(
  kind: ViewEditKind,
  base: Walkthrough,
  baseSelected: number,
  result: EditResult,
): ViewEditPlan {
  return {
    kind,
    base,
    baseSelected,
    result,
    select: followSlot(base, baseSelected, result.walkthrough),
  };
}

/** Pairs the selected view with the next; null if that is not possible. */
export function planPair(
  doc: Walkthrough,
  selected: number,
): ViewEditPlan | null {
  if (!canPairWithNext(doc, selected)) return null;
  return plan("pair", doc, selected, pairWithNext(doc, selected));
}

/** Splits the selected spread; null if the view is not a spread. */
export function planSplit(
  doc: Walkthrough,
  selected: number,
): ViewEditPlan | null {
  if (!canSplit(doc, selected)) return null;
  return plan("split", doc, selected, splitView(doc, selected));
}

/** Changes the book's reading direction. The selected index stays. */
export function planDirection(
  doc: Walkthrough,
  selected: number,
  direction: ReadingDirection,
): ViewEditPlan {
  return {
    kind: "direction",
    base: doc,
    baseSelected: selected,
    result: setReadingDirection(doc, direction),
    select: selected,
  };
}

/** Re-pairs every view. `leadingSingles` must be an integer >= 0. */
export function planAutoPair(
  doc: Walkthrough,
  selected: number,
  leadingSingles: number,
): { ok: true; plan: ViewEditPlan } | { ok: false; message: string } {
  try {
    return {
      ok: true,
      plan: plan("autopair", doc, selected, autoPair(doc, { leadingSingles })),
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof RangeError
          ? `These pages can't be re-paired: ${error.message}.`
          : "These pages can't be re-paired.",
    };
  }
}

/** How many pages the views show in total: the most a count can be. */
export function pageSlotCount(doc: Walkthrough): number {
  return doc.views.reduce((n, v) => n + v.pages.length, 0);
}

export type ParsedCount =
  { ok: true; value: number } | { ok: false; message: string };

export const COUNT_MESSAGES = {
  empty: "Enter a number.",
  notWhole: "Enter a whole number, such as 1.",
  negative: "The number can't be negative.",
  tooLarge: (max: number) =>
    max === 1
      ? "The number can't be more than 1, the number of pages in the views."
      : `The number can't be more than ${max}, the number of pages in the views.`,
} as const;

/** Reads the "single pages before the first pair" field. Never throws. */
export function parseLeadingSingles(text: string, max: number): ParsedCount {
  const t = text.trim();
  if (t === "") return { ok: false, message: COUNT_MESSAGES.empty };
  if (/^-\s*\d+(\.\d*)?$/.test(t) && Number(t) !== 0) {
    return { ok: false, message: COUNT_MESSAGES.negative };
  }
  if (!/^\d+$/.test(t)) {
    return { ok: false, message: COUNT_MESSAGES.notWhole };
  }
  const value = Number(t);
  if (!Number.isSafeInteger(value) || value > max) {
    return { ok: false, message: COUNT_MESSAGES.tooLarge(max) };
  }
  return { ok: true, value };
}

/** The value one step up or down from `value`, kept within 0 to `max`. */
export function stepCount(value: number, delta: 1 | -1, max: number): number {
  return Math.max(0, Math.min(value + delta, Math.max(0, max)));
}

/**
 * Applies a plan if it is still current. Refuses (stale) if the walkthrough or
 * the selected view is not what it was computed from; does nothing, and does
 * not mark the book edited, if the edit changes nothing.
 */
export function applyPlan(
  store: EditorStore,
  planned: ViewEditPlan,
): ApplyOutcome {
  const state = store.getState();
  if (state.status === "loading") return "loading";
  if (
    !state.book ||
    state.walkthrough !== planned.base ||
    state.selectedView !== planned.baseSelected
  ) {
    return "stale";
  }
  if (planned.result.walkthrough === planned.base) return "unchanged";
  state.applyEdit(planned.result, { select: planned.select });
  return "applied";
}

// The last number applied in the auto-pair dialog, per open book (a book that
// is opened again is a new object, so it starts from the default again).
const DEFAULT_LEADING_SINGLES = 1;
const remembered = new WeakMap<object, number>();

export function rememberedLeadingSingles(book: object): number {
  return remembered.get(book) ?? DEFAULT_LEADING_SINGLES;
}

export function rememberLeadingSingles(book: object, value: number): void {
  remembered.set(book, value);
}
