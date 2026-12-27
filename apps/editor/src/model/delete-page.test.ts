import { describe, expect, it } from "vitest";
import { deletePage, deletePageBlock } from "./delete-page.js";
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

describe("deletePageBlock", () => {
  const doc = makeDoc(["a", "b", "c", "gone"].map(narrow), [
    view(["a"]),
    view(["b", "c"]),
    view(["b"]),
    view(["gone"]),
  ]);
  const order = ["a", "b", "c", "unused"];

  it("allows single pages and pages that no view shows", () => {
    expect(deletePageBlock(doc, order, "a")).toBeNull();
    expect(deletePageBlock(doc, order, "unused")).toBeNull();
  });

  it("wants a spread split first, even if another view shows the page alone", () => {
    expect(deletePageBlock(doc, order, "b")).toBe("spread");
    expect(deletePageBlock(doc, order, "c")).toBe("spread");
  });

  it("refuses a page that is not in the comic", () => {
    expect(deletePageBlock(doc, order, "gone")).toBe("missing");
  });

  it("refuses the comic's last page", () => {
    expect(deletePageBlock(doc, ["a"], "a")).toBe("last-page");
  });
});

describe("deletePage", () => {
  it("removes the page, its view and its cells, and nothing else", () => {
    const doc = deepFreeze(
      makeDoc(
        ["a", "b", "c", "d"].map(narrow),
        [
          view(["a"], [cell]),
          view(["b"], [cell, cell]),
          view(["c", "d"], [cell]),
        ],
        { custom: true },
      ),
    );
    const order = deepFreeze(["d", "b", "a", "c"]);
    const result = deletePage(doc, order, "b");
    expect(result.pageOrder).toEqual(["d", "a", "c"]);
    expect(result.walkthrough.pages.map((p) => p.file)).toEqual([
      "a",
      "c",
      "d",
    ]);
    expect(files(result.walkthrough)).toEqual([["a"], ["c", "d"]]);
    expect(result.walkthrough.views[0]).toBe(doc.views[0]);
    expect(result.walkthrough.views[1]).toBe(doc.views[2]);
    expect(result.walkthrough).toHaveProperty("custom", true);
    expect(result.removedCells).toBe(2);
    expectValid(result.walkthrough);
  });

  it("removes every view of the page and counts all their cells", () => {
    const doc = makeDoc(["a", "b"].map(narrow), [
      view(["a"], [cell]),
      view(["b"]),
      view(["a"], [cell, cell]),
    ]);
    const result = deletePage(doc, ["a", "b"], "a");
    expect(files(result.walkthrough)).toEqual([["b"]]);
    expect(result.removedCells).toBe(3);
  });

  it("deletes a page that no view shows, listed or not", () => {
    const doc = makeDoc(["a", "listed"].map(narrow), [view(["a"])]);
    const order = ["a", "listed", "unlisted"];
    const listed = deletePage(doc, order, "listed");
    expect(listed.walkthrough.pages.map((p) => p.file)).toEqual(["a"]);
    expect(listed.pageOrder).toEqual(["a", "unlisted"]);
    const unlisted = deletePage(doc, order, "unlisted");
    expect(unlisted.walkthrough).toEqual(doc);
    expect(unlisted.pageOrder).toEqual(["a", "listed"]);
    expect(unlisted.removedCells).toBe(0);
  });

  it("can remove the last view while other pages remain", () => {
    const doc = makeDoc([narrow("a")], [view(["a"])]);
    const result = deletePage(doc, ["a", "unused"], "a");
    expect(result.walkthrough.views).toEqual([]);
    expectValid(result.walkthrough);
  });

  it("throws if the page can't be deleted", () => {
    const doc = makeDoc(["a", "b"].map(narrow), [view(["a", "b"])]);
    expect(() => deletePage(doc, ["a", "b"], "a")).toThrow(RangeError);
  });
});
