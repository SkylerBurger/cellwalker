export type UpdateBlocker = "unsaved" | "drawing";

/**
 * Why reloading now could lose work, or null if it is safe. A half-drawn
 * polygon counts: it is no edit, and is in no draft, until it is closed.
 */
export function updateBlocker(
  state: { edited: boolean; saving: boolean; writingFiles: number },
  drawing: boolean,
): UpdateBlocker | null {
  if (state.edited || state.saving || state.writingFiles > 0) return "unsaved";
  return drawing ? "drawing" : null;
}
