import { describe, expect, it } from "vitest";
import type { Shape } from "@panelwalker/format";
import { fitBounds, screenToView, viewToScreen } from "@panelwalker/geometry";
import { MIN_VISIBLE_PX } from "../canvas/camera.js";
import {
  cameraOf,
  constrainEditCamera,
  maxEditZoom,
  panEditCamera,
  zoomEditCamera,
} from "./preview-camera.js";

const viewport = { width: 1000, height: 500 };
// The player's padding: 4% of the shorter side, on both sides.
const PAD = 20;
const box = (x: number, y: number, w: number, h: number) => ({
  shape: { type: "rect", x, y, w, h } as Shape,
  viewWidth: 0.7,
});
const cell = box(0.1, 0.1, 0.3, 0.2);
describe("cameraOf", () => {
  it("recovers the camera behind a transform", () => {
    const camera = { center: [0.3, 0.6] as [number, number], zoom: 700 };
    const got = cameraOf(
      {
        zoom: camera.zoom,
        viewToScreen: (p) => viewToScreen(camera, viewport, p),
        screenToView: (p) => screenToView(camera, viewport, p),
      },
      viewport,
    );
    expect(got).toEqual(camera);
  });
});

type Edited = Parameters<typeof constrainEditCamera>[2];
const fitOf = (target: Edited) => {
  const { x, y, w, h } = target.shape as Extract<Shape, { type: "rect" }>;
  return fitBounds({ x, y, w, h }, viewport, PAD);
};
/** The zoom after zooming from the cell's framing by a huge factor. */
const furthest = (target: Edited, factor: number) =>
  zoomEditCamera(fitOf(target), viewport, target, factor, [500, 250]).zoom;

describe("zoom limits", () => {
  it("stops zooming out when the whole view fits", () => {
    // The page is 1 unit tall, and height is the tight side here.
    expect(furthest(cell, 1e-9)).toBe(500 - 2 * PAD);
  });

  it("zooms in as far as the canvas, or as reading if that is further", () => {
    expect(furthest(box(0, 0, 0.7, 1), 1e9)).toBe(460 * 20);
    const tiny = box(0.3, 0.3, 0.01, 0.02);
    expect(furthest(tiny, 1e9)).toBeCloseTo((460 / 0.02) * 5, 6);
  });

  it("reaches the framing of a cell outside the view", () => {
    const tall = box(0, -0.5, 0.7, 2);
    expect(fitOf(tall).zoom).toBe(230);
    expect(furthest(tall, 1e-9)).toBe(230);
    expect(panEditCamera(fitOf(tall), viewport, tall, 0, 0)).toEqual(
      fitOf(tall),
    );
  });

  it("keeps a zoom that an edit has put past the limit", () => {
    const small = box(0.3, 0.3, 0.02, 0.02);
    const zoom = furthest(small, 1e9);
    const camera = { center: [0.31, 0.31] as [number, number], zoom };
    const grown = box(0.3, 0.3, 0.02, 0.024);
    const at: [number, number] = [500, 250];
    expect(panEditCamera(camera, viewport, grown, 5, 5).zoom).toBe(zoom);
    expect(zoomEditCamera(camera, viewport, grown, 2, at).zoom).toBe(zoom);
    expect(zoomEditCamera(camera, viewport, grown, 0.5, at).zoom).toBe(
      zoom / 2,
    );
  });
});

describe("maxEditZoom", () => {
  it.each([
    ["an ordinary cell", cell],
    ["a small cell", box(0.1, 0.1, 0.05, 0.05)],
    ["a tiny cell", box(0.1, 0.1, 0.01, 0.01)],
  ])("is where zooming in stops for %s", (_, target) => {
    const { zoom } = fitOf(target);
    const max = maxEditZoom(zoom, viewport, target);
    expect(max).toBeCloseTo(furthest(target, 1e9), 6);
    // So there is always room for the magnifier at the cell's own framing.
    expect(max).toBeGreaterThan(zoom * 2);
  });
});

describe("constrainEditCamera", () => {
  const constrain = (zoom: number, center: [number, number]) =>
    constrainEditCamera({ center, zoom }, viewport, cell);

  it("leaves a cell's normal framing alone, wherever it is", () => {
    for (const target of [
      cell,
      box(0, 0, 0.7, 1),
      box(0.69, 0.98, 0.01, 0.02),
      box(-3, -3, 1, 1),
    ]) {
      const fit = fitOf(target);
      expect(constrainEditCamera(fit, viewport, target)).toEqual(fit);
    }
  });

  it("pans past the cell, but keeps some of the page on screen", () => {
    expect(constrain(600, [0.65, 0.95]).center).toEqual([0.65, 0.95]);
    const camera = constrain(600, [-50, 50]);
    const [left] = viewToScreen(camera, viewport, [0, 0]);
    const [, bottom] = viewToScreen(camera, viewport, [0, 1]);
    expect(left).toBeCloseTo(viewport.width - MIN_VISIBLE_PX, 6);
    expect(bottom).toBeCloseTo(MIN_VISIBLE_PX, 6);
  });
});

describe("panEditCamera and zoomEditCamera", () => {
  const camera = { center: [0.35, 0.5] as [number, number], zoom: 1000 };

  it("pans by screen pixels", () => {
    const { center, zoom } = panEditCamera(camera, viewport, cell, 100, -50);
    expect(center[0]).toBeCloseTo(0.25, 9);
    expect(center[1]).toBeCloseTo(0.55, 9);
    expect(zoom).toBe(1000);
  });

  it("keeps the point under the pointer there, even at the limit", () => {
    const at: [number, number] = [620, 180];
    const before = screenToView(camera, viewport, at);
    for (const factor of [1.5, 0.8, 1e-3]) {
      const next = zoomEditCamera(camera, viewport, cell, factor, at);
      const after = screenToView(next, viewport, at);
      expect(after[0]).toBeCloseTo(before[0], 9);
      expect(after[1]).toBeCloseTo(before[1], 9);
    }
  });
});
