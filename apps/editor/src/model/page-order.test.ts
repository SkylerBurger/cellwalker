import { describe, expect, it } from "vitest";
import { isPageOrderOf, moveStripItem } from "./page-order.js";
import { buildStrip } from "./strip.js";
import {
  deepFreeze,
  files,
  makeDoc,
  narrow,
  rect,
  view,
} from "./test-helpers.js";

function move(views: string[][], order: string[], from: number, to: number) {
  const doc = deepFreeze(
    makeDoc(
      [...new Set(views.flat())].map(narrow),
      views.map((v) => view(v, [rect(0, 0, 9, 9, { id: v.join("+") })])),
    ),
  );
  const strip = (walkthrough: typeof doc, archiveOrder: readonly string[]) =>
    buildStrip({ walkthrough, archiveOrder, sizes: new Map() });
  const items = strip(doc, order);
  const result = moveStripItem(doc, order, items, from, to);
  return {
    ...result,
    doc,
    views: files(result.walkthrough),
    before: items.map((i) => i.key),
    after: strip(result.walkthrough, result.pageOrder).map((i) => i.key),
  };
}

describe("moveStripItem", () => {
  it("moves a spread whole, with its cells", () => {
    const r = move([["a"], ["b", "c"], ["d"]], ["a", "b", "c", "d"], 1, 2);
    expect(r.views).toEqual([["a"], ["d"], ["b", "c"]]);
    expect(r.pageOrder).toEqual(["a", "d", "b", "c"]);
    expect(r.walkthrough.views[2]).toBe(r.doc.views[1]);
  });

  it.each([
    ["around the spread", ["a", "b", "c", "d", "e", "f", "g"]],
    ["inside the spread", ["a", "b", "c", "e", "g", "d", "f"]],
  ])("shows every item where it was dropped, unused pages %s", (_, order) => {
    const views = [["b"], ["c", "d"], ["f"]];
    for (let from = 0; from < 6; from++) {
      for (let to = 0; to < 6; to++) {
        const r = move(views, order, from, to);
        const key = r.before[from]!;
        const expected = r.before.toSpliced(from, 1).toSpliced(to, 0, key);
        expect(r.after, `${from} to ${to}`).toEqual(expected);
        expect(isPageOrderOf(r.pageOrder, order)).toBe(true);
      }
    }
  });

  it("moves only the dragged page when the views are in another order", () => {
    const r = move([["c"], ["a"], ["b"]], ["a", "b", "c"], 2, 0);
    expect(r.views).toEqual([["b"], ["c"], ["a"]]);
    expect(r.pageOrder).toEqual(["b", "a", "c"]);
  });

  it("leaves a page that another view also shows in place", () => {
    const r = move([["a"], ["b"], ["a"]], ["a", "b"], 2, 0);
    expect(r.views).toEqual([["a"], ["a"], ["b"]]);
    expect(r.pageOrder).toEqual(["a", "b"]);
  });

  it("keeps the keys of views of one page apart when they swap", () => {
    const r = move([["a"], ["a"]], ["a"], 0, 1);
    expect(new Set(r.before).size).toBe(2);
    expect(r.after).toEqual(r.before.toReversed());
  });

  it("skips a view whose page is missing from the archive", () => {
    const r = move([["a"], ["gone"], ["b"], ["c"]], ["a", "b", "c"], 3, 2);
    expect(r.views).toEqual([["a"], ["gone"], ["c"], ["b"]]);
    expect(r.pageOrder).toEqual(["a", "c", "b"]);
  });
});
