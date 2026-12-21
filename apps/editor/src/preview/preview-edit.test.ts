import { describe, expect, it } from "vitest";
import type { Shape } from "@cellwalker/format";
import type { Point } from "@cellwalker/geometry";
import type { ViewTransform } from "@cellwalker/player";
import { makeDoc, rect, square, view } from "../model/test-helpers.js";
import {
  commitPreviewDrag,
  hitPreviewHandle,
  previewHandles,
  previewOutline,
  startPreviewDrag,
  updatePreviewDrag,
} from "./preview-edit.js";

/** Screen = offset + zoom * view. */
function fake(zoom: number, ox = 10, oy = 20): ViewTransform {
  return {
    zoom,
    viewToScreen: (p) => [ox + zoom * p[0], oy + zoom * p[1]],
    screenToView: (p) => [(p[0] - ox) / zoom, (p[1] - oy) / zoom],
  };
}

const W = 1;
const tri: Shape = {
  type: "polygon",
  points: [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.5, 0.8],
  ],
};
const T = fake(100);

describe("previewHandles and previewOutline", () => {
  it("maps polygon vertices through the transform", () => {
    expect(previewHandles(tri, T)).toEqual([
      { kind: "vertex", index: 0, screen: [30, 40] },
      { kind: "vertex", index: 1, screen: [90, 40] },
      { kind: "vertex", index: 2, screen: [60, 100] },
    ]);
  });

  it("has no handles for rect or full yet", () => {
    expect(previewHandles({ type: "rect", x: 0, y: 0, w: 1, h: 1 }, T)).toEqual(
      [],
    );
    expect(previewHandles({ type: "full" }, T)).toEqual([]);
  });

  it("outlines polygon, rect and full", () => {
    expect(previewOutline(tri, T)).toEqual([
      [30, 40],
      [90, 40],
      [60, 100],
    ]);
    expect(
      previewOutline({ type: "rect", x: 0.1, y: 0.2, w: 0.5, h: 0.25 }, T),
    ).toEqual([
      [20, 40],
      [70, 40],
      [70, 65],
      [20, 65],
    ]);
    expect(previewOutline({ type: "full" }, T)).toBeNull();
  });
});

describe("hitPreviewHandle", () => {
  const handles = previewHandles(tri, T);

  it("hits within the radius and misses outside", () => {
    expect(hitPreviewHandle(handles, [33, 42], 8)?.index).toBe(0);
    expect(hitPreviewHandle(handles, [45, 60], 8)).toBeNull();
  });

  it("uses a radius in screen px, independent of zoom", () => {
    for (const zoom of [50, 400]) {
      const hs = previewHandles(tri, fake(zoom));
      const [x, y] = hs[0]!.screen;
      expect(hitPreviewHandle(hs, [x + 5, y], 8)?.index).toBe(0);
      expect(hitPreviewHandle(hs, [x + 9, y], 8)).toBeNull();
    }
  });

  it("picks the nearest handle, and the lowest index on a tie", () => {
    const hs = [
      { kind: "vertex" as const, index: 0, screen: [0, 0] as Point },
      { kind: "vertex" as const, index: 1, screen: [10, 0] as Point },
    ];
    expect(hitPreviewHandle(hs, [7, 0], 20)?.index).toBe(1);
    expect(hitPreviewHandle(hs, [5, 0], 20)?.index).toBe(0);
  });
});

describe("preview drag", () => {
  const handle = previewHandles(tri, T)[2]!; // screen [60, 100]

  it("is a no-op below the threshold and commits nothing", () => {
    const doc = makeDoc([square("a")], [view(["a"], [{ shape: tri }])]);
    let d = startPreviewDrag(tri, handle, [62, 101]);
    d = updatePreviewDrag(d, [63, 102], T, W);
    expect(d.active).toBe(false);
    expect(d.shape).toBe(tri);
    expect(commitPreviewDrag(doc, 0, 0, d)).toBeNull();
  });

  it("keeps the grab offset so the vertex does not jump", () => {
    let d = startPreviewDrag(tri, handle, [62, 101]);
    d = updatePreviewDrag(d, [72, 91], T, W);
    expect(d.active).toBe(true);
    const pts = (d.shape as { points: Point[] }).points;
    expect(pts[2]![0]).toBeCloseTo(0.6);
    expect(pts[2]![1]).toBeCloseTo(0.7);
  });

  it("stays active after returning near the start", () => {
    let d = startPreviewDrag(tri, handle, [60, 100]);
    d = updatePreviewDrag(d, [70, 100], T, W);
    d = updatePreviewDrag(d, [60, 100], T, W);
    expect(d.active).toBe(true);
  });

  it("clamps to the view", () => {
    let d = startPreviewDrag(tri, handle, [60, 100]);
    d = updatePreviewDrag(d, [900, 900], T, W);
    expect((d.shape as { points: Point[] }).points[2]).toEqual([1, 1]);
  });

  it("stops short of self-intersection", () => {
    const quad: Shape = {
      type: "polygon",
      points: [
        [0.2, 0.2],
        [0.8, 0.2],
        [0.8, 0.8],
        [0.2, 0.8],
      ],
    };
    const h = previewHandles(quad, T)[2]!;
    let d = startPreviewDrag(quad, h, h.screen);
    // Straight to (0.1, 0.5) would cross the left edge.
    d = updatePreviewDrag(d, [20, 70], T, W);
    const p = (d.shape as { points: Point[] }).points[2]!;
    expect(p[0]).toBeGreaterThan(0.2);
    expect(p).not.toEqual([0.8, 0.8]);
  });

  it("commits the moved vertex and leaves other cells alone", () => {
    const other = rect(0, 0, 0.5, 0.5);
    const doc = makeDoc([square("a")], [view(["a"], [other, { shape: tri }])]);
    let d = startPreviewDrag(tri, handle, [60, 100]);
    d = updatePreviewDrag(d, [70, 90], T, W);
    const result = commitPreviewDrag(doc, 0, 1, d)!;
    const cells = result.walkthrough.views[0]!.cells;
    expect(cells[0]).toBe(doc.views[0]!.cells[0]);
    const pts = (cells[1]!.shape as { points: Point[] }).points;
    expect(pts[0]).toEqual([0.2, 0.2]);
    expect(pts[1]).toEqual([0.8, 0.2]);
    expect(pts[2]![0]).toBeCloseTo(0.6);
    expect(pts[2]![1]).toBeCloseTo(0.7);
    expect(result.removedCells).toBe(0);
  });

  it("commits null when the drag ends where it began", () => {
    const doc = makeDoc([square("a")], [view(["a"], [{ shape: tri }])]);
    let d = startPreviewDrag(tri, handle, [60, 100]);
    d = updatePreviewDrag(d, [80, 100], T, W);
    d = updatePreviewDrag(d, [60, 100], T, W);
    expect(commitPreviewDrag(doc, 0, 0, d)).toBeNull();
  });
});
