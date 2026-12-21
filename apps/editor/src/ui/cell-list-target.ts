/**
 * Whether a key event came from inside the cell list (for example a focused
 * drag grip). Window-level canvas key handlers ignore those events, so Escape
 * cancelling a list reorder does not also clear the selection or a draft.
 */
export const isInCellList = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(".cell-list") !== null;
