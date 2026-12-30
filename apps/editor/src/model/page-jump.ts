import type { Walkthrough } from "@panelwalker/format";

export type PageJump =
  | { kind: "view"; viewIndex: number }
  | { kind: "not-a-number" }
  | { kind: "out-of-range" }
  /** The book has the page, but no view shows it. */
  | { kind: "unused"; page: number };

export interface PageJumpInput {
  walkthrough: Walkthrough;
  /** Archive page paths in reading order. */
  archiveOrder: readonly string[];
  selectedView: number;
}

/**
 * Where typing a page number (counted from 1) leads. If several views have the
 * page, that is the selected view if it is one of them, else the first.
 */
export function findPageJump(text: string, input: PageJumpInput): PageJump {
  const { walkthrough, archiveOrder, selectedView } = input;
  const digits = text.trim();
  if (!/^[0-9]+$/.test(digits)) return { kind: "not-a-number" };
  const page = Number(digits);
  const file = archiveOrder[page - 1];
  if (file === undefined) return { kind: "out-of-range" };
  if (walkthrough.views[selectedView]?.pages.includes(file)) {
    return { kind: "view", viewIndex: selectedView };
  }
  const viewIndex = walkthrough.views.findIndex((v) => v.pages.includes(file));
  return viewIndex === -1
    ? { kind: "unused", page }
    : { kind: "view", viewIndex };
}

/**
 * The page numbers of a view, lowest first: "12", "12–13", or "12, 40" if they
 * are not next to each other. Empty if there is no such view, or the archive
 * has none of its pages.
 */
export function viewPageNumbers(
  walkthrough: Walkthrough,
  viewIndex: number,
  archiveOrder: readonly string[],
): string {
  const files = walkthrough.views[viewIndex]?.pages ?? [];
  const numbers = [...new Set(files)]
    .map((file) => archiveOrder.indexOf(file) + 1)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const [first, second] = numbers;
  return numbers.length === 2 && second === first! + 1
    ? `${first}–${second}`
    : numbers.join(", ");
}
