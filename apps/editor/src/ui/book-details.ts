import type { PageJump } from "../model/index.js";

const APP_TITLE = "panelwalker editor";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const pageCount = (n: number) => count(n, "page", "pages");
export const viewCount = (n: number) => count(n, "view", "views");

/** The view, counted from 0, that a typed number means, or null if none. */
export function viewIndexOf(text: string, count: number): number | null {
  const digits = text.trim();
  if (!/^[0-9]+$/.test(digits)) return null;
  const number = Number(digits);
  return number >= 1 && number <= count ? number - 1 : null;
}

export const viewRangeError = (count: number) =>
  `Enter a view from 1 to ${count}`;

/** Why a typed page number led nowhere, or null if it did not fail. */
export function pageJumpError(jump: PageJump, count: number): string | null {
  switch (jump.kind) {
    case "view":
      return null;
    case "unused":
      return `Page ${jump.page} isn’t in the walkthrough`;
    case "not-a-number":
    case "out-of-range":
      return `Enter a page from 1 to ${count}`;
  }
}

/** The browser tab's title. The file name comes first, as tabs cut off the end. */
export function documentTitle(fileName: string | null): string {
  return fileName ? `${fileName} – ${APP_TITLE}` : APP_TITLE;
}
