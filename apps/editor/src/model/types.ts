import type { Walkthrough } from "@panelwalker/format";

/**
 * Result of an edit. `removedCells` is how many cells the edit deletes, and
 * `droppedSettings` how many views lose view-level settings that cannot be
 * carried into a merged view (a `showFullPage` that differs, or custom fields
 * the merged view lacks), so a UI can ask for confirmation before applying
 * `walkthrough`. `droppedSettings` is 0 for every edit but pairing.
 */
export interface EditResult {
  walkthrough: Walkthrough;
  removedCells: number;
  droppedSettings: number;
}
