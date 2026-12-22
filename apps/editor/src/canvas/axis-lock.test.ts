import { describe, expect, it } from "vitest";
import { alignTo, lockCorner, lockedCorner, moveLock } from "./axis-lock.js";

describe("alignTo", () => {
  it("keeps the direction the point is further along", () => {
    expect(alignTo([0.2, 0.2], [0.6, 0.3])).toEqual([0.6, 0.2]);
    expect(alignTo([0.2, 0.2], [0.1, 0.9])).toEqual([0.2, 0.9]);
    expect(alignTo([0.5, 0.5], [0.1, 0.4])).toEqual([0.1, 0.5]);
  });

  it("is horizontal on a tie", () => {
    expect(alignTo([0, 0], [0.5, 0.5])).toEqual([0.5, 0]);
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
