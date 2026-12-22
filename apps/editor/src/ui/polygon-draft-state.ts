/**
 * The polygon being drawn, as the global shortcuts see it: null, or how to
 * close it. Set by the polygon tool while its draft has points, so Enter can
 * close the shape instead of opening the preview.
 */
let closeDraft: (() => void) | null = null;

export const setPolygonDraftCloser = (close: (() => void) | null) => {
  closeDraft = close;
};

export const polygonDraftIsOpen = () => closeDraft !== null;

/** Closes the draft; does nothing if it cannot close yet or there is none. */
export const closePolygonDraft = () => closeDraft?.();
