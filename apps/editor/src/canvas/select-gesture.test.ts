import { describe, expect, it } from "vitest";
import type { PolygonShape, RectShape, Shape } from "@panelwalker/format";
import { lockCorner, type CornerLock } from "./axis-lock.js";
import {
  addSpot,
  dragShape,
  handleCursor,
  rectHandlePoints,
  withVertexAt,
} from "./select-gesture.js";

const rect: RectShape = { type: "rect", x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
const tri: PolygonShape = {
  type: "polygon",
  points: [
    [0.1, 0.1],
    [0.5, 0.1],
    [0.3, 0.5],
  ],
} as PolygonShape;

describe("rectHandlePoints", () => {
  it("lists corners and edge midpoints", () => {
    const hs = rectHandlePoints(rect);
    expect(hs).toHaveLength(8);
    const at = (h: string) => hs.find((p) => p.handle === h)!.point;
    expect(at("nw")).toEqual([0.2, 0.2]);
    expect(at("se")).toEqual([0.2 + 0.4, 0.2 + 0.4]);
    expect(at("n")[0]).toBeCloseTo(0.4);
    expect(at("e")[1]).toBeCloseTo(0.4);
    expect(new Set(hs.map((p) => p.handle)).size).toBe(8);
  });
});

describe("adding a vertex", () => {
  it("finds the spot within 10 screen px of the outline", () => {
    // At 100 px per unit, 10 px is 0.1.
    const spot = addSpot(tri, [0.3, 0.02], 100)!;
    expect(spot.index).toBe(1);
    expect(spot.point[0]).toBeCloseTo(0.3);
    expect(spot.point[1]).toBeCloseTo(0.1);
    expect(addSpot(tri, [0.3, -0.02], 100)).toBeNull();
    expect(addSpot(tri, [0.3, 0.02], 200)).toBeNull();
  });
  it("leaves the vertices to their handles, until zoomed in", () => {
    expect(addSpot(tri, [0.18, 0.1], 100)).toBeNull();
    expect(addSpot(tri, [0.18, 0.1], 1000)).not.toBeNull();
  });
  it("needs a polygon", () => {
    expect(addSpot(rect, [0.4, 0.2], 100)).toBeNull();
    expect(addSpot(null, [0.4, 0.2], 100)).toBeNull();
  });
  it("adds the vertex, which can then be dragged", () => {
    const base = withVertexAt(tri, { index: 1, point: [0.3, 0.1] });
    expect(base.points).toEqual([
      tri.points[0],
      [0.3, 0.1],
      tri.points[1],
      tri.points[2],
    ]);
    expect(tri.points).toHaveLength(3);
    const moved = dragShape(
      { kind: "vertex", index: 1 },
      base,
      [0.3, 0.1],
      [0.3, 0],
      1,
      0.01,
    ) as PolygonShape;
    expect(moved.points[1]).toEqual([0.3, 0]);
  });
});

describe("handleCursor", () => {
  it("maps handles to resize cursors", () => {
    expect(handleCursor("nw")).toBe("nwse-resize");
    expect(handleCursor("se")).toBe("nwse-resize");
    expect(handleCursor("ne")).toBe("nesw-resize");
    expect(handleCursor("sw")).toBe("nesw-resize");
    expect(handleCursor("n")).toBe("ns-resize");
    expect(handleCursor("s")).toBe("ns-resize");
    expect(handleCursor("e")).toBe("ew-resize");
    expect(handleCursor("w")).toBe("ew-resize");
  });
});

describe("dragShape", () => {
  it("moves a rect by the pointer delta", () => {
    const s = dragShape({ kind: "move" }, rect, [0.3, 0.3], [0.4, 0.35], 1, 0);
    expect(s).toMatchObject({
      x: expect.closeTo(0.3),
      y: expect.closeTo(0.25),
    });
  });

  it("moves a polygon and clamps to the view", () => {
    const s = dragShape({ kind: "move" }, tri, [0.3, 0.3], [-5, 0.3], 1, 0);
    const pts = (s as PolygonShape).points;
    expect(Math.min(...pts.map((p) => p[0]))).toBeCloseTo(0);
  });

  it("returns the original for a zero move", () => {
    expect(
      dragShape({ kind: "move" }, rect, [0.3, 0.3], [0.3, 0.3], 1, 0),
    ).toBe(rect);
  });

  it("resizes a rect from its original", () => {
    const s = dragShape(
      { kind: "resize", handle: "se" },
      rect,
      [0, 0],
      [0.8, 0.9],
      1,
      0.01,
    ) as RectShape;
    expect(s).toMatchObject({ x: 0.2, y: 0.2 });
    expect(s.w).toBeCloseTo(0.6);
    expect(s.h).toBeCloseTo(0.7);
  });

  it("clamps a resize to the view", () => {
    const s = dragShape(
      { kind: "resize", handle: "se" },
      rect,
      [0, 0],
      [9, 9],
      1,
      0.01,
    ) as RectShape;
    expect(s.x + s.w).toBe(1);
    expect(s.y + s.h).toBe(1);
  });

  it("returns the original when a resize changes nothing", () => {
    const r: RectShape = { type: "rect", x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    expect(
      dragShape(
        { kind: "resize", handle: "se" },
        r,
        [0, 0],
        [0.75, 0.75],
        1,
        0,
      ),
    ).toBe(r);
  });

  it("moves one vertex, keeping other fields", () => {
    const poly = { ...tri, extra: 1 } as PolygonShape;
    const s = dragShape(
      { kind: "vertex", index: 2 },
      poly,
      [0, 0],
      [0.3, 0.8],
      1,
      0,
    ) as PolygonShape & { extra: number };
    expect(s.points[2]).toEqual([0.3, 0.8]);
    expect(s.points[0]).toEqual([0.1, 0.1]);
    expect(s.extra).toBe(1);
  });

  it("stops a vertex before the polygon crosses itself", () => {
    const quad = {
      type: "polygon",
      points: [
        [0.1, 0.1],
        [0.9, 0.1],
        [0.9, 0.9],
        [0.1, 0.9],
      ],
    } as PolygonShape;
    const s = dragShape(
      { kind: "vertex", index: 0 },
      quad,
      [0, 0],
      [0.95, 0.5],
      1,
      0,
    ) as PolygonShape;
    expect(s.points[0]).not.toEqual([0.95, 0.5]);
    expect(s.points[0]![0]).toBeLessThan(0.9);
  });

  describe("a vertex with a lock", () => {
    const quad = {
      type: "polygon",
      points: [
        [0.1, 0.1],
        [0.9, 0.1],
        [0.9, 0.9],
        [0.1, 0.9],
      ],
    } as PolygonShape;
    const drag = (lock: CornerLock, to: [number, number]) =>
      (
        dragShape(
          { kind: "vertex", index: 0 },
          quad,
          [0, 0],
          to,
          1,
          0,
          lock,
        ) as PolygonShape
      ).points[0]!;
    // Shift went down when the vertex had already moved off its start.
    const at: [number, number] = [0.3, 0.4];

    it("moves in the locked direction only", () => {
      expect(drag({ ...lockCorner(at), axis: "x" }, [0.5, 0.6])).toEqual([
        0.5, 0.4,
      ]);
      expect(drag({ ...lockCorner(at), axis: "y" }, [0.5, 0.6])).toEqual([
        0.3, 0.6,
      ]);
    });

    it("stays where Shift went down until a direction is picked", () => {
      expect(drag(lockCorner(at), [0.5, 0.6])).toEqual(at);
    });

    it("stops at the edge of the view, on the line", () => {
      expect(drag({ ...lockCorner(at), axis: "x" }, [-3, 0.6])).toEqual([
        0, 0.4,
      ]);
    });

    it("stops before a crossing, on the line", () => {
      const p = drag({ ...lockCorner(at), axis: "x" }, [0.98, 0.6]);
      expect(p[1]).toBe(0.4);
      // As far as the diagonal or the right edge allows, not back at the start.
      expect(p[0]).toBeGreaterThan(at[0]);
      expect(p[0]).toBeLessThan(0.9);
    });
  });

  it("returns the original when the vertex ends where it began", () => {
    expect(
      dragShape({ kind: "vertex", index: 0 }, tri, [0, 0], [0.1, 0.1], 1, 0),
    ).toBe(tri);
  });

  it("returns the original for drags that do not apply", () => {
    const full = { type: "full" } as Shape;
    const unknown = {
      type: "blob",
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    } as unknown as Shape;
    const p: [number, number] = [0.5, 0.5];
    const q: [number, number] = [0.7, 0.7];
    expect(dragShape({ kind: "move" }, full, p, q, 1, 0)).toBe(full);
    expect(dragShape({ kind: "move" }, unknown, p, q, 1, 0)).toBe(unknown);
    expect(dragShape({ kind: "resize", handle: "n" }, full, p, q, 1, 0)).toBe(
      full,
    );
    expect(dragShape({ kind: "resize", handle: "n" }, tri, p, q, 1, 0)).toBe(
      tri,
    );
    expect(dragShape({ kind: "vertex", index: 0 }, rect, p, q, 1, 0)).toBe(
      rect,
    );
    expect(dragShape({ kind: "vertex", index: 9 }, tri, p, q, 1, 0)).toBe(tri);
  });
});
