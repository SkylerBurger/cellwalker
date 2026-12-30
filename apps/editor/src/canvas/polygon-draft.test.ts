import { describe, expect, it } from "vitest";
import type { Point } from "@panelwalker/geometry";
import {
  closedPolygon,
  nearFirst,
  polygonClick,
  rubberBand,
} from "./polygon-draft.js";

const W = 2;
const CLOSE = 0.05;
const EPS = 0.001;
const tri: Point[] = [
  [0.2, 0.2],
  [0.6, 0.2],
  [0.4, 0.6],
];
// A bow-tie chain: closing it would cross itself.
const bow: Point[] = [
  [0.2, 0.2],
  [0.6, 0.6],
  [0.6, 0.2],
  [0.2, 0.6],
];

describe("polygonClick", () => {
  it("adds a point", () => {
    expect(polygonClick([], [0.3, 0.3], W, CLOSE, EPS)).toEqual({
      kind: "add",
      points: [[0.3, 0.3]],
    });
    expect(polygonClick([tri[0]!], [0.5, 0.5], W, CLOSE, EPS)).toEqual({
      kind: "add",
      points: [tri[0], [0.5, 0.5]],
    });
  });

  it("clamps to the view", () => {
    expect(polygonClick([], [-1, 5], W, CLOSE, EPS)).toEqual({
      kind: "add",
      points: [[0, 1]],
    });
    const r = polygonClick([tri[0]!], [9, 0.8], W, CLOSE, EPS);
    expect(r).toEqual({ kind: "add", points: [tri[0], [W, 0.8]] });
  });

  it("ignores a duplicate of the last point", () => {
    expect(polygonClick([tri[0]!], [0.2, 0.2], W, CLOSE, EPS).kind).toBe(
      "ignore",
    );
  });

  it("ignores a point that makes the chain cross itself", () => {
    const chain: Point[] = [
      [0.2, 0.2],
      [0.6, 0.2],
      [0.6, 0.6],
    ];
    expect(polygonClick(chain, [0.4, 0.1], W, CLOSE, EPS).kind).toBe("ignore");
  });

  it("closes on the first point with 3+ points", () => {
    expect(polygonClick(tri, [0.21, 0.2], W, CLOSE, EPS)).toEqual({
      kind: "close",
      shape: { type: "polygon", points: tri },
    });
  });

  it("does not close with fewer than 3 points", () => {
    const two = tri.slice(0, 2);
    // Near the first point but not a close target: a plain (invalid) add.
    expect(polygonClick(two, [0.21, 0.22], W, CLOSE, EPS).kind).toBe("add");
    expect(polygonClick(two, tri[1]!, W, CLOSE, EPS).kind).toBe("ignore");
  });

  it("ignores a close that would be invalid", () => {
    expect(polygonClick(bow, [0.2, 0.2], W, CLOSE, EPS).kind).toBe("ignore");
  });
});

describe("with Shift held", () => {
  it("lines the next point up with the last one, and the band shows it", () => {
    const r = polygonClick([tri[0]!], [0.7, 0.3], W, CLOSE, EPS, "x");
    expect(r).toEqual({ kind: "add", points: [tri[0], [0.7, 0.2]] });
    const band = rubberBand([tri[0]!], [0.7, 0.3], W, CLOSE, EPS, "x");
    expect(band).toEqual({ to: [0.7, 0.2], valid: true, closing: false });
  });

  it("keeps to the locked direction, even when further along the other", () => {
    const r = polygonClick([tri[0]!], [0.3, 0.9], W, CLOSE, EPS, "x");
    expect(r).toEqual({ kind: "add", points: [tri[0], [0.3, 0.2]] });
  });

  it("adds nothing until a direction is picked", () => {
    const p: Point = [0.3, 0.9];
    expect(polygonClick([tri[0]!], p, W, CLOSE, EPS, "undecided").kind).toBe(
      "ignore",
    );
    expect(rubberBand([tri[0]!], p, W, CLOSE, EPS, "undecided")?.to).toEqual(
      tri[0],
    );
  });

  it("leaves the first point free, and clamps to the view", () => {
    expect(polygonClick([], [0.3, 0.4], W, CLOSE, EPS, "x")).toEqual({
      kind: "add",
      points: [[0.3, 0.4]],
    });
    expect(polygonClick([tri[0]!], [9, 0.5], W, CLOSE, EPS, "x")).toEqual({
      kind: "add",
      points: [tri[0], [W, 0.2]],
    });
  });

  it("still closes on the first point", () => {
    expect(polygonClick(tri, [0.21, 0.2], W, CLOSE, EPS, "x").kind).toBe(
      "close",
    );
    expect(rubberBand(tri, [0.21, 0.2], W, CLOSE, EPS, "x")?.closing).toBe(
      true,
    );
  });
});

describe("closedPolygon", () => {
  it("gives the same shape as clicking the first point", () => {
    expect(polygonClick(tri, tri[0]!, W, CLOSE, EPS)).toEqual({
      kind: "close",
      shape: closedPolygon(tri, EPS),
    });
  });

  it("is null with too few points or when closing would cross", () => {
    expect(closedPolygon([], EPS)).toBeNull();
    expect(closedPolygon(tri.slice(0, 2), EPS)).toBeNull();
    expect(closedPolygon(bow, EPS)).toBeNull();
  });
});

describe("rubberBand", () => {
  it("is null with no points", () => {
    expect(rubberBand([], [0.5, 0.5], W, CLOSE, EPS)).toBeNull();
  });

  it("follows the hover and reports validity", () => {
    expect(rubberBand([tri[0]!], [0.5, 0.5], W, CLOSE, EPS)).toEqual({
      to: [0.5, 0.5],
      valid: true,
      closing: false,
    });
    expect(rubberBand([tri[0]!], [0.2, 0.2], W, CLOSE, EPS)?.valid).toBe(false);
  });

  it("clamps the hover point", () => {
    expect(rubberBand([tri[0]!], [9, 0.5], W, CLOSE, EPS)?.to).toEqual([
      W,
      0.5,
    ]);
  });

  it("is invalid when the new segment would cross", () => {
    const chain: Point[] = [
      [0.2, 0.2],
      [0.6, 0.2],
      [0.6, 0.6],
    ];
    expect(rubberBand(chain, [0.4, 0.1], W, CLOSE, EPS)?.valid).toBe(false);
  });

  it("snaps to the first point when closing", () => {
    expect(rubberBand(tri, [0.22, 0.21], W, CLOSE, EPS)).toEqual({
      to: tri[0],
      valid: true,
      closing: true,
    });
    expect(rubberBand(bow, [0.2, 0.21], W, CLOSE, EPS)).toMatchObject({
      closing: true,
      valid: false,
    });
  });
});

describe("nearFirst", () => {
  it("needs 3+ points and a close pointer", () => {
    expect(nearFirst(tri, [0.22, 0.2], CLOSE)).toBe(true);
    expect(nearFirst(tri, [0.4, 0.4], CLOSE)).toBe(false);
    expect(nearFirst(tri.slice(0, 2), [0.2, 0.2], CLOSE)).toBe(false);
  });
});
