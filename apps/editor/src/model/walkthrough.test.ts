import { FORMAT_VERSION } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import {
  addPageAsView,
  createWalkthrough,
  unusedPages,
} from "./walkthrough.js";
import {
  deepFreeze,
  expectValid,
  files,
  makeDoc,
  narrow,
  rect,
  square,
  view,
} from "./test-helpers.js";

describe("createWalkthrough", () => {
  it("lists every page and makes one empty single view per page", () => {
    const pages = [narrow("a.jpg"), square("b.jpg"), narrow("c.jpg")];
    const doc = createWalkthrough(deepFreeze(pages));
    expect(doc.format).toBe("cellwalker-walkthrough");
    expect(doc.version).toBe(FORMAT_VERSION);
    expect(doc.pages).toEqual(pages);
    expect(doc.views).toEqual([
      { pages: ["a.jpg"], cells: [] },
      { pages: ["b.jpg"], cells: [] },
      { pages: ["c.jpg"], cells: [] },
    ]);
    expect("readingDirection" in doc).toBe(false);
    expectValid(doc);
  });

  it("handles no pages and rejects duplicate files", () => {
    expectValid(createWalkthrough([]));
    expect(() => createWalkthrough([narrow("a"), narrow("a")])).toThrow(
      RangeError,
    );
  });
});

describe("unusedPages", () => {
  it("returns archive pages in no view, in archive order", () => {
    const doc = makeDoc(
      [narrow("a"), narrow("b"), narrow("c")],
      [view(["c"]), view(["a"])],
    );
    expect(unusedPages(doc, ["a", "b", "c", "d"])).toEqual(["b", "d"]);
  });

  it("counts a page used inside a spread as used", () => {
    const doc = makeDoc([narrow("a"), narrow("b")], [view(["a", "b"])]);
    expect(unusedPages(doc, ["a", "b"])).toEqual([]);
  });
});

describe("addPageAsView", () => {
  const archive = ["a", "b", "c", "d", "e"];
  const pagesAll = archive.map(narrow);

  it("inserts after the view of the nearest preceding used page", () => {
    const doc = deepFreeze(
      makeDoc(pagesAll, [view(["a"]), view(["c"]), view(["e"])]),
    );
    const { walkthrough, removedCells } = addPageAsView(
      doc,
      narrow("d"),
      archive,
    );
    expect(removedCells).toBe(0);
    expect(files(walkthrough)).toEqual([["a"], ["c"], ["d"], ["e"]]);
    expect(walkthrough.views[2]).toEqual({ pages: ["d"], cells: [] });
    expect(walkthrough.views[0]).toBe(doc.views[0]);
    expect(walkthrough.pages).toBe(doc.pages);
    expectValid(walkthrough);
  });

  it("skips unused preceding pages", () => {
    const doc = makeDoc(pagesAll, [view(["a"]), view(["e"])]);
    const { walkthrough } = addPageAsView(doc, narrow("d"), archive);
    expect(files(walkthrough)).toEqual([["a"], ["d"], ["e"]]);
  });

  it("goes at the start when no preceding page is used", () => {
    const doc = makeDoc(pagesAll, [view(["c"]), view(["e"])]);
    const { walkthrough } = addPageAsView(doc, narrow("b"), archive);
    expect(files(walkthrough)).toEqual([["b"], ["c"], ["e"]]);
  });

  it("goes after the LAST view holding the preceding page", () => {
    const doc = makeDoc(pagesAll, [view(["a", "b"]), view(["b"]), view(["e"])]);
    const { walkthrough } = addPageAsView(doc, narrow("d"), archive);
    expect(files(walkthrough)).toEqual([["a", "b"], ["b"], ["d"], ["e"]]);
  });

  it("lists an unlisted page in pages", () => {
    const doc = makeDoc([narrow("a")], [view(["a"], [rect(0, 0, 0.1, 0.1)])]);
    const { walkthrough } = addPageAsView(deepFreeze(doc), square("b"), [
      "a",
      "b",
    ]);
    expect(walkthrough.pages.map((p) => p.file)).toEqual(["a", "b"]);
    expect(files(walkthrough)).toEqual([["a"], ["b"]]);
    expectValid(walkthrough);
  });

  it("rejects pages already in a view or missing from the archive", () => {
    const doc = makeDoc(pagesAll, [view(["a"])]);
    expect(() => addPageAsView(doc, narrow("a"), archive)).toThrow(RangeError);
    expect(() => addPageAsView(doc, narrow("zzz"), archive)).toThrow(
      RangeError,
    );
  });
});
