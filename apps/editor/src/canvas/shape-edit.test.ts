import { describe, expect, it } from "vitest";
import type { PolygonShape, RectShape, Shape } from "@panelwalker/format";
import { isSimplePolygon, type Point } from "@panelwalker/geometry";
import {
  canAddPoint,
  canClose,
  clampPoint,
  insertVertex,
  moveShape,
  moveVertex,
  nearestOnOutline,
  polygonFromRect,
  rectFromDrag,
  removeVertex,
  resizeRect,
  withFreshBounds,
} from "./shape-edit.js";

const W = 2;
const rectShape = (x: number, y: number, w: number, h: number): RectShape => ({
  type: "rect",
  x,
  y,
  w,
  h,
});
const poly = (points: [number, number][]): PolygonShape => ({
  type: "polygon",
  points,
});

describe("clampPoint", () => {
  it("clamps into the view", () => {
    expect(clampPoint([-1, -1], W)).toEqual([0, 0]);
    expect(clampPoint([5, 5], W)).toEqual([2, 1]);
    expect(clampPoint([1, 0.5], W)).toEqual([1, 0.5]);
  });
});

describe("rectFromDrag", () => {
  const expected = rectShape(0.2, 0.3, 0.4, 0.2);
  it("normalises a drag in any direction", () => {
    for (const [a, b] of [
      [
        [0.2, 0.3],
        [0.6, 0.5],
      ],
      [
        [0.6, 0.5],
        [0.2, 0.3],
      ],
      [
        [0.6, 0.3],
        [0.2, 0.5],
      ],
      [
        [0.2, 0.5],
        [0.6, 0.3],
      ],
    ] as [Point, Point][]) {
      const r = rectFromDrag(a, b, W, 0.01)!;
      expect(r.x).toBeCloseTo(expected.x);
      expect(r.y).toBeCloseTo(expected.y);
      expect(r.w).toBeCloseTo(expected.w);
      expect(r.h).toBeCloseTo(expected.h);
    }
  });
  it("clamps at each edge", () => {
    expect(rectFromDrag([-1, 0.2], [0.5, 0.4], W, 0.01)).toMatchObject({
      x: 0,
    });
    expect(rectFromDrag([0.5, 0.2], [9, 0.4], W, 0.01)).toMatchObject({
      x: 0.5,
      w: 1.5,
    });
    expect(rectFromDrag([0.5, -3], [0.9, 0.4], W, 0.01)).toMatchObject({
      y: 0,
      h: 0.4,
    });
    expect(rectFromDrag([0.5, 0.5], [0.9, 7], W, 0.01)).toMatchObject({
      y: 0.5,
      h: 0.5,
    });
  });
  it("rejects drags smaller than minSize", () => {
    expect(rectFromDrag([0.5, 0.5], [0.505, 0.9], W, 0.01)).toBeNull();
    expect(rectFromDrag([0.5, 0.5], [0.9, 0.505], W, 0.01)).toBeNull();
    expect(rectFromDrag([0.5, 0.5], [0.5, 0.5], W, 0.01)).toBeNull();
  });
});

describe("moveShape", () => {
  const r = rectShape(0.5, 0.3, 0.4, 0.2);
  it("translates a rect", () => {
    expect(moveShape(r, 0.1, 0.2, W)).toEqual(rectShape(0.6, 0.5, 0.4, 0.2));
  });
  it("clamps at all four edges and keeps the size", () => {
    expect(moveShape(r, -9, 0, W)).toEqual(rectShape(0, 0.3, 0.4, 0.2));
    expect(moveShape(r, 9, 0, W)).toEqual(rectShape(1.6, 0.3, 0.4, 0.2));
    expect(moveShape(r, 0, -9, W)).toEqual(rectShape(0.5, 0, 0.4, 0.2));
    const down = moveShape(r, 0, 9, W) as RectShape;
    expect(down.y).toBeCloseTo(0.8);
    expect(down.h).toBe(0.2);
  });
  it("moves polygons", () => {
    const p = poly([
      [0.5, 0.2],
      [0.8, 0.2],
      [0.6, 0.6],
    ]);
    const moved = (moveShape(p, -9, 0, W) as PolygonShape).points;
    const expected = [
      [0, 0.2],
      [0.3, 0.2],
      [0.1, 0.6],
    ];
    moved.forEach((pt, i) => {
      expect(pt[0]).toBeCloseTo(expected[i]![0]!);
      expect(pt[1]).toBeCloseTo(expected[i]![1]!);
    });
  });
  it("lets an outside shape move back in but not further out", () => {
    const out = rectShape(-0.2, 0.3, 0.4, 0.2);
    expect(moveShape(out, -0.1, 0, W)).toBe(out);
    expect(moveShape(out, 0.1, 0, W)).toEqual(rectShape(-0.1, 0.3, 0.4, 0.2));
    expect(moveShape(out, 9, 0, W)).toEqual(rectShape(1.6, 0.3, 0.4, 0.2));
    const outRight = rectShape(1.8, 0.3, 0.4, 0.2);
    expect(moveShape(outRight, 0.1, 0, W)).toBe(outRight);
    expect(moveShape(outRight, -0.1, 0, W)).toEqual(
      rectShape(1.7, 0.3, 0.4, 0.2),
    );
  });
  it("returns the same reference for zero moves, full and unknown shapes", () => {
    expect(moveShape(r, 0, 0, W)).toBe(r);
    const full: Shape = { type: "full" };
    expect(moveShape(full, 0.1, 0.1, W)).toBe(full);
    const unknown: Shape = {
      type: "blob",
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    };
    expect(moveShape(unknown, 0.1, 0.1, W)).toBe(unknown);
    const atEdge = rectShape(0, 0, 0.4, 0.2);
    expect(moveShape(atEdge, -1, -1, W)).toBe(atEdge);
  });
});

describe("resizeRect", () => {
  const r = rectShape(0.5, 0.4, 0.4, 0.2); // right 0.9, bottom 0.6
  it("moves the edges each handle owns", () => {
    const e = resizeRect(r, "e", [1.2, 0.9], W, 0.05);
    expect(e.w).toBeCloseTo(0.7);
    expect([e.x, e.y]).toEqual([0.5, 0.4]);
    expect(e.h).toBeCloseTo(0.2);
    const w = resizeRect(r, "w", [0.3, 0.9], W, 0.05);
    expect(w.x).toBeCloseTo(0.3);
    expect(w.w).toBeCloseTo(0.6);
    expect(w.y).toBe(0.4);
    const n = resizeRect(r, "n", [9, 0.1], W, 0.05);
    expect(n.y).toBeCloseTo(0.1);
    expect(n.h).toBeCloseTo(0.5);
    expect(n.x).toBe(0.5);
    const s = resizeRect(r, "s", [0, 0.8], W, 0.05);
    expect(s.h).toBeCloseTo(0.4);
    const ne = resizeRect(r, "ne", [1.0, 0.1], W, 0.05);
    expect(ne.w).toBeCloseTo(0.5);
    expect(ne.y).toBeCloseTo(0.1);
    expect(ne.x).toBe(0.5);
    const nw = resizeRect(r, "nw", [0.3, 0.1], W, 0.05);
    expect(nw.x).toBeCloseTo(0.3);
    expect(nw.y).toBeCloseTo(0.1);
    const se = resizeRect(r, "se", [1.0, 0.8], W, 0.05);
    expect(se.w).toBeCloseTo(0.5);
    expect(se.h).toBeCloseTo(0.4);
    const sw = resizeRect(r, "sw", [0.3, 0.8], W, 0.05);
    expect(sw.x).toBeCloseTo(0.3);
    expect(sw.h).toBeCloseTo(0.4);
    expect(sw.y).toBe(0.4);
  });
  it("clamps to the view", () => {
    expect(resizeRect(r, "e", [9, 0], W, 0.05)).toMatchObject({ w: 1.5 });
    expect(resizeRect(r, "w", [-9, 0], W, 0.05)).toMatchObject({
      x: 0,
      w: 0.9,
    });
    expect(resizeRect(r, "n", [0, -9], W, 0.05)).toMatchObject({ y: 0 });
    expect(resizeRect(r, "s", [0, 9], W, 0.05)).toMatchObject({ h: 0.6 });
  });
  it("stops at minSize instead of flipping", () => {
    const e = resizeRect(r, "e", [0.1, 0], W, 0.05);
    expect(e.x).toBe(0.5);
    expect(e.w).toBeCloseTo(0.05);
    const w = resizeRect(r, "w", [1.5, 0], W, 0.05);
    expect(w.x + w.w).toBeCloseTo(0.9);
    expect(w.w).toBeCloseTo(0.05);
    const n = resizeRect(r, "n", [0, 0.9], W, 0.05);
    expect(n.y + n.h).toBeCloseTo(0.6);
    expect(n.h).toBeCloseTo(0.05);
    const s = resizeRect(r, "s", [0, 0.1], W, 0.05);
    expect(s.y).toBe(0.4);
    expect(s.h).toBeCloseTo(0.05);
  });
});

describe("resizeRect near and outside the view", () => {
  it("keeps the dragged edge in the view when the fixed edge is near the boundary", () => {
    // fixed left edge at 1.98, dragging east: right stops at the view edge
    const east = resizeRect(
      rectShape(1.98, 0.2, 0.01, 0.2),
      "e",
      [5, 0],
      W,
      0.05,
    );
    expect(east.x).toBe(1.98);
    expect(east.x + east.w).toBeLessThanOrEqual(W);
    expect(east.w).toBeGreaterThan(0);
    // fixed top edge at 0.98, dragging south
    const south = resizeRect(
      rectShape(0.2, 0.98, 0.3, 0.01),
      "s",
      [0, 5],
      W,
      0.05,
    );
    expect(south.y).toBe(0.98);
    expect(south.y + south.h).toBeLessThanOrEqual(1);
    expect(south.h).toBeGreaterThan(0);
  });
  it("leaves the dragged edge alone when the fixed edge is outside the view", () => {
    const out = rectShape(2.1, 1.1, 0.2, 0.2);
    const e = resizeRect(out, "e", [5, 5], W, 0.05);
    expect([e.x, e.w]).toEqual([2.1, expect.closeTo(0.2)]);
    const s = resizeRect(out, "s", [5, 5], W, 0.05);
    expect(s.y).toBe(1.1);
    expect(s.h).toBeCloseTo(0.2);
    const se = resizeRect(out, "se", [5, 5], W, 0.05);
    expect(se.w).toBeGreaterThan(0);
    expect(se.h).toBeGreaterThan(0);
  });
});

describe("moveVertex", () => {
  const square: Point[] = [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.8, 0.8],
    [0.2, 0.8],
  ];
  it("applies a valid move", () => {
    const out = moveVertex(square, 2, [1.0, 0.9], W);
    expect(out[2]).toEqual([1.0, 0.9]);
    expect(out[0]).toEqual(square[0]);
    expect(isSimplePolygon(out)).toBe(true);
  });
  it("clamps the target to the view", () => {
    expect(moveVertex(square, 2, [9, 9], W)[2]).toEqual([2, 1]);
  });
  it("stops at the last valid position on a crossing", () => {
    // Dragging vertex 2 across the left edge would make the polygon cross.
    const start = square[2]!;
    const target: Point = [0.1, 0.5];
    const out = moveVertex(square, 2, target, W);
    expect(isSimplePolygon(out)).toBe(true);
    const v = out[2]!;
    const t = (v[0] - start[0]) / (target[0] - start[0]);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1);
    expect(v[1]).toBeCloseTo(start[1] + (target[1] - start[1]) * t);
    expect(out.map((p, i) => (i === 2 ? null : p))).toEqual(
      square.map((p, i) => (i === 2 ? null : p)),
    );
  });
  it("passes through when the polygon was already not simple", () => {
    const bow: Point[] = [
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ];
    expect(moveVertex(bow, 0, [0.5, 0.5], W)[0]).toEqual([0.5, 0.5]);
  });
});

describe("removeVertex", () => {
  it("removes the vertex", () => {
    const square: Point[] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    expect(removeVertex(square, 1)).toEqual({
      points: [square[0], square[2], square[3]],
    });
  });
  it("keeps at least 3 vertices", () => {
    const triangle: Point[] = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    expect(removeVertex(triangle, 0)).toEqual({ refused: "too-few" });
  });
  it("refuses a removal that makes the outline cross itself", () => {
    // Vertex 1 goes around the notch at vertex 4; without it, the top edge
    // cuts through the notch.
    const notched: Point[] = [
      [0, 0.5],
      [0.5, 0],
      [1, 0.5],
      [1, 1],
      [0.5, 0.2],
      [0, 1],
    ];
    expect(isSimplePolygon(notched)).toBe(true);
    expect(removeVertex(notched, 1)).toEqual({ refused: "crosses" });
  });
  it("refuses a removal that leaves a flat outline", () => {
    const flat: Point[] = [
      [0, 0],
      [0.5, 0],
      [1, 0],
      [0.5, 1],
    ];
    expect(removeVertex(flat, 3)).toEqual({ refused: "flat" });
  });
  it("sees that a slanted outline is flat, despite rounding", () => {
    const corner: Point = [0.9, 0.05];
    for (let i = 1; i < 50; i++) {
      const a: Point = [0.1, 0.13];
      const b: Point = [0.1 + i / 97, 0.83];
      const spot = nearestOnOutline([a, b, corner], [0.1, 0.4], 1, 0)!;
      expect(spot.index).toBe(1);
      const points = insertVertex([a, b, corner], spot.index, spot.point);
      expect(removeVertex(points, 3)).toEqual({ refused: "flat" });
    }
  });
  it("skips the check on a polygon that already crosses itself", () => {
    const crossed: Point[] = [
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
      [0, 0.5],
    ];
    expect(removeVertex(crossed, 4)).toHaveProperty("points");
  });
});

describe("adding a vertex", () => {
  const square: Point[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  it("slides along the nearest edge", () => {
    expect(nearestOnOutline(square, [0.3, 0.05], 0.1, 0.1)).toEqual({
      index: 1,
      point: [0.3, 0],
    });
  });
  it("covers the closing edge, whose vertex goes last", () => {
    const spot = nearestOnOutline(square, [0.05, 0.4], 0.1, 0.1)!;
    expect(spot).toEqual({ index: 4, point: [0, 0.4] });
    const out = insertVertex(square, spot.index, spot.point);
    expect(out).toEqual([...square, [0, 0.4]]);
    expect(isSimplePolygon(out)).toBe(true);
  });
  it("finds nothing out of reach, or next to a vertex", () => {
    expect(nearestOnOutline(square, [0.5, 0.5], 0.1, 0.1)).toBeNull();
    expect(nearestOnOutline(square, [0.05, 0.02], 0.1, 0.1)).toBeNull();
  });
});

describe("canAddPoint", () => {
  const chain: Point[] = [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.8, 0.8],
    [0.2, 0.8],
  ];
  it("accepts a fine point", () => {
    expect(canAddPoint(chain, [0.1, 0.5], 0.01)).toBe(true);
    expect(canAddPoint([], [0.1, 0.5], 0.01)).toBe(true);
    expect(canAddPoint([[0.1, 0.1]], [0.5, 0.5], 0.01)).toBe(true);
  });
  it("rejects a crossing segment", () => {
    expect(canAddPoint(chain, [0.5, 0.1], 0.01)).toBe(false);
    expect(canAddPoint(chain, [0.9, 0.5], 0.01)).toBe(false);
  });
  it("allows touching only the shared endpoint of adjacent segments", () => {
    expect(canAddPoint(chain, [0.2, 0.9], 0.01)).toBe(true);
    expect(canAddPoint(chain, [0.5, 0.8], 0.01)).toBe(false); // folds back
  });
  it("rejects duplicates within eps", () => {
    expect(canAddPoint(chain, [0.205, 0.8], 0.01)).toBe(false);
    expect(canAddPoint(chain, [0.2, 0.8], 0.01)).toBe(false);
  });
});

describe("canClose", () => {
  it("accepts a valid polygon", () => {
    expect(
      canClose(
        [
          [0.2, 0.2],
          [0.8, 0.2],
          [0.5, 0.8],
        ],
        0.01,
      ),
    ).toBe(true);
  });
  it("rejects fewer than 3 points", () => {
    expect(canClose([], 0.01)).toBe(false);
    expect(
      canClose(
        [
          [0.2, 0.2],
          [0.8, 0.2],
        ],
        0.01,
      ),
    ).toBe(false);
  });
  it("rejects a closing segment that crosses", () => {
    expect(
      canClose(
        [
          [0.2, 0.2],
          [0.8, 0.2],
          [0.8, 0.8],
          [0.5, 0.1],
          [0.5, 0.5],
        ],
        0.01,
      ),
    ).toBe(false);
    expect(
      canClose(
        [
          [0.2, 0.2],
          [0.8, 0.8],
          [0.8, 0.2],
          [0.2, 0.8],
        ],
        0.01,
      ),
    ).toBe(false);
  });
  it("rejects collinear / zero-area chains", () => {
    expect(
      canClose(
        [
          [0.1, 0.5],
          [0.5, 0.5],
          [0.9, 0.5],
        ],
        0.01,
      ),
    ).toBe(false);
  });
  it("rejects tiny area", () => {
    expect(
      canClose(
        [
          [0.2, 0.2],
          [0.205, 0.2],
          [0.2, 0.205],
        ],
        0.01,
      ),
    ).toBe(false);
  });
});

describe("polygonFromRect", () => {
  it("keeps unknown fields and drops the box's own", () => {
    const box = { ...rectShape(0.25, 0.5, 0.5, 0.25), note: "kept" };
    expect(polygonFromRect(box)).toEqual({
      type: "polygon",
      note: "kept",
      points: [
        [0.25, 0.5],
        [0.75, 0.5],
        [0.75, 0.75],
        [0.25, 0.75],
      ],
    });
  });
});

describe("withFreshBounds", () => {
  it("returns the same reference without bounds", () => {
    const r = rectShape(0.1, 0.1, 0.2, 0.2);
    expect(withFreshBounds(r)).toBe(r);
    const full: Shape = { type: "full" };
    expect(withFreshBounds(full)).toBe(full);
  });
  it("recomputes bounds on a rect", () => {
    const r = {
      ...rectShape(0.1, 0.1, 0.2, 0.3),
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    };
    expect(withFreshBounds(r)).toEqual({
      ...r,
      bounds: { x: 0.1, y: 0.1, w: 0.2, h: 0.3 },
    });
  });
  it("recomputes bounds on a polygon", () => {
    const p = {
      ...poly([
        [0.1, 0.2],
        [0.5, 0.2],
        [0.3, 0.9],
      ]),
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    };
    const out = withFreshBounds(p) as PolygonShape;
    expect(out.bounds!.x).toBeCloseTo(0.1);
    expect(out.bounds!.w).toBeCloseTo(0.4);
    expect(out.bounds!.h).toBeCloseTo(0.7);
  });
  it("leaves unknown shapes alone", () => {
    const u: Shape = { type: "blob", bounds: { x: 0, y: 0, w: 1, h: 1 } };
    expect(withFreshBounds(u)).toBe(u);
  });
});
