import { describe, expect, it } from "vitest";
import { viewToScreen, zoomLimits } from "./camera.js";
import {
  FIT_PADDING,
  fitCamera,
  freeCenter,
  resizedCamera,
  shouldRefit,
  heldCamera,
  onlyStripChanged,
} from "./fit.js";

const content = { x: 0, y: 0, w: 1.5, h: 1 };

describe("fitCamera", () => {
  it("fits with padding", () => {
    const cam = fitCamera(content, { width: 800, height: 600 })!;
    expect(cam.center).toEqual([0.75, 0.5]);
    expect(cam.zoom).toBeCloseTo(Math.min(752 / 1.5, 552));
    expect(FIT_PADDING).toBe(24);
  });

  it("returns null when there is no room or nothing to fit", () => {
    expect(fitCamera(content, { width: 0, height: 600 })).toBeNull();
    expect(fitCamera(content, { width: 800, height: 0 })).toBeNull();
    expect(fitCamera(content, { width: NaN, height: 600 })).toBeNull();
    expect(
      fitCamera({ x: 0, y: 0, w: 0, h: 0 }, { width: 10, height: 10 }),
    ).toBeNull();
  });

  it("copes with a tiny container", () => {
    const cam = fitCamera(content, { width: 20, height: 20 })!;
    expect(cam.zoom).toBeGreaterThan(0);
  });

  it("fits below what covers the top", () => {
    const viewport = { width: 2000, height: 600 };
    const cam = fitCamera(content, viewport, { top: 60 })!;
    // As tall as the free 540px allow, with the padding above and below.
    expect(viewToScreen(cam, viewport, [0, 0])[1]).toBeCloseTo(60 + 24);
    expect(viewToScreen(cam, viewport, [0, 1])[1]).toBeCloseTo(600 - 24);
    expect(cam.center[0]).toBe(0.75);
  });

  it("centers wide content in the space below", () => {
    const viewport = { width: 400, height: 600 };
    const cam = fitCamera(content, viewport, { top: 60 })!;
    expect(cam.zoom).toBeCloseTo(352 / 1.5);
    expect(viewToScreen(cam, viewport, [0, 0.5])[1]).toBeCloseTo(330);
  });

  it("leaves extra space at the sides of wide content", () => {
    const viewport = { width: 400, height: 600 };
    const cam = fitCamera(content, viewport, { side: 12 })!;
    expect(viewToScreen(cam, viewport, [0, 0])[0]).toBeCloseTo(24 + 12);
    expect(viewToScreen(cam, viewport, [1.5, 0])[0]).toBeCloseTo(400 - 36);
  });

  it("copes with an inset taller than the viewport", () => {
    const cam = fitCamera(content, { width: 80, height: 40 }, { top: 60 })!;
    expect(cam.zoom).toBeGreaterThan(0);
  });
});

describe("shouldRefit", () => {
  const book = {};
  const view = {};
  const key = { book, viewIndex: 2, view, layoutKey: "ltr|a:1x1" };

  it("fits the first time", () => {
    expect(shouldRefit(null, key)).toBe(true);
  });

  it("refits for another book, view or layout", () => {
    expect(shouldRefit(key, { ...key, book: {} })).toBe(true);
    expect(shouldRefit(key, { ...key, viewIndex: 3, view: {} })).toBe(true);
    expect(shouldRefit(key, { ...key, layoutKey: "rtl|a:1x1" })).toBe(true);
  });

  it("does not refit when nothing relevant changed (cell edits)", () => {
    expect(shouldRefit(key, { ...key })).toBe(false);
    expect(shouldRefit(key, { ...key, view: {} })).toBe(false);
  });

  it("does not refit when the view only moved", () => {
    expect(shouldRefit(key, { ...key, viewIndex: 1 })).toBe(false);
  });
});

describe("resizedCamera", () => {
  const vp = { width: 800, height: 600 };
  const fit = fitCamera(content, vp)!;

  it("stays fitted when the user has not moved the camera", () => {
    expect(
      resizedCamera({ center: [9, 9], zoom: 1 }, true, fit, vp, content),
    ).toBe(fit);
  });

  it("keeps centre and zoom otherwise", () => {
    const moved = { center: [0.6, 0.4] as const, zoom: fit.zoom * 2 };
    const out = resizedCamera(moved, false, fit, vp, content);
    expect(out.center[0]).toBeCloseTo(0.6);
    expect(out.center[1]).toBeCloseTo(0.4);
    expect(out.zoom).toBe(moved.zoom);
  });

  it("keeps the zoom within the new limits", () => {
    const out = resizedCamera(
      { center: [0.75, 0.5], zoom: 1e9 },
      false,
      fit,
      vp,
      content,
    );
    expect(out.zoom).toBe(zoomLimits(fit.zoom).max);
  });
});

describe("freeCenter", () => {
  const viewport = { width: 800, height: 600 };

  it("is the middle of the viewport when nothing covers it", () => {
    expect(freeCenter(viewport, 0)).toEqual([400, 300]);
  });

  it("is the middle of the area below what covers the top", () => {
    expect(freeCenter(viewport, 50)).toEqual([400, 325]);
  });

  it("stays put as the fitted content is zoomed around it", () => {
    const content = { x: 0, y: 0, w: 1, h: 1 };
    const fit = fitCamera(content, viewport, { top: 50 })!;
    const [, y] = freeCenter(viewport, 50);
    expect(fit.center[1] + (y - viewport.height / 2) / fit.zoom).toBeCloseTo(
      0.5,
    );
  });

  it("takes no more than half of the viewport for the top", () => {
    expect(freeCenter(viewport, 1000)).toEqual([400, 450]);
  });
});

describe("onlyStripChanged", () => {
  const box = { top: 49, width: 300, height: 851, strip: 49 };

  it("is true when a row of the strip comes or goes", () => {
    const taller = { top: 98, width: 300, height: 802, strip: 98 };
    expect(onlyStripChanged(box, taller)).toBe(true);
    expect(onlyStripChanged(taller, box)).toBe(true);
  });

  it("is false for a banner, with a strip or without", () => {
    const pushed = { ...box, top: 103, height: 797 };
    expect(onlyStripChanged(box, pushed)).toBe(false);
    expect(
      onlyStripChanged({ ...box, strip: 0 }, { ...pushed, strip: 0 }),
    ).toBe(false);
  });

  it("is false when the window or a panel changed as well", () => {
    const taller = { top: 98, width: 300, height: 802, strip: 98 };
    expect(onlyStripChanged(box, { ...taller, width: 250 })).toBe(false);
    expect(onlyStripChanged(box, { ...taller, height: 700 })).toBe(false);
  });
});

describe("heldCamera", () => {
  it("keeps the page still in the window when the canvas's top moves", () => {
    const camera = { center: [0.4, 0.5] as [number, number], zoom: 800 };
    const before = { top: 49, width: 300, height: 851, strip: 49 };
    const after = { top: 98, width: 300, height: 802, strip: 98 };
    const windowY = (cam: typeof camera, box: typeof before) =>
      box.top + viewToScreen(cam, box, [0, 0.2])[1];
    const held = heldCamera(camera, before, after) as typeof camera;
    expect(windowY(held, after)).toBeCloseTo(windowY(camera, before));
    expect(heldCamera(held, after, before).center[1]).toBeCloseTo(0.5);
  });
});
