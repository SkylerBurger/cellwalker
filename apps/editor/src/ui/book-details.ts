import type { PageJump } from "../model/index.js";

const APP_TITLE = "panelwalker editor";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const pageCount = (n: number) => count(n, "page", "pages");
export const viewCount = (n: number) => count(n, "view", "views");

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
