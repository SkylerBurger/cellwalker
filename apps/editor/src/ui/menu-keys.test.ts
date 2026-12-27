import { describe, expect, it } from "vitest";
import { menuKeyTarget } from "./menu-keys.js";

describe("menuKeyTarget", () => {
  it("moves down and up", () => {
    expect(menuKeyTarget("ArrowDown", 1, 5)).toBe(2);
    expect(menuKeyTarget("ArrowUp", 2, 5)).toBe(1);
  });

  it("wraps at both ends", () => {
    expect(menuKeyTarget("ArrowDown", 4, 5)).toBe(0);
    expect(menuKeyTarget("ArrowUp", 0, 5)).toBe(4);
  });

  it("jumps to the ends", () => {
    expect(menuKeyTarget("Home", 3, 5)).toBe(0);
    expect(menuKeyTarget("End", 1, 5)).toBe(4);
  });

  it("enters the menu when no item has focus", () => {
    expect(menuKeyTarget("ArrowDown", -1, 5)).toBe(0);
    expect(menuKeyTarget("ArrowUp", -1, 5)).toBe(4);
  });

  it("ignores other keys and empty menus", () => {
    expect(menuKeyTarget("Delete", 1, 5)).toBeNull();
    expect(menuKeyTarget("ArrowDown", -1, 0)).toBeNull();
  });
});
