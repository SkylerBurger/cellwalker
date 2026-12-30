import type { Camera, Point, Viewport } from "@panelwalker/geometry";
import { describe, expect, test } from "vitest";
import {
  MAX_ZOOM_FACTOR,
  clampZoom,
  fitArea,
  isAtFit,
  panByScreen,
  wheelZoomFactor,
  zoomAtScreen,
  zoomFactor,
} from "./zoom.js";

const viewport: Viewport = { width: 400, height: 300 };
// Panel 1 x 0.5 view units, padded: width-limited, so the vertical axis has slack.
const fit: Camera = { center: [0.5, 0.5], zoom: 300 };

function toView(c: Camera, s: Point): Point {
  return [
    c.center[0] + (s[0] - viewport.width / 2) / c.zoom,
    c.center[1] + (s[1] - viewport.height / 2) / c.zoom,
  ];
}

describe("fitArea", () => {
  test("is the whole viewport at the fit zoom, including slack", () => {
    const a = fitArea(fit, viewport);
    expect(a.w).toBeCloseTo(400 / 300);
    expect(a.h).toBeCloseTo(1);
    expect(a.x + a.w / 2).toBeCloseTo(0.5);
    expect(a.y + a.h / 2).toBeCloseTo(0.5);
  });
});

describe("zoomAtScreen", () => {
  test("keeps the point under the anchor fixed", () => {
    const anchor: Point = [320, 80];
    const start = zoomAtScreen(fit, fit, viewport, 2, [200, 150]);
    const before = toView(start, anchor);
    const after = toView(
      zoomAtScreen(start, fit, viewport, 1.5, anchor),
      anchor,
    );
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
    expect(zoomFactor(start, fit)).toBeCloseTo(2);
  });

  test("never zooms out past fit", () => {
    const zoomed = zoomAtScreen(fit, fit, viewport, 3, [100, 100]);
    const out = zoomAtScreen(zoomed, fit, viewport, 0.01, [100, 100]);
    expect(out).toEqual(fit);
  });

  test("caps at MAX_ZOOM_FACTOR", () => {
    const c = zoomAtScreen(fit, fit, viewport, 100, [10, 10]);
    expect(c.zoom).toBeCloseTo(fit.zoom * MAX_ZOOM_FACTOR);
    const again = zoomAtScreen(c, fit, viewport, 2, [10, 10]);
    expect(again.zoom).toBeCloseTo(c.zoom);
  });

  test("snaps to exactly the fit camera near fit", () => {
    const zoomed = zoomAtScreen(fit, fit, viewport, 2, [380, 20]);
    const back = zoomAtScreen(zoomed, fit, viewport, 0.5 + 1e-9, [50, 250]);
    expect(back).toEqual(fit);
    expect(isAtFit(back, fit)).toBe(true);
    expect(isAtFit(zoomed, fit)).toBe(false);
  });

  test("many small steps from fit still zoom in", () => {
    let c = fit;
    for (let i = 0; i < 100; i++) {
      c = zoomAtScreen(c, fit, viewport, 1.005, [200, 150]);
    }
    expect(zoomFactor(c, fit)).toBeCloseTo(1.005 ** 100);
    expect(isAtFit(c, fit)).toBe(false);
  });

  test("invalid factor returns the clamped camera", () => {
    const zoomed = zoomAtScreen(fit, fit, viewport, 2, [200, 150]);
    for (const f of [NaN, Infinity, 0, -1]) {
      expect(zoomAtScreen(zoomed, fit, viewport, f, [10, 10])).toEqual(zoomed);
    }
  });

  test("keeps the view inside the fit area", () => {
    const c = zoomAtScreen(fit, fit, viewport, 2, [0, 0]);
    const a = fitArea(fit, viewport);
    expect(c.center[0] - 400 / c.zoom / 2).toBeGreaterThanOrEqual(a.x - 1e-9);
    expect(c.center[1] - 300 / c.zoom / 2).toBeGreaterThanOrEqual(a.y - 1e-9);
  });
});

describe("clampZoom", () => {
  test("raises sub-fit zoom to fit and clamps an out-of-range center", () => {
    expect(clampZoom({ center: [9, 9], zoom: 10 }, fit, viewport)).toEqual(fit);
    const c = clampZoom({ center: [9, -9], zoom: 600 }, fit, viewport);
    const a = fitArea(fit, viewport);
    expect(c.center[0]).toBeCloseTo(a.x + a.w - 400 / 600 / 2);
    expect(c.center[1]).toBeCloseTo(a.y + 300 / 600 / 2);
  });
});

describe("panByScreen", () => {
  const zoomed: Camera = { center: [0.5, 0.5], zoom: 600 };
  const a = fitArea(fit, viewport);

  test("content follows the finger", () => {
    const c = panByScreen(zoomed, fit, viewport, 60, -30);
    expect(c.center[0]).toBeCloseTo(0.5 - 0.1);
    expect(c.center[1]).toBeCloseTo(0.5 + 0.05);
  });

  test("stops at each edge of the fit area", () => {
    const hw = 400 / 600 / 2;
    const hh = 300 / 600 / 2;
    expect(panByScreen(zoomed, fit, viewport, 1e6, 0).center[0]).toBeCloseTo(
      a.x + hw,
    );
    expect(panByScreen(zoomed, fit, viewport, -1e6, 0).center[0]).toBeCloseTo(
      a.x + a.w - hw,
    );
    expect(panByScreen(zoomed, fit, viewport, 0, 1e6).center[1]).toBeCloseTo(
      a.y + hh,
    );
    expect(panByScreen(zoomed, fit, viewport, 0, -1e6).center[1]).toBeCloseTo(
      a.y + a.h - hh,
    );
  });

  test("non-finite deltas leave the camera clamped", () => {
    expect(panByScreen(zoomed, fit, viewport, NaN, 0)).toEqual(zoomed);
  });

  test("is direction-agnostic (same math for an RTL page)", () => {
    // Right-to-left reading only changes step order; the fit camera is
    // all that matters, and dragging right still moves the center left.
    const rtlFit: Camera = { center: [-0.5, 0.5], zoom: 300 };
    const c = panByScreen(
      { center: [-0.5, 0.5], zoom: 600 },
      rtlFit,
      viewport,
      60,
      0,
    );
    expect(c.center[0]).toBeCloseTo(-0.6);
  });
});

describe("wheelZoomFactor", () => {
  test("up zooms in, down zooms out, and they cancel", () => {
    expect(wheelZoomFactor(-10, 0)).toBeGreaterThan(1);
    expect(wheelZoomFactor(10, 0)).toBeLessThan(1);
    expect(wheelZoomFactor(-10, 0) * wheelZoomFactor(10, 0)).toBeCloseTo(1);
    expect(wheelZoomFactor(0, 0)).toBe(1);
  });

  test("normalizes line and page modes to pixels", () => {
    expect(wheelZoomFactor(1, 1)).toBeCloseTo(wheelZoomFactor(16, 0));
    expect(wheelZoomFactor(0.01, 2)).toBeCloseTo(wheelZoomFactor(4, 0));
  });

  test("is capped per event and ignores non-finite deltas", () => {
    expect(wheelZoomFactor(-1e6, 0)).toBeCloseTo(Math.exp(0.25));
    expect(wheelZoomFactor(1e6, 0)).toBeCloseTo(Math.exp(-0.25));
    expect(wheelZoomFactor(NaN, 0)).toBe(1);
  });
});
