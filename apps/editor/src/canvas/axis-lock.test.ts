import { describe, expect, it } from "vitest";
import {
  alignTo,
  lineTo,
  lockCorner,
  lockedCorner,
  moveLock,
  nextVertexLock,
} from "./axis-lock.js";

describe("lineTo", () => {
  it("is the direction the point is further along", () => {
    expect(lineTo([0.2, 0.2], [0.6, 0.3])).toBe("x");
    expect(lineTo([0.2, 0.2], [0.1, 0.9])).toBe("y");
    expect(lineTo([0.5, 0.5], [0.1, 0.4])).toBe("x");
  });

  it("is horizontal on a tie", () => {
    expect(lineTo([0, 0], [0.5, 0.5])).toBe("x");
  });
});

describe("alignTo", () => {
  it("moves the point onto the line, however far away it is", () => {
    expect(alignTo([0.2, 0.2], [0.3, 0.9], "x")).toEqual([0.3, 0.2]);
    expect(alignTo([0.2, 0.2], [0.9, 0.3], "y")).toEqual([0.2, 0.3]);
  });

  it("stays at the last point while undecided", () => {
    expect(alignTo([0.2, 0.2], [0.9, 0.3], "undecided")).toEqual([0.2, 0.2]);
  });
});

describe("corner lock", () => {
  const start = lockCorner([0.5, 0.5]);

  it("leaves the corner where it was until a movement picks a direction", () => {
    const wobble = moveLock(start, [0.505, 0.504], 0.01);
    expect(wobble.axis).toBeNull();
    expect(lockedCorner(wobble, [0.505, 0.504])).toEqual([0.5, 0.5]);
  });

  it("moves only sideways after a sideways movement", () => {
    const lock = moveLock(start, [0.6, 0.52], 0.01);
    expect(lockedCorner(lock, [0.6, 0.52])).toEqual([0.6, 0.5]);
  });

  it("moves only up and down after a vertical movement", () => {
    const lock = moveLock(start, [0.48, 0.3], 0.01);
    expect(lockedCorner(lock, [0.48, 0.3])).toEqual([0.5, 0.3]);
  });

  it("keeps the direction, however the pointer moves later", () => {
    const lock = moveLock(start, [0.6, 0.5], 0.01);
    expect(moveLock(lock, [0.6, 0.9], 0.01)).toBe(lock);
    expect(lockedCorner(lock, [0.6, 0.9])).toEqual([0.6, 0.5]);
  });

  it("follows the pointer without a lock", () => {
    expect(lockedCorner(null, [0.1, 0.9])).toEqual([0.1, 0.9]);
  });
});

describe("vertex lock", () => {
  it("is off without Shift, and dropped when Shift is released", () => {
    const lock = lockCorner([0.5, 0.5]);
    expect(
      nextVertexLock(null, false, [0.5, 0.5], [0.5, 0.5], [0.6, 0.5], 0.01),
    ).toBeNull();
    expect(
      nextVertexLock(lock, false, [0.5, 0.5], [0.5, 0.5], [0.6, 0.5], 0.01),
    ).toBeNull();
  });

  it("holds the vertex until the pointer moves, even when they are apart", () => {
    const lock = nextVertexLock(
      null,
      true,
      [1, 0.5],
      [1.4, 0.7],
      [1.4, 0.7],
      0.01,
    );
    expect(lock?.axis).toBeNull();
    expect(lockedCorner(lock, [1.4, 0.7])).toEqual([1, 0.5]);
    const moved = nextVertexLock(
      lock,
      true,
      [1, 0.5],
      [1.4, 0.7],
      [1.4, 0.8],
      0.01,
    );
    expect(lockedCorner(moved, [1.4, 0.8])).toEqual([1, 0.8]);
  });
});
