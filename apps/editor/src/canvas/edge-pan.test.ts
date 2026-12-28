import { describe, expect, it } from "vitest";
import {
  EDGE_PAN_MAX_SPEED,
  EDGE_PAN_MIN_SPEED,
  EDGE_PAN_RAMP_PX,
  edgePanVelocity,
} from "./edge-pan.js";

const VIEWPORT = { width: 800, height: 600 };
const at = (x: number, y: number) => edgePanVelocity([x, y], VIEWPORT);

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

  it("is still when the canvas has no size", () => {
    expect(edgePanVelocity([0, 0], { width: 0, height: 0 })).toEqual([0, 0]);
  });
});
