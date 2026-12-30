import { describe, expect, it } from "vitest";
import type { Shape } from "@panelwalker/format";
import { cellsAt, nextCellDown } from "./stack.js";

const rect = (x: number, y: number, w: number, h: number): Shape => ({
  type: "rect",
  x,
  y,
  w,
  h,
});

// A concave "L": the notch at the top right is outside.
const ell: Shape = {
  type: "polygon",
  points: [
    [0, 0],
    [1, 0],
    [1, 1],
    [3, 1],
    [3, 3],
    [0, 3],
  ],
};

describe("cellsAt", () => {
  it("returns nothing with no cells", () => {
    expect(cellsAt([], [1, 1])).toEqual([]);
  });

  it("returns a single containing cell", () => {
    expect(cellsAt([rect(0, 0, 2, 2)], [1, 1])).toEqual([0]);
    expect(cellsAt([rect(0, 0, 2, 2)], [5, 5])).toEqual([]);
  });

  it("lists overlapping rects topmost (highest index) first", () => {
    const shapes = [rect(0, 0, 4, 4), rect(1, 1, 4, 4), rect(10, 10, 1, 1)];
    expect(cellsAt(shapes, [2, 2])).toEqual([1, 0]);
    expect(cellsAt(shapes, [0.5, 0.5])).toEqual([0]);
  });

  it("handles concave polygons", () => {
    expect(cellsAt([ell], [0.5, 2])).toEqual([0]);
    expect(cellsAt([ell], [2, 2])).toEqual([0]);
    expect(cellsAt([ell], [2, 0.5])).toEqual([]); // the notch
  });

  it("counts rect edges as inside", () => {
    expect(cellsAt([rect(0, 0, 2, 2)], [2, 2])).toEqual([0]);
    expect(cellsAt([rect(0, 0, 2, 2)], [0, 1])).toEqual([0]);
  });

  it("excludes full and unknown shapes", () => {
    const shapes: Shape[] = [
      { type: "full" },
      { type: "blob", bounds: { x: 0, y: 0, w: 5, h: 5 } },
      rect(0, 0, 2, 2),
    ];
    expect(cellsAt(shapes, [1, 1])).toEqual([2]);
  });
});

describe("nextCellDown", () => {
  it("moves down the stack", () => {
    expect(nextCellDown([3, 2, 1], 3)).toBe(2);
    expect(nextCellDown([3, 2, 1], 2)).toBe(1);
  });

  it("wraps from the last to the first", () => {
    expect(nextCellDown([3, 2, 1], 1)).toBe(3);
  });

  it("returns null when current is missing", () => {
    expect(nextCellDown([3, 2], 7)).toBeNull();
  });

  it("returns null for a single-cell or empty stack", () => {
    expect(nextCellDown([4], 4)).toBeNull();
    expect(nextCellDown([], 4)).toBeNull();
  });
});
