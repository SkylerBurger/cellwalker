import { describe, expect, it } from "vitest";
import { leaveOutBlock, leavePageOut } from "./leave-out.js";
import {
  deepFreeze,
  expectValid,
  files,
  makeDoc,
  narrow,
  rect,
  view,
} from "./test-helpers.js";

const cell = rect(0, 0, 0.2, 0.2);

describe("leaveOutBlock", () => {
  const doc = makeDoc(["a", "b", "c", "gone"].map(narrow), [
    view(["a"]),
    view(["b", "c"]),
    view(["b"]),
    view(["gone"]),
  ]);
  const order = ["a", "b", "c", "unused"];

  it("allows a single page", () => {
    expect(leaveOutBlock(doc, order, "a")).toBeNull();
  });

  it("wants a spread split first, even if another view shows the page alone", () => {
    expect(leaveOutBlock(doc, order, "b")).toBe("spread");
    expect(leaveOutBlock(doc, order, "c")).toBe("spread");
  });

  it("refuses a page that is not in the comic or not in a view", () => {
    expect(leaveOutBlock(doc, order, "gone")).toBe("missing");
    expect(leaveOutBlock(doc, order, "unused")).toBe("unused");
  });

  it("refuses the only page left, however many views show it", () => {
    const once = makeDoc([narrow("a")], [view(["a"])]);
    const twice = makeDoc([narrow("a")], [view(["a"]), view(["a"])]);
    expect(leaveOutBlock(once, order, "a")).toBe("last-view");
    expect(leaveOutBlock(twice, order, "a")).toBe("last-view");
  });

  it("does not count views that can't play, as the comic lacks a page", () => {
    const pages = ["a", "b", "gone"].map(narrow);
    const single = makeDoc(pages, [view(["a"]), view(["gone"])]);
    const spread = makeDoc(pages, [view(["a"]), view(["b", "gone"])]);
    expect(leaveOutBlock(single, order, "a")).toBe("last-view");
    expect(leaveOutBlock(spread, order, "a")).toBe("last-view");
  });
});

describe("leavePageOut", () => {
  it("removes every view of the page with its cells, and nothing else", () => {
    const doc = deepFreeze(
      makeDoc(
        ["a", "b", "c", "d"].map(narrow),
        [
          view(["b"], [cell]),
          view(["a"], [cell]),
          view(["b"], [cell, cell]),
          view(["c", "d"], [cell]),
        ],
        { custom: true },
      ),
    );
    const result = leavePageOut(doc, ["a", "b", "c", "d"], "b");
    expect(files(result.walkthrough)).toEqual([["a"], ["c", "d"]]);
    expect(result.walkthrough.views[0]).toBe(doc.views[1]);
    expect(result.walkthrough.views[1]).toBe(doc.views[3]);
    expect(result.walkthrough.pages).toBe(doc.pages);
    expect(result.walkthrough).toHaveProperty("custom", true);
    expect(result.removedCells).toBe(3);
    expectValid(result.walkthrough);
  });

  it("throws if the page can't be left out", () => {
    const doc = makeDoc(["a", "b"].map(narrow), [view(["a", "b"])]);
    expect(() => leavePageOut(doc, ["a", "b"], "a")).toThrow(RangeError);
  });
});
