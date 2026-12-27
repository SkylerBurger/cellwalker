import { describe, expect, it } from "vitest";
import { gridKeyScroll, gridKeyTarget, type TileBox } from "./grid-keys.js";

/** Rows of tiles 100 high, 120 apart, from each tile's left edge and width. */
const layout = (...rows: [left: number, width: number][][]): TileBox[] =>
  rows.flatMap((row, r) =>
    row.map(([left, width]) => ({ left, top: r * 120, width, height: 100 })),
  );

const row = (count: number): [number, number][] =>
  Array.from({ length: count }, (_, i) => [i * 100, 80]);

const move = (
  key: string,
  current: number,
  tiles: TileBox[],
  { viewHeight = 340, rtl = false } = {},
) => gridKeyTarget({ key, current, tiles, viewHeight, rtl });

describe("gridKeyTarget", () => {
  const even = layout(row(3), row(3), row(2));

  it("moves left and right, on into the next row", () => {
    expect(move("ArrowRight", 0, even)).toBe(1);
    expect(move("ArrowRight", 2, even)).toBe(3);
    expect(move("ArrowLeft", 3, even)).toBe(2);
  });

  it("follows the arrow's direction when rows fill from the right", () => {
    const rtl = layout([
      [200, 80],
      [100, 80],
      [0, 80],
    ]);
    expect(move("ArrowLeft", 0, rtl, { rtl: true })).toBe(1);
    expect(move("ArrowRight", 1, rtl, { rtl: true })).toBe(0);
    expect(move("ArrowRight", 0, rtl, { rtl: true })).toBe(0);
  });

  it("moves up and down a row", () => {
    expect(move("ArrowDown", 1, even)).toBe(4);
    expect(move("ArrowUp", 4, even)).toBe(1);
  });

  it("goes to the closest tile when the rows do not line up", () => {
    // A spread, then a page; below them, three pages.
    const mixed = layout(
      [
        [0, 180],
        [200, 80],
      ],
      row(3),
    );
    expect(move("ArrowDown", 1, mixed)).toBe(4);
    expect(move("ArrowUp", 2, mixed)).toBe(0);
    expect(move("ArrowUp", 4, mixed)).toBe(1);
  });

  it("goes to the end of a shorter last row", () => {
    expect(move("ArrowDown", 5, even)).toBe(7);
  });

  it("stays put at every edge", () => {
    expect(move("ArrowLeft", 0, even)).toBe(0);
    expect(move("ArrowRight", 7, even)).toBe(7);
    expect(move("ArrowUp", 1, even)).toBe(1);
    expect(move("ArrowDown", 6, even)).toBe(6);
    expect(move("PageUp", 1, even)).toBe(1);
    expect(move("PageDown", 6, even)).toBe(6);
  });

  it("jumps to the ends", () => {
    expect(move("Home", 4, even)).toBe(0);
    expect(move("End", 4, even)).toBe(7);
  });

  it("moves as many rows as fit in view", () => {
    const tall = layout(row(2), row(2), row(2), row(2), row(2));
    expect(move("PageDown", 1, tall)).toBe(5);
    expect(move("PageDown", 5, tall)).toBe(9);
    expect(move("PageUp", 9, tall)).toBe(5);
    expect(move("PageDown", 7, tall)).toBe(9);
  });

  it("moves at least one row when the view is short", () => {
    expect(move("PageDown", 0, even, { viewHeight: 50 })).toBe(3);
  });

  it("passes over rows with nothing to pick", () => {
    const gap = layout(row(2), [], row(2));
    expect(move("ArrowDown", 1, gap)).toBe(3);
  });

  it("ignores other keys and empty grids", () => {
    expect(move("Enter", 0, even)).toBeNull();
    expect(move("a", 0, even)).toBeNull();
    expect(move("Home", 0, [])).toBeNull();
  });
});

describe("gridKeyScroll", () => {
  // Two rows, then a gap of pages that can't be picked, then another row.
  const tiles = [0, 120, 2000].map((top) => ({
    left: 0,
    top,
    width: 80,
    height: 100,
  }));
  const scroll = (key: string, current: number, target: number, viewTop = 0) =>
    gridKeyScroll({ key, current, target, tiles, viewTop, viewHeight: 340 });

  it("moves to a tile that is close", () => {
    expect(scroll("ArrowDown", 0, 1)).toBeNull();
    expect(scroll("PageUp", 1, 0, 120)).toBeNull();
    expect(scroll("ArrowRight", 1, 2)).toBeNull();
    expect(scroll("End", 0, 2)).toBeNull();
  });

  it("scrolls when there is no further tile", () => {
    expect(scroll("ArrowDown", 2, 2, 1900)).toBe(100);
    expect(scroll("PageDown", 2, 2, 1900)).toBe(340);
    expect(scroll("ArrowUp", 0, 0)).toBe(-100);
    expect(scroll("PageUp", 0, 0)).toBe(-340);
    expect(scroll("End", 2, 2)).toBe(Infinity);
    expect(scroll("Home", 0, 0)).toBe(-Infinity);
  });

  it("scrolls through a long gap, then moves once the tile is near", () => {
    expect(scroll("ArrowDown", 1, 2)).toBe(100);
    expect(scroll("ArrowDown", 1, 2, 1500)).toBeNull();
    expect(scroll("ArrowUp", 2, 1, 1900)).toBe(-100);
    expect(scroll("ArrowUp", 2, 1, 400)).toBeNull();
  });

  it("does not scroll sideways at an edge", () => {
    expect(scroll("ArrowRight", 2, 2)).toBeNull();
    expect(scroll("ArrowLeft", 0, 0)).toBeNull();
  });
});
