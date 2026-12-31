import { describe, expect, it } from "vitest";
import type { Shape } from "@panelwalker/format";
import type { Point } from "@panelwalker/geometry";
import type { ViewTransform } from "@panelwalker/player";
import { MIN_BOX_PX } from "../canvas/tools.js";
import { makeDoc, rect, square, view } from "../model/test-helpers.js";
import {
  commitPreviewDrag,
  hitPreviewHandle,
  previewHandles,
  type PreviewHandle,
  previewOutline,
  startPreviewAlt,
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

const vertexIndex = (h: PreviewHandle | null) =>
  h?.kind === "vertex" ? h.index : undefined;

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

  it("has no handles for full", () => {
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
    expect(vertexIndex(hitPreviewHandle(handles, [33, 42], 8))).toBe(0);
    expect(hitPreviewHandle(handles, [45, 60], 8)).toBeNull();
  });

  it("uses a radius in screen px, independent of zoom", () => {
    for (const zoom of [50, 400]) {
      const hs = previewHandles(tri, fake(zoom));
      const [x, y] = hs[0]!.screen;
      expect(vertexIndex(hitPreviewHandle(hs, [x + 5, y], 8))).toBe(0);
      expect(hitPreviewHandle(hs, [x + 9, y], 8)).toBeNull();
    }
  });

  it("picks the nearest handle, and the lowest index on a tie", () => {
    const hs = [
      { kind: "vertex" as const, index: 0, screen: [0, 0] as Point },
      { kind: "vertex" as const, index: 1, screen: [10, 0] as Point },
    ];
    expect(vertexIndex(hitPreviewHandle(hs, [7, 0], 20))).toBe(1);
    expect(vertexIndex(hitPreviewHandle(hs, [5, 0], 20))).toBe(0);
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

  describe("with Shift", () => {
    it("holds a vertex where it is, then moves it one way", () => {
      let d = startPreviewDrag(tri, handle, [60, 100]);
      d = updatePreviewDrag(d, [70, 90], T, W);
      const at = (d.shape as { points: Point[] }).points[2]!;
      // Shift goes down without the pointer moving.
      d = updatePreviewDrag(d, [70, 90], T, W, true);
      expect((d.shape as { points: Point[] }).points[2]).toEqual(at);
      d = updatePreviewDrag(d, [80, 92], T, W, true);
      const p = (d.shape as { points: Point[] }).points[2]!;
      expect(p[0]).toBeGreaterThan(at[0]);
      expect(p[1]).toBe(at[1]);
    });

    it("lines up with the start when held from the start", () => {
      let d = startPreviewDrag(tri, handle, [62, 101]);
      d = updatePreviewDrag(d, [61, 101], T, W, true);
      expect(d.active).toBe(false);
      d = updatePreviewDrag(d, [61, 85], T, W, true);
      const p = (d.shape as { points: Point[] }).points[2]!;
      expect(p[0]).toBe((tri as { points: Point[] }).points[2]![0]);
    });

    it("follows the pointer again on release, without a move", () => {
      const free = updatePreviewDrag(
        startPreviewDrag(tri, handle, [60, 100]),
        [80, 90],
        T,
        W,
      );
      let d = startPreviewDrag(tri, handle, [60, 100]);
      d = updatePreviewDrag(d, [80, 90], T, W, true);
      expect(d.shape).not.toEqual(free.shape);
      d = updatePreviewDrag(d, [80, 90], T, W, false);
      expect(d.shape).toEqual(free.shape);
    });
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

describe("adding a vertex", () => {
  const doc = makeDoc(
    [square("p1")],
    [view(["p1"], [{ id: "a", shape: tri }, rect(0, 0, 0.1, 0.1)])],
  );
  const pointsOf = (shape: Shape | undefined) =>
    (shape as unknown as { points: Point[] }).points;
  const committed = (drag: ReturnType<typeof startPreviewDrag>) =>
    pointsOf(
      commitPreviewDrag(doc, 0, 0, drag)?.walkthrough.views[0]!.cells[0]!.shape,
    );

  it("adds on the outline with a click, as one edit", () => {
    // 3 px above the middle of the top edge.
    const d = startPreviewAlt(tri, [60, 37], T)!;
    expect(d.handle).toMatchObject({ kind: "vertex", index: 1 });
    expect(d.original).toBe(tri);
    const points = committed(d);
    expect(points).toHaveLength(4);
    expect(points[1]![0]).toBeCloseTo(0.5);
    expect(points[1]![1]).toBeCloseTo(0.2);
  });

  it("adds on the closing edge, after the last vertex", () => {
    const d = startPreviewAlt(tri, [45, 70], T)!;
    expect(d.handle).toMatchObject({ kind: "vertex", index: 3 });
    expect(committed(d)).toHaveLength(4);
  });

  it("drags the new vertex, without a jump", () => {
    const start = startPreviewAlt(tri, [60, 37], T)!;
    const points = committed(updatePreviewDrag(start, [60, 27], T, W));
    expect(points).toHaveLength(4);
    expect(points[1]![0]).toBeCloseTo(0.5);
    expect(points[1]![1]).toBeCloseTo(0.1);
  });

  it("keeps the new vertex when the drag returns to its start", () => {
    let d = startPreviewAlt(tri, [60, 40], T)!;
    d = updatePreviewDrag(d, [60, 20], T, W);
    d = updatePreviewDrag(d, [60, 40], T, W);
    expect(committed(d)).toHaveLength(4);
  });

  it("adds nothing far from the outline, near a vertex, or to a box's edge", () => {
    expect(startPreviewAlt(tri, [60, 60], T)).toBeNull();
    expect(startPreviewAlt(tri, [35, 40], T)).toBeNull();
    const box: Shape = { type: "rect", x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
    expect(startPreviewAlt(box, [60, 40], T)).toBeNull();
  });

  it("turns a box into a polygon at a corner, with a click or a drag", () => {
    const box: Shape = { type: "rect", x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    // 3 px off the bottom right corner, at [85, 95].
    const start = startPreviewAlt(box, [88, 95], T)!;
    expect(start.handle).toMatchObject({ kind: "vertex", index: 2 });
    expect(start.original).toBe(box);
    const corners = [
      [0.25, 0.25],
      [0.75, 0.25],
      [0.75, 0.75],
      [0.25, 0.75],
    ];
    expect(committed(start)).toEqual(corners);
    const points = committed(updatePreviewDrag(start, [98, 105], T, W));
    expect(points.toSpliced(2, 1)).toEqual(corners.toSpliced(2, 1));
    expect(points[2]![0]).toBeCloseTo(0.85);
    expect(points[2]![1]).toBeCloseTo(0.85);
  });

  it("reaches the same distance in screen px at any zoom", () => {
    const far = fake(1000);
    const [x, y] = far.viewToScreen([0.5, 0.2]);
    expect(startPreviewAlt(tri, [x, y - 9], far)).not.toBeNull();
    expect(startPreviewAlt(tri, [x, y - 11], far)).toBeNull();
  });
});

describe("rect handles", () => {
  // Screen box: x 30..70, y 40..80 at zoom 100 (offset 10, 20).
  const r: Shape = { type: "rect", x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
  const at = (shape: Shape, t: ViewTransform, name: string) =>
    previewHandles(shape, t).find(
      (h) => h.kind === "rect" && h.handle === name,
    )!;
  const rectOf = (shape: Shape) =>
    shape as { x: number; y: number; w: number; h: number };

  it("has 8 handles at the corners and edge midpoints", () => {
    const got = previewHandles(r, T).map((h) =>
      h.kind === "rect" ? [h.handle, h.screen] : null,
    );
    expect(got).toEqual([
      ["nw", [30, 40]],
      ["n", [50, 40]],
      ["ne", [70, 40]],
      ["e", [70, 60]],
      ["se", [70, 80]],
      ["s", [50, 80]],
      ["sw", [30, 80]],
      ["w", [30, 60]],
    ]);
  });

  it("hit-tests a rect handle", () => {
    const hit = hitPreviewHandle(previewHandles(r, T), [71, 79], 8);
    expect(hit).toMatchObject({ kind: "rect", handle: "se" });
  });

  it("resizes both axes from a corner", () => {
    const h = at(r, T, "se");
    let d = startPreviewDrag(r, h, h.screen);
    d = updatePreviewDrag(d, [90, 100], T, W);
    const s = rectOf(d.shape);
    expect(s.x).toBeCloseTo(0.2);
    expect(s.y).toBeCloseTo(0.2);
    expect(s.w).toBeCloseTo(0.6);
    expect(s.h).toBeCloseTo(0.6);
  });

  it("resizes one axis from an edge", () => {
    const h = at(r, T, "e");
    let d = startPreviewDrag(r, h, h.screen);
    d = updatePreviewDrag(d, [90, 200], T, W);
    const s = rectOf(d.shape);
    expect(s.w).toBeCloseTo(0.6);
    expect(s.y).toBeCloseTo(0.2);
    expect(s.h).toBeCloseTo(0.4);
  });

  it("keeps the grab offset so the edge does not jump", () => {
    const h = at(r, T, "w"); // screen [30, 60]
    let d = startPreviewDrag(r, h, [33, 60]);
    d = updatePreviewDrag(d, [23, 60], T, W);
    expect(rectOf(d.shape).x).toBeCloseTo(0.1);
    expect(rectOf(d.shape).w).toBeCloseTo(0.5);
  });

  it("is a no-op below the threshold", () => {
    const doc = makeDoc([square("a")], [view(["a"], [{ shape: r }])]);
    const h = at(r, T, "se");
    let d = startPreviewDrag(r, h, h.screen);
    d = updatePreviewDrag(d, [h.screen[0] + 2, h.screen[1] + 2], T, W);
    expect(d.active).toBe(false);
    expect(d.shape).toBe(r);
    expect(commitPreviewDrag(doc, 0, 0, d)).toBeNull();
  });

  it("enforces a minimum of MIN_BOX_PX screen px, so view units depend on zoom", () => {
    const minAt = (zoom: number) => {
      const t = fake(zoom);
      const h = at(r, t, "e");
      let d = startPreviewDrag(r, h, h.screen);
      d = updatePreviewDrag(d, [0, h.screen[1]], t, W); // far past the west edge
      return rectOf(d.shape).w;
    };
    expect(minAt(100)).toBeCloseTo(MIN_BOX_PX / 100);
    expect(minAt(200)).toBeCloseTo(MIN_BOX_PX / 200);
  });

  it("clamps to the view", () => {
    const h = at(r, T, "se");
    let d = startPreviewDrag(r, h, h.screen);
    d = updatePreviewDrag(d, [900, 900], T, W);
    const s = rectOf(d.shape);
    expect(s.x + s.w).toBeCloseTo(1);
    expect(s.y + s.h).toBeCloseTo(1);
  });

  it("does not flip past the opposite edge: it stops at the minimum size", () => {
    const h = at(r, T, "nw");
    let d = startPreviewDrag(r, h, h.screen);
    d = updatePreviewDrag(d, [500, 500], T, W);
    const s = rectOf(d.shape);
    expect(s.w).toBeCloseTo(MIN_BOX_PX / 100);
    expect(s.h).toBeCloseTo(MIN_BOX_PX / 100);
    expect(s.x + s.w).toBeCloseTo(0.6);
    expect(s.y + s.h).toBeCloseTo(0.6);
  });

  it("commits the new rect and leaves other cells alone", () => {
    const doc = makeDoc(
      [square("a")],
      [view(["a"], [rect(0, 0, 0.1, 0.1), { shape: r }])],
    );
    const h = at(r, T, "se");
    let d = startPreviewDrag(r, h, h.screen);
    d = updatePreviewDrag(d, [90, 100], T, W);
    const result = commitPreviewDrag(doc, 0, 1, d)!;
    const cells = result.walkthrough.views[0]!.cells;
    expect(cells[0]).toBe(doc.views[0]!.cells[0]);
    expect(rectOf(cells[1]!.shape).w).toBeCloseTo(0.6);
  });

  it("commits null when the drag ends where it began", () => {
    // Power-of-two zoom and offset 0 keep the screen/view round trip exact.
    const E = fake(128, 0, 0);
    const q: Shape = { type: "rect", x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const doc = makeDoc([square("a")], [view(["a"], [{ shape: q }])]);
    const h = at(q, E, "se");
    let d = startPreviewDrag(q, h, h.screen);
    d = updatePreviewDrag(d, [h.screen[0] + 20, h.screen[1] + 20], E, W);
    d = updatePreviewDrag(d, h.screen, E, W);
    expect(d.active).toBe(true);
    expect(commitPreviewDrag(doc, 0, 0, d)).toBeNull();
  });
});
