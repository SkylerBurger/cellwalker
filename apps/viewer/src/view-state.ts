// What the viewer's toolbar and messages say. Pure: no DOM.

import { CbzError } from "@panelwalker/cbz";
import type { ReaderFallback, ReaderMode } from "@panelwalker/player";

/** "12 / 80" for the page at 0-based `index`; empty when there is none. */
export function formatPosition(
  index: number | null,
  pageCount: number,
): string {
  if (index === null || pageCount <= 0) return "";
  return `${index + 1} / ${pageCount}`;
}

/** The mode toggle only makes sense for a book with a walkthrough. */
export function showModeToggle(canGuide: boolean): boolean {
  return canGuide;
}

export function otherMode(mode: ReaderMode): ReaderMode {
  return mode === "guided" ? "page" : "guided";
}

/** The toggle names the mode it switches to. */
export function modeToggleLabel(mode: ReaderMode): string {
  return otherMode(mode) === "page" ? "Page view" : "Guided view";
}

/** The fullscreen button names what it does next. */
export function fullscreenLabel(active: boolean): string {
  return active ? "Leave fullscreen" : "Enter fullscreen";
}

/** A message for a file that could not be opened. */
export function openErrorMessage(error: unknown): string {
  if (error instanceof CbzError && error.code === "invalid-zip") {
    return "That file is not a comic book (.cbz) or it is damaged.";
  }
  if (error instanceof CbzError) {
    return "This comic book could not be read. It may be damaged.";
  }
  return "Something went wrong opening that file.";
}

/** Why the book opened in page mode, or null if it did not fall back. */
export function fallbackNotice(fallback: ReaderFallback | null): string | null {
  switch (fallback?.reason) {
    case undefined:
      return null;
    case "no-walkthrough":
      return "No guided walkthrough in this book. Showing whole pages.";
    case "unsupported-version":
      return "This book's walkthrough needs a newer viewer. Showing whole pages.";
    default:
      return "This book's walkthrough could not be used. Showing whole pages.";
  }
}

export const PAGE_ERROR_MESSAGE = "A page could not be shown and was skipped.";
export const SHARE_ERROR_MESSAGE = "The shared comic could not be received.";
export const SAMPLE_ERROR_MESSAGE =
  "The sample comic could not be downloaded. Check your connection and try again.";
export const EMPTY_BOOK_MESSAGE = "Nothing in this book can be shown.";
