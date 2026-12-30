import type { Walkthrough } from "@panelwalker/format";
import type { EditResult } from "./types.js";

/**
 * Why a page can't be left out of the walkthrough: the CBZ has no such page (it
 * could not be added back), no view shows it, a view shows it in a spread, which
 * has to be split first, or the walkthrough would have no view left to play.
 */
export type LeaveOutBlock = "missing" | "unused" | "spread" | "last-view";

/** What keeps `file` from being left out, or null if it can be. */
export function leaveOutBlock(
  doc: Walkthrough,
  pageOrder: readonly string[],
  file: string,
): LeaveOutBlock | null {
  if (!pageOrder.includes(file)) return "missing";
  const shownBy = doc.views.filter((v) => v.pages.includes(file));
  if (shownBy.length === 0) return "unused";
  if (shownBy.some((v) => v.pages.length > 1)) return "spread";
  // Readers skip a view with a page that the CBZ lacks.
  const canPlay = doc.views.some(
    (v) =>
      !v.pages.includes(file) && v.pages.every((f) => pageOrder.includes(f)),
  );
  return canPlay ? null : "last-view";
}

/**
 * Leaves a page out of the walkthrough: every view that shows it goes, cells
 * included. The page stays in the comic, and listed in the walkthrough's
 * `pages`: importing the walkthrough drops an unsaved blank page it doesn't
 * list. Throws a `RangeError` if `leaveOutBlock` gives a reason not to.
 */
export function leavePageOut(
  doc: Walkthrough,
  pageOrder: readonly string[],
  file: string,
): EditResult {
  const block = leaveOutBlock(doc, pageOrder, file);
  if (block) throw new RangeError(`page "${file}" can't be left out: ${block}`);
  const gone = doc.views.filter((v) => v.pages.includes(file));
  return {
    walkthrough: {
      ...doc,
      views: doc.views.filter((v) => !v.pages.includes(file)),
    },
    removedCells: gone.reduce((n, v) => n + v.cells.length, 0),
    droppedSettings: 0,
  };
}
