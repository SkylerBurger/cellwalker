import { describe, expect, it } from "vitest";
import { alignTo } from "./axis-lock.js";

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
