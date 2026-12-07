import { expect, test } from "vitest";
import { WALKTHROUGH_ENTRY } from "./index.js";

test("exports WALKTHROUGH_ENTRY", () => {
  expect(WALKTHROUGH_ENTRY).toBe("walkthrough.json");
});
