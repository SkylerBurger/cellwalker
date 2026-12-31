import { describe, expect, it } from "vitest";
import { barFits } from "./bar-size.js";

describe("barFits", () => {
  it("fits between the panels with a gap", () => {
    expect(barFits(584, 1200, { left: 300, right: 900 })).toBe(true);
    expect(barFits(585, 1200, { left: 300, right: 900 })).toBe(false);
  });

  it("goes by the wider panel, as the bar is centred on the window", () => {
    expect(barFits(500, 1200, { left: 0, right: 800 })).toBe(false);
    expect(barFits(500, 1200, { left: 400, right: 1200 })).toBe(false);
  });
});
