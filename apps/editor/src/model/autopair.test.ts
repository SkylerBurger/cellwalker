import type { Cell, Walkthrough } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import { autoPair } from "./edits.js";
import {
  deepFreeze,
  expectValid,
  files,
  makeDoc,
  narrow,
  page,
  rect,
  rounded,
  view,
  wide,
} from "./test-helpers.js";

const names = ["1", "2", "3", "4", "5", "6"];
const portrait = names.map(narrow);
const book = (
  pagesList = portrait,
  extra: Record<string, unknown> = {},
): Walkthrough =>
  deepFreeze(
    makeDoc(
      pagesList,
      pagesList.map((p) => view([p.file])),
      extra,
    ),
  );

const layout = (doc: Walkthrough, leadingSingles?: number) =>
  files(autoPair(doc, { leadingSingles }).walkthrough);

describe("autoPair layout", () => {
  it("defaults to one leading single", () => {
    const { walkthrough, removedCells } = autoPair(book());
    expect(files(walkthrough)).toEqual([["1"], ["2", "3"], ["4", "5"], ["6"]]);
    expect(removedCells).toBe(0);
    expectValid(walkthrough);
  });

  it("supports 0, 1 and 2 leading singles", () => {
    expect(layout(book(), 0)).toEqual([
      ["1", "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
    expect(layout(book(), 1)).toEqual([["1"], ["2", "3"], ["4", "5"], ["6"]]);
    expect(layout(book(), 2)).toEqual([["1"], ["2"], ["3", "4"], ["5", "6"]]);
  });

  it("more leading singles than pages leaves all single", () => {
    expect(layout(book(), 99)).toEqual(names.map((n) => [n]));
  });

  it("rejects an invalid leadingSingles", () => {
    expect(() => autoPair(book(), { leadingSingles: -1 })).toThrow(RangeError);
    expect(() => autoPair(book(), { leadingSingles: 1.5 })).toThrow(RangeError);
  });

  it("keeps wide pages single and resumes after them", () => {
    const pagesW = [
      narrow("1"),
      narrow("2"),
      wide("3"),
      narrow("4"),
      narrow("5"),
      narrow("6"),
    ];
    // 2's partner would be wide, so 2 stays single.
    expect(layout(book(pagesW), 1)).toEqual([
      ["1"],
      ["2"],
      ["3"],
      ["4", "5"],
      ["6"],
    ]);
    // Wide page in the pair slot: 2 single, 3 single, then 4,5.
    expect(layout(book(pagesW), 0)).toEqual([
      ["1", "2"],
      ["3"],
      ["4", "5"],
      ["6"],
    ]);
  });

  it("counts a wide page inside the leading singles", () => {
    const pagesW = [narrow("1"), wide("2"), ...portrait.slice(2)];
    expect(layout(book(pagesW), 2)).toEqual([
      ["1"],
      ["2"],
      ["3", "4"],
      ["5", "6"],
    ]);
    const wideFirst = [wide("1"), ...portrait.slice(1)];
    expect(layout(book(wideFirst), 0)).toEqual([
      ["1"],
      ["2", "3"],
      ["4", "5"],
      ["6"],
    ]);
  });

  it("a page that is not wide is not treated as wide at equal size", () => {
    const squarePages = [page("1", 100, 100), page("2", 100, 100)];
    expect(layout(book(squarePages), 0)).toEqual([["1", "2"]]);
  });

  it("leaves a page single when its partner is the same file", () => {
    const doc = deepFreeze(
      makeDoc(
        [narrow("A"), narrow("B")],
        [view(["A"]), view(["A"]), view(["B"])],
      ),
    );
    const { walkthrough } = autoPair(doc, { leadingSingles: 0 });
    expect(files(walkthrough)).toEqual([["A"], ["A", "B"]]);
    expect(walkthrough.views[0]).toBe(doc.views[0]);
  });

  it("leaves pages that are in no view out", () => {
    const doc = deepFreeze(
      makeDoc(portrait, [view(["1"]), view(["3"]), view(["4"])]),
    );
    expect(layout(doc, 1)).toEqual([["1"], ["3", "4"]]);
  });

  it("follows reading order of the views, not the pages list", () => {
    const doc = deepFreeze(
      makeDoc(portrait.slice(0, 3), [view(["3"]), view(["1"]), view(["2"])]),
    );
    expect(layout(doc, 0)).toEqual([["3", "1"], ["2"]]);
  });

  it("handles empty and single-page books", () => {
    const empty = makeDoc([], []);
    expect(autoPair(empty).walkthrough).toBe(empty);
    const one = book([narrow("1")]);
    expect(autoPair(one).walkthrough).toBe(one);
  });

  it("throws RangeError for a page missing from pages", () => {
    const doc = makeDoc([narrow("1")], [view(["1"]), view(["2"])]);
    expect(() => autoPair(doc)).toThrow(RangeError);
  });
});

describe("autoPair cells", () => {
  const cell = (id: string, x: number): Cell => rect(x, 0.1, 0.1, 0.1, { id });

  it("moves cells with their pages when pairing singles", () => {
    const doc = deepFreeze(
      makeDoc(portrait.slice(0, 3), [
        view(["1"], [cell("c1", 0.1)]),
        view(["2"], [cell("c2", 0.1)]),
        view(["3"], [cell("c3", 0.1)]),
      ]),
    );
    const { walkthrough } = autoPair(doc, { leadingSingles: 1 });
    expect(walkthrough.views[0]).toBe(doc.views[0]);
    expect(rounded(walkthrough.views[1]!.cells)).toEqual([
      cell("c2", 0.1),
      cell("c3", 0.6),
    ]);
    expectValid(walkthrough);
  });

  it("moves cells with their pages in rtl", () => {
    const doc = deepFreeze(
      makeDoc(
        portrait.slice(0, 3),
        [
          view(["1"]),
          view(["2"], [cell("c2", 0.1)]),
          view(["3"], [cell("c3", 0.1)]),
        ],
        { readingDirection: "rtl" },
      ),
    );
    const { walkthrough } = autoPair(doc);
    // 2 is read first so it is on the right (offset 0.5); 3 is on the left.
    expect(rounded(walkthrough.views[1]!.cells)).toEqual([
      cell("c2", 0.6),
      cell("c3", 0.1),
    ]);
  });

  it("re-pairs existing spreads with a shift, keeping cells on their art", () => {
    const base = deepFreeze(
      makeDoc(portrait, [
        view(["1"], [cell("c1", 0.1)]),
        view(["2"], [cell("c2", 0.1)]),
        view(["3"], [cell("c3", 0.1)]),
        view(["4"], [cell("c4", 0.1)]),
        view(["5"]),
        view(["6"]),
      ]),
    );
    const one = autoPair(base, { leadingSingles: 1 }).walkthrough;
    expect(files(one)).toEqual([["1"], ["2", "3"], ["4", "5"], ["6"]]);
    // Shift to 0: every spread is re-paired.
    const zero = autoPair(one, { leadingSingles: 0 });
    expect(files(zero.walkthrough)).toEqual([
      ["1", "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
    expect(zero.removedCells).toBe(0);
    expect(rounded(zero.walkthrough.views[0]!.cells)).toEqual([
      cell("c1", 0.1),
      cell("c2", 0.6),
    ]);
    expect(rounded(zero.walkthrough.views[1]!.cells)).toEqual([
      cell("c3", 0.1),
      cell("c4", 0.6),
    ]);
    // Shift to 2.
    const two = autoPair(one, { leadingSingles: 2 }).walkthrough;
    expect(files(two)).toEqual([["1"], ["2"], ["3", "4"], ["5", "6"]]);
    expect(rounded(two.views[2]!.cells)).toEqual([
      cell("c3", 0.1),
      cell("c4", 0.6),
    ]);
    // Back to the original singles via the split path.
    expect(
      rounded(
        autoPair(zero.walkthrough, { leadingSingles: 1 }).walkthrough.views[1]!
          .cells,
      ),
    ).toEqual([cell("c2", 0.1), cell("c3", 0.6)]);
    expectValid(zero.walkthrough);
    expectValid(two);
  });

  it("is a no-op (same reference) when the layout already matches", () => {
    const paired = autoPair(book()).walkthrough;
    const again = autoPair(paired);
    expect(again.walkthrough).toBe(paired);
    expect(again.removedCells).toBe(0);
  });

  it("leaves matching views untouched, keeping gutter-crossing cells", () => {
    const cross = rect(0.4, 0, 0.2, 0.2, { id: "cross" });
    const doc = deepFreeze(
      makeDoc(portrait, [
        view(["1"]),
        view(["2", "3"], [cross]),
        view(["4", "5"], [cross]),
        view(["6"]),
      ]),
    );
    // leading 3: [1],[2],[3],[4,5],[6]. [4,5] matches and is kept as is.
    const { walkthrough, removedCells } = autoPair(doc, { leadingSingles: 3 });
    expect(files(walkthrough)).toEqual([
      ["1"],
      ["2"],
      ["3"],
      ["4", "5"],
      ["6"],
    ]);
    expect(walkthrough.views[3]).toBe(doc.views[2]);
    expect(walkthrough.views[0]).toBe(doc.views[0]);
    expect(walkthrough.views[4]).toBe(doc.views[3]);
    // The crossing cell of the split spread [2,3] is counted once, not twice.
    expect(removedCells).toBe(1);
    expect(walkthrough.views[1]!.cells).toEqual([]);
    expect(walkthrough.views[2]!.cells).toEqual([]);
  });

  it("counts removed cells once when a spread is re-paired", () => {
    const doc = deepFreeze(
      makeDoc(portrait, [
        view(["1"]),
        view(
          ["2", "3"],
          [
            rect(0.4, 0, 0.2, 0.2), // crossing
            {
              shape: { type: "blob", bounds: { x: 0, y: 0, w: 0.1, h: 0.1 } },
            },
            rect(0.1, 0, 0.1, 0.1, { id: "keep2" }),
            rect(0.6, 0, 0.1, 0.1, { id: "keep3" }),
          ],
        ),
        view(["4", "5"]),
        view(["6"]),
      ]),
    );
    const { walkthrough, removedCells } = autoPair(doc, { leadingSingles: 0 });
    expect(files(walkthrough)).toEqual([
      ["1", "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
    expect(removedCells).toBe(2);
    // Pages 1 and 4 are empty but pair with pages that have cells, so each
    // gets a rect over the whole page (no id).
    expect(rounded(walkthrough.views[0]!.cells)).toEqual([
      rect(0, 0, 0.5, 1),
      rect(0.6, 0, 0.1, 0.1, { id: "keep2" }),
    ]);
    expect(rounded(walkthrough.views[1]!.cells)).toEqual([
      rect(0.1, 0, 0.1, 0.1, { id: "keep3" }),
      rect(0.5, 0, 0.5, 1),
    ]);
  });

  it("converts full cells: rect when paired, full when split", () => {
    const doc = deepFreeze(
      makeDoc(portrait.slice(0, 3), [
        view(["1"]),
        view(["2"], [{ id: "f2", shape: { type: "full" } }]),
        view(["3", "2"].slice(0, 1)),
      ]),
    );
    const paired = autoPair(doc, { leadingSingles: 1 }).walkthrough;
    expect(rounded(paired.views[1]!.cells)).toEqual([
      { id: "f2", shape: { type: "rect", x: 0, y: 0, w: 0.5, h: 1 } },
      { shape: { type: "rect", x: 0.5, y: 0, w: 0.5, h: 1 } }, // empty page 3
    ]);
    const spreadDoc = deepFreeze(
      makeDoc(portrait.slice(0, 3), [
        view(["1"]),
        view(["2", "3"], [{ id: "f", shape: { type: "full" } }]),
      ]),
    );
    const split = autoPair(spreadDoc, { leadingSingles: 3 }).walkthrough;
    expect(split.views.slice(1).map((v) => v.cells)).toEqual([
      [{ id: "f", shape: { type: "full" } }],
      [{ shape: { type: "full" } }],
    ]);
    expectValid(split);
    expectValid(paired);
  });

  it("never duplicates view ids when a spread's page moves", () => {
    const doc = deepFreeze(
      makeDoc(portrait.slice(0, 4), [
        view(["1"], [], { id: "v1" }),
        view(["2", "3"], [], { id: "v23", background: "#010101" }),
        view(["4"], [], { id: "v4" }),
      ]),
    );
    const { walkthrough } = autoPair(doc, { leadingSingles: 0 });
    expect(files(walkthrough)).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
    expect(walkthrough.views.map((v) => v.id)).toEqual(["v1", undefined]);
    expectValid(walkthrough);
  });
});
