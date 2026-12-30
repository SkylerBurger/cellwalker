import { describe, expect, it } from "vitest";
import type { Camera, Viewport } from "@panelwalker/geometry";
import {
  MAX_WHEEL_EXPONENT,
  MAX_ZOOM_RATIO,
  MIN_VISIBLE_PX,
  MIN_ZOOM_RATIO,
  constrainCamera,
  normalizeWheel,
  panByScreen,
  panCamera,
  screenToView,
  viewToScreen,
  wheelZoomFactor,
  zoomAtScreenPoint,
  zoomLimits,
  zoomPercent,
} from "./camera.js";

const viewport: Viewport = { width: 800, height: 600 };
const content = { x: 0, y: 0, w: 1.5, h: 1 };
const fitZoom = 500;
const limits = zoomLimits(fitZoom);
const camera: Camera = { center: [0.75, 0.5], zoom: fitZoom };

describe("conversion", () => {
  it("maps the viewport centre to the camera centre", () => {
    expect(screenToView(camera, viewport, [400, 300])).toEqual([0.75, 0.5]);
  });

  it("round trips", () => {
    const cam: Camera = { center: [0.3, 0.9], zoom: 123.4 };
    for (const p of [
      [0, 0],
      [799, 12],
      [250.5, 480.25],
    ] as const) {
      const back = viewToScreen(cam, viewport, screenToView(cam, viewport, p));
      expect(back[0]).toBeCloseTo(p[0], 9);
      expect(back[1]).toBeCloseTo(p[1], 9);
    }
  });
});

describe("limits", () => {
  it("are relative to the fit zoom", () => {
    expect(limits).toEqual({
      min: fitZoom * MIN_ZOOM_RATIO,
      max: fitZoom * MAX_ZOOM_RATIO,
    });
  });
});

describe("panning", () => {
  it("moves the content with the drag", () => {
    const moved = panByScreen(camera, 50, -25);
    // The point that was under (400, 300) is now under (450, 275).
    const p = screenToView(camera, viewport, [400, 300]);
    const s = viewToScreen(moved, viewport, p);
    expect(s[0]).toBeCloseTo(450);
    expect(s[1]).toBeCloseTo(275);
  });

  it("cannot lose the content off screen", () => {
    const far = panCamera(camera, viewport, content, limits, -1e6, 1e6);
    const topLeft = viewToScreen(far, viewport, [content.x, content.y]);
    const bottomRight = viewToScreen(far, viewport, [
      content.x + content.w,
      content.y + content.h,
    ]);
    // Content moved far left/down: its right edge keeps a margin on screen,
    // and its top edge keeps a margin above the bottom.
    expect(bottomRight[0]).toBeGreaterThanOrEqual(MIN_VISIBLE_PX - 1e-6);
    expect(topLeft[1]).toBeLessThanOrEqual(
      viewport.height - MIN_VISIBLE_PX + 1e-6,
    );
    const farOther = panCamera(camera, viewport, content, limits, 1e6, -1e6);
    expect(
      viewToScreen(farOther, viewport, [content.x, 0])[0],
    ).toBeLessThanOrEqual(viewport.width - MIN_VISIBLE_PX + 1e-6);
    expect(
      viewToScreen(farOther, viewport, [0, content.y + content.h])[1],
    ).toBeGreaterThanOrEqual(MIN_VISIBLE_PX - 1e-6);
  });

  it("allows free panning while the content is on screen", () => {
    const moved = panCamera(camera, viewport, content, limits, 10, 10);
    expect(moved).toEqual(panByScreen(camera, 10, 10));
  });

  it("keeps small content entirely visible at least", () => {
    const tiny = { x: 0, y: 0, w: 0.01, h: 0.01 };
    const c = constrainCamera(
      { center: [1e6, 1e6], zoom: fitZoom },
      viewport,
      tiny,
      limits,
    );
    const s = viewToScreen(c, viewport, [0, 0]);
    expect(s[0]).toBeLessThanOrEqual(viewport.width);
    expect(s[1]).toBeLessThanOrEqual(viewport.height);
  });
});

describe("zoomAtScreenPoint", () => {
  const at = [200, 450] as const;

  it("keeps the view point under the cursor fixed", () => {
    const before = screenToView(camera, viewport, at);
    for (const factor of [1.3, 0.8, 2.5]) {
      const zoomed = zoomAtScreenPoint(
        camera,
        viewport,
        content,
        limits,
        factor,
        at,
      );
      expect(zoomed.zoom).toBeCloseTo(camera.zoom * factor);
      const after = screenToView(zoomed, viewport, at);
      expect(after[0]).toBeCloseTo(before[0], 9);
      expect(after[1]).toBeCloseTo(before[1], 9);
    }
  });

  it("stops at the limits and still keeps the anchor", () => {
    const before = screenToView(camera, viewport, at);
    const max = zoomAtScreenPoint(camera, viewport, content, limits, 1e9, at);
    expect(max.zoom).toBe(limits.max);
    const afterMax = screenToView(max, viewport, at);
    expect(afterMax[0]).toBeCloseTo(before[0], 6);
    expect(afterMax[1]).toBeCloseTo(before[1], 6);

    const min = zoomAtScreenPoint(camera, viewport, content, limits, 1e-9, at);
    expect(min.zoom).toBe(limits.min);
    const afterMin = screenToView(min, viewport, at);
    expect(afterMin[0]).toBeCloseTo(before[0], 6);
    expect(afterMin[1]).toBeCloseTo(before[1], 6);
  });

  it("zooming past the limit again changes nothing", () => {
    const max = zoomAtScreenPoint(camera, viewport, content, limits, 1e9, at);
    const again = zoomAtScreenPoint(max, viewport, content, limits, 2, at);
    expect(again.zoom).toBe(max.zoom);
    expect(again.center[0]).toBeCloseTo(max.center[0], 9);
    expect(again.center[1]).toBeCloseTo(max.center[1], 9);
  });

  it("ignores a bad factor", () => {
    for (const f of [0, -1, NaN, Infinity]) {
      expect(zoomAtScreenPoint(camera, viewport, content, limits, f, at)).toBe(
        camera,
      );
    }
  });
});

describe("zoomPercent", () => {
  it("is 100 at the fit zoom", () => {
    expect(zoomPercent(fitZoom, fitZoom)).toBe(100);
    expect(zoomPercent(fitZoom * 2, fitZoom)).toBe(200);
    expect(zoomPercent(1, 0)).toBe(100);
  });
});

describe("wheel", () => {
  const page = { width: 800, height: 600 };

  it("normalises pixels, lines and pages", () => {
    expect(
      normalizeWheel({ deltaX: 3, deltaY: 4, deltaMode: 0 }, page),
    ).toEqual({ dx: 3, dy: 4 });
    expect(
      normalizeWheel({ deltaX: 1, deltaY: 3, deltaMode: 1 }, page),
    ).toEqual({ dx: 16, dy: 48 });
    expect(
      normalizeWheel({ deltaX: 1, deltaY: 1, deltaMode: 2 }, page),
    ).toEqual({ dx: 800, dy: 600 });
  });

  it("zooms exponentially, so in and out cancel", () => {
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(10) * wheelZoomFactor(-10)).toBeCloseTo(1, 12);
    expect(wheelZoomFactor(-5)).toBeGreaterThan(1);
    expect(wheelZoomFactor(5)).toBeLessThan(1);
  });

  it("caps one event", () => {
    const cap = Math.exp(MAX_WHEEL_EXPONENT);
    expect(wheelZoomFactor(-1e6)).toBeCloseTo(cap, 12);
    expect(wheelZoomFactor(1e6)).toBeCloseTo(1 / cap, 12);
    expect(wheelZoomFactor(NaN)).toBe(1);
  });
});
