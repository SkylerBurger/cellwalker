import { describe, expect, it } from "vitest";
import { autoPair } from "./edits.js";
import { layoutKind } from "./layout.js";
import { makeDoc, narrow, square, view, wide } from "./test-helpers.js";

describe("layoutKind", () => {
  const doc = makeDoc(
    [narrow("a"), narrow("b"), wide("w"), square("s")],
    [view(["a"]), view(["b"]), view(["w"]), view(["s"])],
  );

  it("tells single, wide and paired views apart", () => {
    expect(doc.views.map((v) => layoutKind(doc, v))).toEqual([
      "single",
      "single",
      "wide",
      "single", // square is not wide
    ]);
    expect(layoutKind(doc, { pages: ["a", "w"] })).toBe("pair");
  });

  it("treats a page the walkthrough does not list as single", () => {
    expect(layoutKind(doc, { pages: ["nope"] })).toBe("single");
  });

  it("agrees with what auto-pair keeps single", () => {
    const { walkthrough } = autoPair(doc, { leadingSingles: 0 });
    expect(walkthrough.views.map((v) => layoutKind(walkthrough, v))).toEqual([
      "pair",
      "wide",
      "single",
    ]);
  });
});
