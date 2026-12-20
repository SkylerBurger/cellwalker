export type { EditResult } from "./types.js";
export {
  createWalkthrough,
  unusedPages,
  addPageAsView,
} from "./walkthrough.js";
export {
  canPairWithNext,
  canSplit,
  pairWithNext,
  splitView,
  setReadingDirection,
  autoPair,
  type AutoPairOptions,
} from "./edits.js";
