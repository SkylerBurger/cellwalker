import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/** The canvas's zoom, as the buttons outside the canvas see it. */
export interface ZoomControls {
  /** The zoom level, where 100 is the fitted view. */
  percent: number;
  /** False while there is nothing to zoom. */
  canZoom: boolean;
  zoomIn(): void;
  zoomOut(): void;
  /** Fits the view to the canvas. */
  fit(): void;
}

const noop = () => {};

/** What the buttons get while no canvas is shown. */
export const NO_ZOOM: ZoomControls = {
  percent: 100,
  canZoom: false,
  zoomIn: noop,
  zoomOut: noop,
  fit: noop,
};

/** The camera stays in the canvas, which publishes this so buttons can use it. */
const zoomStore = createStore<{ controls: ZoomControls }>(() => ({
  controls: NO_ZOOM,
}));

/**
 * For the canvas only. Publishing equal controls notifies nobody, so panning
 * does not render the buttons again.
 */
export function setZoomControls(next: ZoomControls) {
  const { controls } = zoomStore.getState();
  if (
    controls.percent === next.percent &&
    controls.canZoom === next.canZoom &&
    controls.zoomIn === next.zoomIn &&
    controls.zoomOut === next.zoomOut &&
    controls.fit === next.fit
  ) {
    return;
  }
  zoomStore.setState({ controls: next });
}

/** The zoom controls, read once. */
export const getZoomControls = () => zoomStore.getState().controls;

export const subscribeZoomControls = (listener: () => void) =>
  zoomStore.subscribe(listener);

export const useZoomControls = () => useStore(zoomStore, (s) => s.controls);
