import { WritableWalkthroughSchema } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import { collectCellIds } from "./cell-ids.js";
import { repairDuplicates } from "./repair.js";
import { deepFreeze, makeDoc, narrow, rect, view } from "./test-helpers.js";

const allIds = (doc: ReturnType<typeof makeDoc>) =>
  doc.views.flatMap((v) => [
    ...(v.id === undefined ? [] : [v.id]),
    ...v.cells.flatMap((c) => (c.id === undefined ? [] : [c.id])),
  ]);

describe("repairDuplicates", () => {
  it("returns the same object when nothing is repeated", () => {
    const doc = deepFreeze(
      makeDoc(
        [narrow("a.png"), narrow("b.png")],
        [
          { ...view(["a.png"]), id: "v1" },
          { ...view(["b.png"], [rect(0, 0, 1, 1, { id: "c1" })]), id: "v2" },
        ],
      ),
    );
    const result = repairDuplicates(doc);
    expect(result.walkthrough).toBe(doc);
    expect(result.counts).toEqual({ viewIds: 0, cellIds: 0, pages: 0 });
  });

  it("gives later duplicate view ids fresh ones and keeps the first", () => {
    const doc = deepFreeze(
      makeDoc(
        [narrow("a.png"), narrow("b.png"), narrow("c.png")],
        [
          { ...view(["a.png"]), id: "v" },
          { ...view(["b.png"]), id: "v" },
          { ...view(["c.png"]), id: "v" },
        ],
      ),
    );
    const { walkthrough, counts } = repairDuplicates(doc);
    expect(counts.viewIds).toBe(2);
    expect(walkthrough.views[0]!.id).toBe("v");
    expect(new Set(allIds(walkthrough)).size).toBe(3);
    expect(walkthrough.views.map((v) => v.pages)).toEqual([
      ["a.png"],
      ["b.png"],
      ["c.png"],
    ]);
    expect(WritableWalkthroughSchema.safeParse(walkthrough).success).toBe(true);
  });

  it("drops repeated page files and keeps the first", () => {
    const doc = deepFreeze(
      makeDoc(
        [narrow("a.png"), { ...narrow("a.png"), width: 999 }, narrow("b.png")],
        [view(["a.png"]), view(["b.png"])],
      ),
    );
    const { walkthrough, counts } = repairDuplicates(doc);
    expect(counts.pages).toBe(1);
    expect(walkthrough.pages).toEqual([narrow("a.png"), narrow("b.png")]);
    expect(WritableWalkthroughSchema.safeParse(walkthrough).success).toBe(true);
  });

  it("keeps ids unique across views and cells", () => {
    const doc = deepFreeze(
      makeDoc(
        [narrow("a.png"), narrow("b.png")],
        [
          {
            ...view(["a.png"], [rect(0, 0, 1, 1, { id: "x" })]),
            id: "x", // same as its cell, which comes later
          },
          {
            ...view(
              ["b.png"],
              [
                rect(0, 0, 1, 1, { id: "x" }),
                rect(0, 0, 1, 1, { id: "y" }),
                rect(0, 0, 1, 1),
              ],
            ),
            id: "y",
          },
        ],
      ),
    );
    const { walkthrough, counts } = repairDuplicates(doc);
    expect(counts).toEqual({ viewIds: 0, cellIds: 3, pages: 0 });
    // Document order: the views keep "x" and "y"; the three cells repeating them change.
    expect(walkthrough.views[0]!.id).toBe("x");
    const ids = allIds(walkthrough);
    expect(ids).toHaveLength(5); // the idless cell has none yet
    expect(new Set(ids).size).toBe(ids.length);
    expect(collectCellIds(walkthrough).has("x")).toBe(false);
    expect(collectCellIds(walkthrough).has("y")).toBe(false);
    expect(WritableWalkthroughSchema.safeParse(walkthrough).success).toBe(true);
  });

  it("leaves views that need no change as they are", () => {
    const doc = deepFreeze(
      makeDoc(
        [narrow("a.png"), narrow("b.png")],
        [
          { ...view(["a.png"]), id: "v" },
          { ...view(["b.png"]), id: "v" },
        ],
      ),
    );
    const { walkthrough } = repairDuplicates(doc);
    expect(walkthrough.views[0]).toBe(doc.views[0]);
  });
});
