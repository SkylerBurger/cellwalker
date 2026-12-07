import { expect, test } from "vitest";
import { FORMAT_VERSION } from "./index.js";

test("exports FORMAT_VERSION", () => {
  expect(FORMAT_VERSION).toBe("0.1");
});
