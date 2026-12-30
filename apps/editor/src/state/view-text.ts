import type { ReadingDirection, Walkthrough } from "@panelwalker/format";
import {
  isWidePage,
  type LayoutKind,
  type StripViewItem,
} from "../model/index.js";
import type { ViewEditKind } from "./view-actions.js";

// The words of the View and Book tabs and their dialogs, kept apart from the UI so
// they can be tested.

export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const cellCount = (n: number) => plural(n, "cell", "cells");

export const DIRECTION_LABELS: Record<ReadingDirection, string> = {
  ltr: "Left to right",
  rtl: "Right to left",
};

/** Chip texts for what a view shows. */
export const LAYOUT_LABELS: Record<
  LayoutKind,
  { short: string; long: string }
> = {
  single: { short: "Single", long: "Single page" },
  wide: { short: "Wide", long: "Single wide page" },
  pair: { short: "Pair", long: "Two pages paired" },
};

/** A view's name for screen readers: "View 3, pages 4 and 5, two pages paired, 2 cells". */
export function viewLabel(item: StripViewItem): string {
  return (
    `View ${item.viewIndex + 1}, ${item.pages.length === 1 ? "page" : "pages"} ` +
    item.pages.map((p) => p.number ?? `${p.file} (missing)`).join(" and ") +
    `, ${LAYOUT_LABELS[item.layout].long.toLowerCase()}` +
    (item.cellCount > 0 ? `, ${cellCount(item.cellCount)}` : "")
  );
}

/** How to add a page to a walkthrough without views, up to "to start". */
export function addPageHint(pagesOpen: boolean, editingPages: boolean): string {
  if (pagesOpen) {
    return editingPages
      ? "Add a page from the strip"
      : "Turn on Edit pages and add a page from the strip";
  }
  return editingPages
    ? "Open the pages panel and add a page"
    : "Open the pages panel, turn on Edit pages and add a page";
}

interface CaptionPage {
  file: string;
  /** Position in the page order, or null if the archive has no such page. */
  number: number | null;
}

/**
 * The lines under a thumbnail: "Page 5", "Pages 5–6" or, if they are not
 * neighbours, "Pages 5 and 9". Missing pages have no number, so each gets a
 * line with its file name.
 */
export function pageCaptions(pages: readonly CaptionPage[]): string[] {
  const numbers = pages
    .flatMap((page) => page.number ?? [])
    .sort((a, b) => a - b);
  const missing = pages.filter((page) => page.number === null);
  const lines = missing.map((page) => page.file);
  const [first, second] = numbers;
  if (first === undefined) return lines;
  if (second === undefined) return [`Page ${first}`, ...lines];
  const joiner = numbers.length === 2 && second === first + 1 ? "–" : " and ";
  return [`Pages ${numbers.join(joiner)}`, ...lines];
}

const WHY_REMOVED =
  "cross the gutter between two pages or use a shape this app doesn't know how to move";
const WHY_REMOVED_ONE =
  "crosses the gutter between two pages or uses a shape this app doesn't know how to move";

const CONFIRM_TITLES: Record<ViewEditKind, string> = {
  pair: "Pair with next page?",
  autopair: "Auto-pair pages?",
  split: "Split spread?",
  direction: "Change reading direction?",
};

const CONFIRM_VERBS: Record<ViewEditKind, string> = {
  pair: "Pair",
  autopair: "Auto-pair",
  split: "Split",
  direction: "Change direction",
};

export function confirmTitle(kind: ViewEditKind) {
  return CONFIRM_TITLES[kind];
}

/** The sentence that says what will be lost and why. */
export function removalSentence(removed: number): string {
  return removed === 1
    ? `1 cell will be removed because it ${WHY_REMOVED_ONE}.`
    : `${removed} cells will be removed because they ${WHY_REMOVED}.`;
}

/** The sentence that says view settings will be lost. */
export function droppedSettingsSentence(dropped: number): string {
  return `The full-page or custom settings of ${plural(dropped, "view", "views")} will be lost.`;
}

/** Said wherever an edit asks first. The undo history goes with the book. */
export const CAN_UNDO = "You can undo this while the comic is open.";

/** What an edit would lose, as sentences (cells first, then settings). */
function lossSentences(removed: number, dropped: number): string {
  return [
    removed > 0 ? removalSentence(removed) : "",
    dropped > 0 ? droppedSettingsSentence(dropped) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Body of the confirmation dialog. */
export function confirmBody(removed: number, dropped = 0): string {
  return `${lossSentences(removed, dropped)} ${CAN_UNDO}`;
}

/** What the confirming button says is lost, e.g. "remove 2 cells and lose settings". */
function lossPhrase(removed: number, dropped: number): string {
  const cells = removed > 0 ? `remove ${cellCount(removed)}` : "";
  const settings = dropped > 0 ? "lose settings" : "";
  return cells && settings ? `${cells} and ${settings}` : cells || settings;
}

/** Label of the confirming button, e.g. "Pair and remove 2 cells". */
export function confirmButtonLabel(
  kind: ViewEditKind,
  removed: number,
  dropped = 0,
): string {
  return withLoss(CONFIRM_VERBS[kind], removed, dropped);
}

/** "Pair and remove 1 cell", "Pair, remove 1 cell and lose settings", ... */
function withLoss(verb: string, removed: number, dropped: number): string {
  const loss = lossPhrase(removed, dropped);
  if (!loss) return verb;
  return removed > 0 && dropped > 0
    ? `${verb}, ${loss}`
    : `${verb} and ${loss}`;
}

export function autoPairApplyLabel(removed: number, dropped = 0): string {
  return withLoss("Auto-pair", removed, dropped);
}

export const STALE_MESSAGE =
  "The walkthrough changed before the edit could be applied, so nothing was changed. Try again.";

export const AUTOPAIR_HELP =
  "Raise or lower it by one if the spreads look shifted, for example with two covers, or a blank page added or removed after the cover.";

export const AUTOPAIR_NO_CHANGE =
  "Nothing would change: the pages are already paired this way.";

export function autoPairRemovalNote(removed: number, dropped = 0): string {
  return `${lossSentences(removed, dropped)} ${CAN_UNDO}`;
}

export const MAX_PREVIEW_VIEWS = 12;

export interface LayoutDescription {
  /** E.g. "1 · 2+3 · 4+5 · 6 (wide)", shortened for long books. */
  text: string;
  /** Extra lines that make the text clear; empty when nothing needs saying. */
  notes: string[];
}

/**
 * The layout of the views as text, by archive page number (the page's file
 * name, marked missing, if the archive does not have it). A spread lists its
 * pages in reading order. Wide single pages are marked.
 */
export function describeLayout(
  doc: Walkthrough,
  archiveOrder: readonly string[],
  maxViews = MAX_PREVIEW_VIEWS,
): LayoutDescription {
  const number = new Map(archiveOrder.map((file, i) => [file, i + 1]));
  const sizes = new Map(doc.pages.map((p) => [p.file, p]));
  const isWide = (file: string) => {
    const size = sizes.get(file);
    return size !== undefined && isWidePage(size);
  };
  const name = (file: string) => {
    const n = number.get(file);
    return n === undefined ? `${file} (missing)` : String(n);
  };

  let anyWide = false;
  let anySpread = false;
  const labels = doc.views.map((view) => {
    if (view.pages.length >= 2) anySpread = true;
    const label = view.pages.map(name).join("+");
    if (view.pages.length === 1 && isWide(view.pages[0]!)) {
      anyWide = true;
      return `${label} (wide)`;
    }
    return label;
  });

  const shown = labels.slice(0, Math.max(0, maxViews));
  const more = labels.length - shown.length;
  const parts = more > 0 ? [...shown, `and ${more} more`] : shown;
  const notes: string[] = [];
  if (anyWide) notes.push("Wide pages stay single.");
  if (anySpread && (doc.readingDirection ?? "ltr") === "rtl") {
    notes.push(
      "Pages are listed in reading order, so the right page comes first in each pair.",
    );
  }
  return { text: parts.join(" · "), notes };
}
