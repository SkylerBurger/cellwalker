import { describe, expect, it } from "vitest";
import type { Shape } from "@cellwalker/format";
import { fitBounds, screenToView, viewToScreen } from "@cellwalker/geometry";
import { MIN_VISIBLE_PX } from "../canvas/camera.js";
import {
  cameraOf,
  constrainEditCamera,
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
const constrain = (
  zoom: number,
  center: [number, number] = [0.35, 0.5],
  target = cell,
) => constrainEditCamera({ center, zoom }, viewport, target);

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

describe("constrainEditCamera", () => {
  it("stops zooming out when the whole view fits", () => {
    // The page is 1 unit tall, and height is the tight side here.
    expect(constrain(1).zoom).toBe(500 - 2 * PAD);
    expect(constrain(600).zoom).toBe(600);
  });

  it("leaves a cell's normal framing alone, even for the whole page", () => {
    for (const target of [
      cell,
      box(0, 0, 0.7, 1),
      box(0.69, 0.98, 0.01, 0.02),
    ]) {
      const { x, y, w, h } = target.shape as Extract<Shape, { type: "rect" }>;
      const fit = fitBounds({ x, y, w, h }, viewport, PAD);
      expect(constrainEditCamera(fit, viewport, target)).toEqual(fit);
    }
  });

  it("zooms in as far as the canvas, or as reading if that is further", () => {
    const page = box(0, 0, 0.7, 1);
    expect(constrain(1e9, [0.35, 0.5], page).zoom).toBe(460 * 20);
    const tiny = box(0.3, 0.3, 0.01, 0.02);
    expect(constrain(1e9, [0.3, 0.3], tiny).zoom).toBeCloseTo(
      (460 / 0.02) * 5,
      6,
    );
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
