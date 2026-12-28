import {
  leaveOutBlock,
  leavePageOut,
  type LeaveOutBlock,
} from "../model/index.js";
import { selectionAfterRemoval } from "./delete-page-actions.js";
import {
  pageOrderOf,
  type EditorState,
  type EditorStore,
} from "./editor-store.js";

/** What leaving a page out would do: how many cells go, or why it can't be done. */
export type LeaveOutCheck =
  | { ok: true; removedCells: number }
  | { ok: false; reason: LeaveOutBlock | "loading" };

/** Looks at leaving a page out of the walkthrough without doing it. */
export function checkLeavePageOut(
  state: Pick<EditorState, "book" | "walkthrough" | "pageOrder" | "status">,
  file: string,
): LeaveOutCheck {
  const { book, walkthrough, status } = state;
  if (status === "loading") return { ok: false, reason: "loading" };
  if (!book || !walkthrough) return { ok: false, reason: "missing" };
  const order = pageOrderOf(state);
  const reason = leaveOutBlock(walkthrough, order, file);
  if (reason) return { ok: false, reason };
  const { removedCells } = leavePageOut(walkthrough, order, file);
  return { ok: true, removedCells };
}

/**
 * Leaves a page out of the walkthrough, with every view that shows it, in one
 * undo step. The page stays in the comic. The selection moves as when a page is
 * deleted. Returns false if nothing changed (see `checkLeavePageOut`). Does not
 * ask first: the caller must.
 */
export function leavePageOutOfWalkthrough(
  store: EditorStore,
  file: string,
): boolean {
  const state = store.getState();
  const { walkthrough } = state;
  if (!walkthrough || !checkLeavePageOut(state, file).ok) return false;
  const result = leavePageOut(walkthrough, pageOrderOf(state), file);
  state.applyEdit(result, selectionAfterRemoval(state, result.walkthrough));
  return true;
}
