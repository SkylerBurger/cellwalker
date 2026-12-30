import type { View, Walkthrough } from "@panelwalker/format";

/** What a view shows: one page, one wide page (a scanned spread), or a pair. */
export type LayoutKind = "single" | "wide" | "pair";

/** A page wider than it is tall, which auto-pair leaves single. */
export const isWidePage = (size: { width: number; height: number }) =>
  size.width > size.height;

/** The kind of a view, by the page sizes the walkthrough lists. */
export function layoutKind(
  doc: Walkthrough,
  view: Pick<View, "pages">,
): LayoutKind {
  if (view.pages.length > 1) return "pair";
  const page = doc.pages.find((p) => p.file === view.pages[0]);
  return page && isWidePage(page) ? "wide" : "single";
}
