import { describe, expect, it } from "vitest";
import {
  clampWidth,
  movedWidth,
  PANEL_WIDTH_LIMITS,
  sameWidth,
  widthAfterKey,
  widthLimits,
} from "./panel-width.js";

const limits = { min: 11, max: 28 };

describe("widthLimits", () => {
  it("gives the full range in a wide window", () => {
    expect(widthLimits("pages", 120)).toEqual(PANEL_WIDTH_LIMITS.pages);
    expect(widthLimits("side", 120)).toEqual(PANEL_WIDTH_LIMITS.side);
  });

  it("lowers the maximum in a small window", () => {
    expect(widthLimits("pages", 60)).toEqual({ min: 11, max: 18 });
  });

  it("never puts the maximum below the minimum", () => {
    expect(widthLimits("side", 20)).toEqual({ min: 14, max: 14 });
  });
});

describe("clampWidth", () => {
  it.each([
    [5, 11],
    [20, 20],
    [40, 28],
  ])("turns %d into %d", (width, expected) => {
    expect(clampWidth(width, limits)).toBe(expected);
  });
});

describe("sameWidth", () => {
  it("ignores rounding, but not a one pixel change", () => {
    expect(sameWidth(18, 18.01)).toBe(true);
    expect(sameWidth(18, 18 + 1 / 16)).toBe(false);
  });
});

describe("movedWidth", () => {
  it("widens the pages panel and narrows the side panel on a move right", () => {
    expect(movedWidth("pages", 16, 2, limits)).toBe(18);
    expect(movedWidth("side", 16, 2, limits)).toBe(14);
  });

  it("stops at the limits", () => {
    expect(movedWidth("pages", 16, 50, limits)).toBe(28);
    expect(movedWidth("side", 16, 50, limits)).toBe(11);
  });
});

describe("widthAfterKey", () => {
  it.each([
    ["pages", "ArrowRight", 17],
    ["pages", "ArrowLeft", 15],
    ["side", "ArrowRight", 15],
    ["side", "ArrowLeft", 17],
    ["pages", "Home", 11],
    ["side", "End", 28],
  ] as const)("%s: %s gives %d", (panel, key, expected) => {
    expect(widthAfterKey(panel, key, 16, limits)).toBe(expected);
  });

  it.each(["ArrowUp", "Enter", "a"])("ignores %s", (key) => {
    expect(widthAfterKey("pages", key, 16, limits)).toBeNull();
  });
});
