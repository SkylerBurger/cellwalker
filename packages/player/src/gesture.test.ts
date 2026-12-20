import { describe, expect, it } from "vitest";
import {
  SWIPE_MIN_TRAVEL,
  TAP_MAX_DURATION,
  TAP_MAX_TRAVEL,
  classifyGesture,
} from "./gesture.js";

describe("classifyGesture", () => {
  it("is a tap for a short, brief press of any pointer type", () => {
    for (const type of ["mouse", "touch", "pen"]) {
      expect(classifyGesture(0, 0, 100, type)).toBe("tap");
    }
    expect(classifyGesture(TAP_MAX_TRAVEL, 0, TAP_MAX_DURATION, "touch")).toBe(
      "tap",
    );
    expect(classifyGesture(6, 8, 100, "touch")).toBe("tap");
  });

  it("is not a tap when it moves or lingers too much", () => {
    expect(classifyGesture(TAP_MAX_TRAVEL + 1, 0, 100, "mouse")).toBeNull();
    expect(classifyGesture(8, 8, 100, "mouse")).toBeNull();
    expect(classifyGesture(0, 0, TAP_MAX_DURATION + 1, "touch")).toBeNull();
  });

  it("swipes left and right with touch and pen", () => {
    for (const type of ["touch", "pen"]) {
      expect(classifyGesture(-SWIPE_MIN_TRAVEL, 0, 200, type)).toBe(
        "swipe-left",
      );
      expect(classifyGesture(SWIPE_MIN_TRAVEL, 0, 200, type)).toBe(
        "swipe-right",
      );
    }
  });

  it("does not swipe with a mouse", () => {
    expect(classifyGesture(-200, 0, 200, "mouse")).toBeNull();
  });

  it("does not swipe short, slow-vertical or diagonal", () => {
    expect(classifyGesture(SWIPE_MIN_TRAVEL - 1, 0, 200, "touch")).toBeNull();
    expect(classifyGesture(0, 200, 200, "touch")).toBeNull();
    expect(classifyGesture(60, 50, 200, "touch")).toBeNull();
    expect(classifyGesture(60, 31, 200, "touch")).toBeNull();
  });

  it("swipes however long it takes", () => {
    expect(classifyGesture(-100, 0, 5000, "touch")).toBe("swipe-left");
  });

  it("never reports a swipe that also qualifies as a tap", () => {
    for (let dx = -60; dx <= 60; dx += 1) {
      const kind = classifyGesture(dx, 0, 100, "touch");
      if (kind === "tap") expect(Math.abs(dx)).toBeLessThan(SWIPE_MIN_TRAVEL);
    }
  });
});

describe("classifyGesture while zoomed", () => {
  it("never swipes", () => {
    expect(classifyGesture(-200, 0, 200, "touch", 2)).toBeNull();
    expect(classifyGesture(-200, 0, 200, "touch", 1)).toBe("swipe-left");
  });

  it("scales tap travel by the zoom", () => {
    expect(classifyGesture(5, 0, 100, "touch", 2)).toBe("tap");
    expect(classifyGesture(6, 0, 100, "touch", 2)).toBeNull();
    expect(classifyGesture(6, 0, 100, "touch", 1)).toBe("tap");
  });
});
