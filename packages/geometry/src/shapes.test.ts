import { describe, expect, test } from "vitest";
import type { Shape } from "@panelwalker/format";
import {
  isSimplePolygon,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  rectToPolygon,
  shapeBounds,
  signedPolygonArea,
  type Point,
} from "./index.js";

const square: Point[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
// L-shape, area 3.
const ell: Point[] = [
  [0, 0],
  [2, 0],
  [2, 1],
  [1, 1],
  [1, 2],
  [0, 2],
];
// Arrow / chevron pointing right, concave, area 6.
const arrow: Point[] = [
  [0, 0],
  [4, 2],
  [0, 4],
  [1, 2],
];

describe("rectToPolygon / bounds", () => {
  test("corners clockwise from top-left", () => {
    expect(rectToPolygon({ x: 1, y: 2, w: 3, h: 4 })).toEqual([
      [1, 2],
      [4, 2],
      [4, 6],
      [1, 6],
    ]);
  });

  test("rect round-trips through polygon bounds and area", () => {
    const rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.25 };
    const poly = rectToPolygon(rect);
    expect(polygonBounds(poly)).toEqual(rect);
    expect(polygonArea(poly)).toBeCloseTo(0.125);
    expect(isSimplePolygon(poly)).toBe(true);
  });

  test("unit square", () => {
    expect(rectToPolygon({ x: 0, y: 0, w: 1, h: 1 })).toEqual(square);
    expect(polygonBounds(square)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  test("polygonBounds of empty input throws", () => {
    expect(() => polygonBounds([])).toThrow(RangeError);
  });
});

describe("area", () => {
  test("square, L-shape and arrow", () => {
    expect(polygonArea(square)).toBe(1);
    expect(polygonArea(ell)).toBe(3);
    expect(polygonArea(arrow)).toBe(6);
  });

  test("signed area is positive for clockwise-on-screen (y down)", () => {
    expect(signedPolygonArea(square)).toBe(1);
    expect(signedPolygonArea([...square].reverse())).toBe(-1);
    expect(polygonArea([...square].reverse())).toBe(1);
  });
});

describe("pointInPolygon", () => {
  test("square interior and exterior", () => {
    expect(pointInPolygon([0.5, 0.5], square)).toBe(true);
    expect(pointInPolygon([1.5, 0.5], square)).toBe(false);
    expect(pointInPolygon([-0.5, 0.5], square)).toBe(false);
    expect(pointInPolygon([0.5, -0.5], square)).toBe(false);
    expect(pointInPolygon([0.5, 1.5], square)).toBe(false);
  });

  test("concave L-shape", () => {
    expect(pointInPolygon([0.5, 0.5], ell)).toBe(true);
    expect(pointInPolygon([1.5, 0.5], ell)).toBe(true);
    expect(pointInPolygon([0.5, 1.5], ell)).toBe(true);
    expect(pointInPolygon([1.5, 1.5], ell)).toBe(false); // the notch
  });

  test("concave arrow", () => {
    expect(pointInPolygon([2, 2], arrow)).toBe(true);
    expect(pointInPolygon([0.5, 2], arrow)).toBe(false); // the notch
  });

  test("boundary is deterministic: min edges inside, max edges outside", () => {
    expect(pointInPolygon([0, 0.5], square)).toBe(true); // left edge
    expect(pointInPolygon([0.5, 0], square)).toBe(true); // top edge
    expect(pointInPolygon([1, 0.5], square)).toBe(false); // right edge
    expect(pointInPolygon([0.5, 1], square)).toBe(false); // bottom edge
    expect(pointInPolygon([0, 0], square)).toBe(true); // top-left vertex
    expect(pointInPolygon([1, 0], square)).toBe(false); // top-right vertex
    expect(pointInPolygon([1, 1], square)).toBe(false); // bottom-right vertex
    expect(pointInPolygon([0, 1], square)).toBe(false); // bottom-left vertex
    // Repeated calls agree.
    expect(pointInPolygon([1, 0.5], square)).toBe(
      pointInPolygon([1, 0.5], square),
    );
  });
});

describe("isSimplePolygon", () => {
  test("triangle, square and concave polygons are simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [1, 0],
        [0, 1],
      ]),
    ).toBe(true);
    expect(isSimplePolygon(square)).toBe(true);
    expect(isSimplePolygon(ell)).toBe(true);
    expect(isSimplePolygon(arrow)).toBe(true);
  });

  test("either winding is simple", () => {
    expect(isSimplePolygon([...ell].reverse())).toBe(true);
  });

  test("fewer than 3 points", () => {
    expect(isSimplePolygon([])).toBe(false);
    expect(isSimplePolygon([[0, 0]])).toBe(false);
    expect(
      isSimplePolygon([
        [0, 0],
        [1, 1],
      ]),
    ).toBe(false);
  });

  test("bow-tie is not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ]),
    ).toBe(false);
  });

  test("vertex touching the middle of another edge is not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [4, 0],
        [4, 4],
        [2, 0],
        [0, 4],
      ]),
    ).toBe(false);
  });

  test("shared (repeated non-consecutive) vertex is not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [2, 0],
        [1, 1],
        [2, 2],
        [0, 2],
        [1, 1],
      ]),
    ).toBe(false);
  });

  test("collinear overlap of non-adjacent edges is not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [3, 0],
        [3, 1],
        [2, 0],
        [1, 0],
        [0, 1],
      ]),
    ).toBe(false);
  });

  test("adjacent edges folding back are not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [2, 0],
        [1, 0],
        [1, 1],
      ]),
    ).toBe(false);
  });

  test("duplicate consecutive points are not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [1, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]),
    ).toBe(false);
    // Closing duplicate (first point repeated at the end).
    expect(isSimplePolygon([...square, [0, 0]])).toBe(false);
  });

  test("zero area (all collinear) is not simple", () => {
    expect(
      isSimplePolygon([
        [0, 0],
        [1, 1],
        [2, 2],
      ]),
    ).toBe(false);
  });
});

describe("shapeBounds", () => {
  const stale = { x: 99, y: 99, w: 1, h: 1 };

  test("rect ignores stored bounds", () => {
    const shape: Shape = {
      type: "rect",
      x: 1,
      y: 2,
      w: 3,
      h: 4,
      bounds: stale,
    };
    expect(shapeBounds(shape, 10)).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });

  test("polygon computes AABB and ignores stored bounds", () => {
    const shape: Shape = { type: "polygon", points: ell, bounds: stale };
    expect(shapeBounds(shape, 10)).toEqual({ x: 0, y: 0, w: 2, h: 2 });
  });

  test("full spans the view width and unit height", () => {
    expect(shapeBounds({ type: "full" }, 7)).toEqual({
      x: 0,
      y: 0,
      w: 7,
      h: 1,
    });
  });

  test("unknown uses its stored bounds", () => {
    const shape: Shape = {
      type: "ellipse",
      bounds: { x: 1, y: 1, w: 2, h: 3 },
    };
    expect(shapeBounds(shape, 10)).toEqual({ x: 1, y: 1, w: 2, h: 3 });
  });
});
