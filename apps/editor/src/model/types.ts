import type { Walkthrough } from "@cellwalker/format";

/**
 * Result of an edit. `removedCells` is how many cells the edit deletes, so a
 * UI can ask for confirmation before applying `walkthrough`.
 */
export interface EditResult {
  walkthrough: Walkthrough;
  removedCells: number;
}
