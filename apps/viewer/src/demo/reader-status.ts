// What the demo says about reader events. Pure: no DOM.
import type { ReaderEvent, ReaderFallback } from "@cellwalker/player";

type LoadedEvent = Extract<ReaderEvent, { type: "loaded" }>;

export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Why the book opened in page mode. */
export function describeFallback(fallback: ReaderFallback): string {
  switch (fallback.reason) {
    case "no-walkthrough":
      return "This file has no walkthrough, so it opened in page mode.";
    case "invalid":
      return "The file's walkthrough is not valid, so it opened in page mode.";
    case "unsupported-version":
      return "The file's walkthrough is from a newer version of the format, so it opened in page mode.";
    case "unreadable":
      return `The file's walkthrough could not be read (${errorText(fallback.cause)}), so it opened in page mode.`;
    case "unplayable":
      return "The file's walkthrough has no playable view, so it opened in page mode.";
  }
}

export const SUGGEST_PAGE_MODE_TEXT =
  "Most of this walkthrough's views have no panels to step through. Page mode may read better.";

/** A page left out of page mode. */
export function describePageSkipped(file: string, cause: unknown): string {
  const why = cause === undefined ? "no usable size" : errorText(cause);
  return `Page ${file} is left out of page mode (${why}).`;
}

/**
 * What to tell about a newly opened book: notices stay on screen until the
 * next action, and `fallback` and `suggestion` are also part of the notes.
 */
export function describeLoaded(event: LoadedEvent): string[] {
  const lines: string[] = [];
  if (event.fallback) lines.push(describeFallback(event.fallback));
  if (event.suggestPageMode) lines.push(SUGGEST_PAGE_MODE_TEXT);
  if (event.stepCount === 0) lines.push("Nothing in this book can be shown.");
  return lines;
}

/** "950 ms" below a second, "1.23 s" above. */
export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "-";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}
