const APP_TITLE = "cellwalker editor";

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const pageCount = (n: number) => count(n, "page", "pages");
export const viewCount = (n: number) => count(n, "view", "views");

/** The browser tab's title. The file name comes first, as tabs cut off the end. */
export function documentTitle(fileName: string | null): string {
  return fileName ? `${fileName} – ${APP_TITLE}` : APP_TITLE;
}
