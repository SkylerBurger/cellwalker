// How far undo and redo may go in Preview. The editor has one history for the
// whole book, so Preview counts the edits made since "Edit shape" was clicked
// and stops there: more presses must not change other cells behind it. Nothing
// else can edit while Preview is open, so those edits are always the latest.

import { HISTORY_LIMIT } from "../state/editor-store.js";

export interface PreviewHistory {
  /** Edits of this session that can be undone. */
  readonly undo: number;
  /** Edits undone in this session that can be redone. */
  readonly redo: number;
}

export const NO_HISTORY: PreviewHistory = { undo: 0, redo: 0 };

/** After a new edit, which drops the redo steps as in the editor's history. */
export const afterEdit = (h: PreviewHistory): PreviewHistory => ({
  // The editor forgets its oldest steps beyond the limit.
  undo: Math.min(h.undo + 1, HISTORY_LIMIT),
  redo: 0,
});

/** After an undo or redo, or null if it would leave the session. */
export function afterStep(
  h: PreviewHistory,
  step: "undo" | "redo",
): PreviewHistory | null {
  if (h[step] === 0) return null;
  return step === "undo"
    ? { undo: h.undo - 1, redo: h.redo + 1 }
    : { undo: h.undo + 1, redo: h.redo - 1 };
}
