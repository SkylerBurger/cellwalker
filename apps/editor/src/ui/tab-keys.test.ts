import { describe, expect, it } from "vitest";
import { tabKeyTarget } from "./tab-keys.js";

describe("tabKeyTarget", () => {
  it("moves right and left", () => {
    expect(tabKeyTarget("ArrowRight", 0, 3)).toBe(1);
    expect(tabKeyTarget("ArrowLeft", 2, 3)).toBe(1);
  });

  it("wraps at both ends", () => {
    expect(tabKeyTarget("ArrowRight", 2, 3)).toBe(0);
    expect(tabKeyTarget("ArrowLeft", 0, 3)).toBe(2);
  });

  it("jumps to the ends", () => {
    expect(tabKeyTarget("Home", 2, 3)).toBe(0);
    expect(tabKeyTarget("End", 0, 3)).toBe(2);
  });

  it("stays on a lone tab", () => {
    expect(tabKeyTarget("ArrowRight", 0, 1)).toBe(0);
    expect(tabKeyTarget("ArrowLeft", 0, 1)).toBe(0);
  });

  it("ignores other keys and empty rows", () => {
    expect(tabKeyTarget("ArrowDown", 1, 3)).toBeNull();
    expect(tabKeyTarget("Delete", 1, 3)).toBeNull();
    expect(tabKeyTarget("Home", 0, 0)).toBeNull();
  });
});
