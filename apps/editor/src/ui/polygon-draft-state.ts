import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/** The polygon being drawn, as the rest of the editor sees it. */
export interface PolygonDraft {
  /** Whether the points so far make a shape that can be closed. */
  canClose: boolean;
  /** Removes the last point; removing the only one ends the draft. */
  undoPoint(): void;
  /** Closes the shape; does nothing if it cannot close yet. */
  close(): void;
  /** Drops the draft without an edit. */
  cancel(): void;
}

/**
 * Null while no polygon is being drawn. The points stay in the polygon tool,
 * which publishes this so the shortcuts and the button bar can act on them.
 */
const draftStore = createStore<{ draft: PolygonDraft | null }>(() => ({
  draft: null,
}));

/** For the polygon tool only. Publishing an equal draft notifies nobody. */
export function setPolygonDraft(next: PolygonDraft | null) {
  const { draft } = draftStore.getState();
  if (
    draft?.canClose === next?.canClose &&
    draft?.undoPoint === next?.undoPoint &&
    draft?.close === next?.close &&
    draft?.cancel === next?.cancel
  ) {
    return;
  }
  draftStore.setState({ draft: next });
}

/** The polygon being drawn, or null, read once. */
export const getPolygonDraft = () => draftStore.getState().draft;

export const subscribePolygonDraft = (listener: () => void) =>
  draftStore.subscribe(listener);

/** The polygon being drawn, or null. */
export const usePolygonDraft = () => useStore(draftStore, (s) => s.draft);
