import { describe, expect, test } from "vitest";
import { interpolate, resamplePolygon, type Point } from "./index.js";

const square: Point[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

function expectPoints(actual: Point[], expected: Point[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(expected[i]![0], 9);
    expect(y).toBeCloseTo(expected[i]![1], 9);
  });
}

describe("resamplePolygon", () => {
  test("square to 4 points keeps the corners", () => {
    expectPoints(resamplePolygon(square, 4), square);
  });

  test("square to 8 points adds the edge midpoints", () => {
    expectPoints(resamplePolygon(square, 8), [
      [0, 0],
      [2, 0],
      [4, 0],
      [4, 2],
      [4, 4],
      [2, 4],
      [0, 4],
      [0, 2],
    ]);
  });

  test("even samples can miss the corners of a non-square rect", () => {
    // 6x2 rect, perimeter 16, spacing 4: samples at distances 0, 4, 8, 12.
    const rect: Point[] = [
      [0, 0],
      [6, 0],
      [6, 2],
      [0, 2],
    ];
    expectPoints(resamplePolygon(rect, 4), [
      [0, 0],
      [4, 0],
      [6, 2],
      [2, 2],
    ]);
    // Corner (6,0) is at distance 6 and (0,2) at 14: both are missed. Only
    // (6,2), at distance 8, happens to be sampled.
    const out = resamplePolygon(rect, 4);
    expect(out.some(([x, y]) => x === 6 && y === 0)).toBe(false);
    expect(out.some(([x, y]) => x === 0 && y === 2)).toBe(false);
  });

  test("spaces points equally by distance along the outline", () => {
    // Right triangle 3-4-5, perimeter 12, n = 6, spacing 2.
    const tri: Point[] = [
      [0, 0],
      [3, 0],
      [3, 4],
    ];
    expectPoints(resamplePolygon(tri, 6), [
      [0, 0],
      [2, 0],
      [3, 1],
      [3, 3],
      [2.4, 3.2], // 1 along the hypotenuse from (3,4) toward (0,0)
      [1.2, 1.6], // 3 along the hypotenuse
    ]);
  });

  test("keeps the start point and direction", () => {
    const ccw: Point[] = [
      [0, 0],
      [0, 4],
      [4, 4],
      [4, 0],
    ];
    const out = resamplePolygon(ccw, 8);
    expect(out[0]).toEqual([0, 0]);
    expectPoints(out.slice(0, 3), [
      [0, 0],
      [0, 2],
      [0, 4],
    ]);
    // A rotated start begins at that vertex.
    const rotated: Point[] = [square[2]!, square[3]!, square[0]!, square[1]!];
    expect(resamplePolygon(rotated, 4)[0]).toEqual([4, 4]);
  });

  test("tolerates duplicate consecutive points", () => {
    const dup: Point[] = [
      [0, 0],
      [4, 0],
      [4, 0],
      [4, 4],
      [4, 4],
      [0, 4],
      [0, 0],
    ];
    const out = resamplePolygon(dup, 8);
    expectPoints(out, resamplePolygon(square, 8));
    for (const [x, y] of out) {
      expect(Number.isNaN(x) || Number.isNaN(y)).toBe(false);
    }
  });

  test("does not mutate or alias the input", () => {
    const input: Point[] = square.map(([x, y]): Point => [x, y]);
    const out = resamplePolygon(input, 4);
    expect(input).toEqual(square);
    expect(out[0]).not.toBe(input[0]);
  });

  test("throws RangeError for invalid input", () => {
    expect(() => resamplePolygon(square.slice(0, 2), 4)).toThrow(RangeError);
    expect(() => resamplePolygon(square, 2)).toThrow(RangeError);
    expect(() => resamplePolygon(square, 4.5)).toThrow(RangeError);
    expect(() => resamplePolygon(square, NaN)).toThrow(RangeError);
    expect(() =>
      resamplePolygon(
        [
          [0, 0],
          [NaN, 0],
          [1, 1],
        ],
        4,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resamplePolygon(
        [
          [0, 0],
          [Infinity, 0],
          [1, 1],
        ],
        4,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resamplePolygon(
        [
          [1, 1],
          [1, 1],
          [1, 1],
        ],
        4,
      ),
    ).toThrow(RangeError);
  });
});

describe("interpolate", () => {
  const a: Point[] = [
    [0, 0],
    [4, 0],
    [4, 4],
  ];
  const b: Point[] = [
    [2, 2],
    [8, 0],
    [4, 10],
  ];

  test("returns the inputs' coordinates at 0 and 1", () => {
    expect(interpolate(a, b, 0)).toEqual(a);
    expect(interpolate(a, b, 1)).toEqual(b);
  });

  test("blends linearly at 0.5", () => {
    expect(interpolate(a, b, 0.5)).toEqual([
      [1, 1],
      [6, 0],
      [4, 7],
    ]);
  });

  test("clamps t below 0 and above 1", () => {
    expect(interpolate(a, b, -3)).toEqual(a);
    expect(interpolate(a, b, 7)).toEqual(b);
    expect(interpolate(a, b, -Infinity)).toEqual(a);
    expect(interpolate(a, b, Infinity)).toEqual(b);
  });

  test("returns new arrays and does not mutate the inputs", () => {
    const aCopy = a.map(([x, y]) => [x, y]);
    const bCopy = b.map(([x, y]) => [x, y]);
    for (const t of [0, 0.5, 1]) {
      const out = interpolate(a, b, t);
      expect(out).not.toBe(a);
      expect(out).not.toBe(b);
      for (let i = 0; i < out.length; i++) {
        expect(out[i]).not.toBe(a[i]);
        expect(out[i]).not.toBe(b[i]);
      }
    }
    expect(a).toEqual(aCopy);
    expect(b).toEqual(bCopy);
  });

  test("throws RangeError for invalid input", () => {
    expect(() => interpolate(a, b.slice(0, 2), 0.5)).toThrow(RangeError);
    expect(() => interpolate(a.slice(0, 2), b.slice(0, 2), 0.5)).toThrow(
      RangeError,
    );
    expect(() => interpolate([], [], 0.5)).toThrow(RangeError);
    expect(() => interpolate(a, b, NaN)).toThrow(RangeError);
  });
});
