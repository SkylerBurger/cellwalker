import { describe, expect, it } from "vitest";
import {
  blankPageSizes,
  insertPageAsView,
  pageInsertionIndex,
} from "./blank-pages.js";
import { isPageOrderOf } from "./page-order.js";
import { makeDoc, narrow, rect, view } from "./test-helpers.js";

describe("pageInsertionIndex", () => {
  const doc = makeDoc(["a", "b", "c", "gone"].map(narrow), [
    view(["a"]),
    view(["b", "c"]),
    view(["gone"]),
  ]);
  const order = ["a", "b", "c", "d"];

  it("goes around the whole view", () => {
    expect(pageInsertionIndex(doc, order, 1, "before")).toBe(1);
    expect(pageInsertionIndex(doc, order, 1, "after")).toBe(3);
    expect(pageInsertionIndex(doc, order, 0, "before")).toBe(0);
  });

  it("follows the view before it if the view's pages are missing", () => {
    expect(pageInsertionIndex(doc, order, 2, "before")).toBe(3);
    expect(pageInsertionIndex(doc, order, 2, "after")).toBe(3);
    expect(pageInsertionIndex(doc, ["d"], 2, "after")).toBe(0);
  });
});

describe("blankPageSizes", () => {
  const sizes = {
    a: { width: 100, height: 200 },
    b: { width: 110, height: 210 },
    w: { width: 400, height: 205 },
    x: { width: 500, height: 206 },
  };
  const options = (
    order: string[],
    index: number,
    side: "before" | "after" = "after",
  ) =>
    blankPageSizes(
      order,
      (file) => sizes[file as keyof typeof sizes] ?? null,
      index,
      side,
    );

  it("offers the nearest page of each kind", () => {
    expect(options(["a", "w", "b", "x"], 4)).toEqual({
      single: sizes.b,
      wide: sizes.x,
    });
    expect(options(["a", "w", "x", "b"], 1)).toEqual({
      single: sizes.a,
      wide: sizes.w,
    });
  });

  it("prefers the page of the chosen view when two are as near", () => {
    expect(options(["a", "b"], 1, "after")?.single).toEqual(sizes.a);
    expect(options(["a", "b"], 1, "before")?.single).toEqual(sizes.b);
  });

  it("works out the kind the book does not have", () => {
    expect(options(["a"], 1)?.wide).toEqual({ width: 200, height: 200 });
    expect(options(["w"], 0)?.single).toEqual({ width: 200, height: 205 });
  });

  it("skips unknown sizes, and is null if all are unknown", () => {
    expect(options(["a", "?", "?"], 3)?.single).toEqual(sizes.a);
    expect(options(["?"], 1)).toBeNull();
    expect(options([], 0)).toBeNull();
  });
});

describe("insertPageAsView", () => {
  it("adds one view and leaves the others and their cells alone", () => {
    const spread = view(["a", "b"], [rect(0, 0, 10, 10)]);
    const doc = makeDoc(["a", "b"].map(narrow), [spread]);
    const result = insertPageAsView(
      doc,
      ["a", "b"],
      { file: "new", width: 5, height: 6 },
      { viewIndex: 0, side: "before", pageIndex: 0 },
    );
    expect(result.viewIndex).toBe(0);
    expect(result.pageOrder).toEqual(["new", "a", "b"]);
    expect(result.walkthrough.views[0]).toEqual({ pages: ["new"], cells: [] });
    expect(result.walkthrough.views[1]).toBe(spread);
    expect(result.walkthrough.pages.at(-1)).toEqual({
      file: "new",
      width: 5,
      height: 6,
    });
  });

  it("refuses a page the book already has", () => {
    const doc = makeDoc([narrow("a")], [view(["a"])]);
    expect(() =>
      insertPageAsView(
        doc,
        ["a"],
        { file: "a", width: 1, height: 1 },
        { viewIndex: 0, side: "after", pageIndex: 1 },
      ),
    ).toThrow(RangeError);
  });
});

describe("isPageOrderOf with optional pages", () => {
  it("lets only the optional pages come and go", () => {
    const blank = new Set(["blank"]);
    expect(isPageOrderOf(["b", "blank", "a"], ["a", "b"], blank)).toBe(true);
    expect(isPageOrderOf(["a", "b"], ["a", "blank", "b"], blank)).toBe(true);
    expect(isPageOrderOf(["a", "blank"], ["a", "b"], blank)).toBe(false);
    expect(isPageOrderOf(["a", "b", "c"], ["a", "b"], blank)).toBe(false);
    expect(isPageOrderOf(["a", "a"], ["a", "blank"], blank)).toBe(false);
  });
});
