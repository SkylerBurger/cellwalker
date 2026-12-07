import { expect, test } from "vitest";
import { clamp } from "./index.js";

test("exports clamp", () => {
  expect(clamp(5, 0, 3)).toBe(3);
});
