import { expect, test } from "vitest";
import { PLAYER_VERSION } from "./index.js";

test("exports PLAYER_VERSION", () => {
  expect(PLAYER_VERSION).toBe("0.0.0");
});
