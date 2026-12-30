import { describe, expect, it } from "vitest";
import type { Point } from "@panelwalker/geometry";
import {
  EDGE_PAN_HELD_MS,
  EDGE_PAN_HELD_SPEED,
  EDGE_PAN_MAX_SPEED,
  EDGE_PAN_MIN_SPEED,
  EDGE_PAN_RAMP_PX,
  edgePanVelocity,
  edgeTouchPx,
} from "./edge-pan.js";

const VIEWPORT = { width: 800, height: 600 };
const at = (x: number, y: number, held?: Point) =>
  edgePanVelocity([x, y], VIEWPORT, held);

describe("edgePanVelocity", () => {
  it("is still inside the canvas, right up to the edge", () => {
    expect(at(400, 300)).toEqual([0, 0]);
    expect(at(2, 2)).toEqual([0, 0]);
    expect(at(798, 598)).toEqual([0, 0]);
  });

  it("starts slowly when the pointer touches an edge", () => {
    expect(at(0, 300)).toEqual([EDGE_PAN_MIN_SPEED, 0]);
    expect(at(400, 0)).toEqual([0, EDGE_PAN_MIN_SPEED]);
    // The last pixel of the canvas, as far as the pointer goes on a monitor.
    expect(at(799, 300)).toEqual([-EDGE_PAN_MIN_SPEED, 0]);
    expect(at(400, 599)).toEqual([0, -EDGE_PAN_MIN_SPEED]);
  });

  it.each([1, 0.9, 0.8, 0.5, 0.25, 1.5])(
    "is touched by the last physical pixel at a pixel ratio of %s",
    (ratio) => {
      const touch = edgeTouchPx(ratio);
      const last: Point = [800 - 1 / ratio, 600 - 1 / ratio];
      expect(edgePanVelocity(last, VIEWPORT, [0, 0], touch)).toEqual([
        -EDGE_PAN_MIN_SPEED,
        -EDGE_PAN_MIN_SPEED,
      ]);
      const inside: Point = [800 - 2 / ratio - 1, 300];
      expect(edgePanVelocity(inside, VIEWPORT, [0, 0], touch)).toEqual([0, 0]);
    },
  );

  it("speeds up further past the edge, up to a limit", () => {
    const half = (EDGE_PAN_MIN_SPEED + EDGE_PAN_MAX_SPEED) / 2;
    expect(at(-EDGE_PAN_RAMP_PX / 2, 300)[0]).toBeCloseTo(half);
    expect(at(-EDGE_PAN_RAMP_PX, 300)[0]).toBe(EDGE_PAN_MAX_SPEED);
    expect(at(800 + 5000, 300)[0]).toBe(-EDGE_PAN_MAX_SPEED);
  });

  it("pans both ways past a corner, each at its own speed", () => {
    expect(at(-EDGE_PAN_RAMP_PX, 600)).toEqual([
      EDGE_PAN_MAX_SPEED,
      -EDGE_PAN_MIN_SPEED,
    ]);
  });

  it("speeds up over time at the edge, the same way on every side", () => {
    const half = EDGE_PAN_HELD_MS / 2;
    const mid = (EDGE_PAN_MIN_SPEED + EDGE_PAN_HELD_SPEED) / 2;
    expect(at(0, 300, [half, 0])).toEqual([mid, 0]);
    expect(at(799, 300, [half, 0])).toEqual([-mid, 0]);
    expect(at(400, 0, [0, half])).toEqual([0, mid]);
    expect(at(400, 599, [0, half])).toEqual([0, -mid]);
    expect(at(0, 300, [60_000, 0])).toEqual([EDGE_PAN_HELD_SPEED, 0]);
  });

  it("takes the faster of time and distance, each axis by itself", () => {
    const long = EDGE_PAN_HELD_MS;
    expect(at(-EDGE_PAN_RAMP_PX, 0, [long, 0])).toEqual([
      EDGE_PAN_MAX_SPEED,
      EDGE_PAN_MIN_SPEED,
    ]);
    expect(at(-1, 300, [long, 0])[0]).toBe(EDGE_PAN_HELD_SPEED);
  });

  it("does not pan inside the canvas, however long it was held", () => {
    expect(at(400, 300, [60_000, 60_000])).toEqual([0, 0]);
  });

  it("is still when the canvas has no size", () => {
    expect(edgePanVelocity([0, 0], { width: 0, height: 0 })).toEqual([0, 0]);
  });
});
