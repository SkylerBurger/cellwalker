import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getZoomControls,
  NO_ZOOM,
  setZoomControls,
  subscribeZoomControls,
} from "./zoom-controls-state.js";

const controls = {
  percent: 150,
  canZoom: true,
  zoomIn: () => {},
  zoomOut: () => {},
  fit: () => {},
};

afterEach(() => setZoomControls(NO_ZOOM));

describe("zoom controls", () => {
  it("cannot zoom until a canvas publishes", () => {
    expect(getZoomControls().canZoom).toBe(false);
    setZoomControls(controls);
    expect(getZoomControls()).toBe(controls);
  });

  it("notifies only when something changed", () => {
    setZoomControls(controls);
    const listener = vi.fn();
    const stop = subscribeZoomControls(listener);
    setZoomControls({ ...controls });
    expect(listener).not.toHaveBeenCalled();
    setZoomControls({ ...controls, percent: 200 });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });
});
