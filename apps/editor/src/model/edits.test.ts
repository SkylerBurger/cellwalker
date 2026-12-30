import type { Cell, Walkthrough } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import {
  canPairWithNext,
  canSplit,
  pairWithNext,
  setReadingDirection,
  splitView,
} from "./edits.js";
import {
  deepFreeze,
  expectValid,
  makeDoc,
  narrow,
  rect,
  rounded,
  square,
  view,
} from "./test-helpers.js";

// A is 0.5 wide, B is 1 wide. ltr spread [A,B]: A at 0, B at 0.5, gutter 0.5.
// rtl spread [A,B]: B at 0, A at 1, gutter 1.
const pages = [narrow("A"), square("B"), narrow("C")];
const poly = (points: [number, number][], extra = {}): Cell => ({
  shape: { type: "polygon", points },
  ...extra,
});

function singles(
  a: Cell[],
  b: Cell[],
  extra: Record<string, unknown> = {},
): Walkthrough {
  return deepFreeze(
    makeDoc(pages, [view(["A"], a), view(["B"], b), view(["C"])], extra),
  );
}

describe("predicates", () => {
  const doc = makeDoc(pages, [view(["A"]), view(["A"]), view(["B", "C"])]);
  it("canPairWithNext", () => {
    expect(canPairWithNext(doc, 0)).toBe(false); // same page file
    expect(canPairWithNext(doc, 1)).toBe(false); // next is a spread
    expect(canPairWithNext(doc, 2)).toBe(false); // last
    expect(canPairWithNext(doc, -1)).toBe(false);
    expect(canPairWithNext(doc, 0.5)).toBe(false);
    expect(canPairWithNext(singles([], []), 0)).toBe(true);
  });
  it("canSplit", () => {
    expect(canSplit(doc, 2)).toBe(true);
    expect(canSplit(doc, 0)).toBe(false);
    expect(canSplit(doc, 3)).toBe(false);
  });
});

describe("pairWithNext", () => {
  it("moves cells to their page's new offset (ltr)", () => {
    const doc = singles(
      [rect(0.1, 0.1, 0.2, 0.2, { id: "a" })],
      [rect(0.2, 0.1, 0.3, 0.3, { id: "b" })],
    );
    const { walkthrough, removedCells } = pairWithNext(doc, 0);
    expect(removedCells).toBe(0);
    expect(walkthrough.views).toHaveLength(2);
    const v = walkthrough.views[0]!;
    expect(v.pages).toEqual(["A", "B"]);
    expect(rounded(v.cells)).toEqual([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
      rect(0.7, 0.1, 0.3, 0.3, { id: "b" }),
    ]);
    expect(walkthrough.views[1]).toBe(doc.views[2]);
    expectValid(walkthrough);
  });

  it("moves cells to their page's new offset (rtl)", () => {
    const doc = singles(
      [rect(0.1, 0.1, 0.2, 0.2)],
      [rect(0.2, 0.1, 0.3, 0.3)],
      { readingDirection: "rtl" },
    );
    const { walkthrough } = pairWithNext(doc, 0);
    // B is on the left at 0; A (read first) is on the right at 1.
    expect(rounded(walkthrough.views[0]!.cells)).toEqual([
      rect(1.1, 0.1, 0.2, 0.2),
      rect(0.2, 0.1, 0.3, 0.3),
    ]);
    expectValid(walkthrough);
  });

  it("moves polygon points and any bounds, keeping extra fields", () => {
    const doc = deepFreeze(
      makeDoc(pages, [
        view(["A"]),
        view(
          ["B"],
          [
            {
              id: "p",
              "x-note": 1,
              shape: {
                type: "polygon",
                points: [
                  [0, 0],
                  [0.5, 0],
                  [0.5, 0.5],
                ],
                bounds: { x: 0, y: 0, w: 0.5, h: 0.5, "x-b": true },
                "x-s": "keep",
              },
            },
            rect(0, 0, 0.1, 0.1, {}),
          ],
        ),
      ]),
    );
    const { walkthrough } = pairWithNext(doc, 0);
    // cells[0] is the rect added over the empty page A.
    expect(rounded(walkthrough.views[0]!.cells[1])).toEqual({
      id: "p",
      "x-note": 1,
      shape: {
        type: "polygon",
        points: [
          [0.5, 0],
          [1, 0],
          [1, 0.5],
        ],
        bounds: { x: 0.5, y: 0, w: 0.5, h: 0.5, "x-b": true },
        "x-s": "keep",
      },
    });
    expectValid(walkthrough);
  });

  it("translates the bounds of a rect too", () => {
    const cell: Cell = {
      shape: {
        type: "rect",
        x: 0,
        y: 0,
        w: 0.2,
        h: 0.2,
        bounds: { x: 0, y: 0, w: 0.2, h: 0.2 },
      },
    };
    const { walkthrough } = pairWithNext(singles([], [cell]), 0);
    expect(rounded(walkthrough.views[0]!.cells[1]!.shape)).toEqual({
      type: "rect",
      x: 0.5,
      y: 0,
      w: 0.2,
      h: 0.2,
      bounds: { x: 0.5, y: 0, w: 0.2, h: 0.2 },
    });
  });

  it("turns full cells into rects over their own page", () => {
    const full = (id: string): Cell => ({ id, shape: { type: "full" } });
    const ltr = pairWithNext(singles([full("fa")], [full("fb")]), 0);
    expect(rounded(ltr.walkthrough.views[0]!.cells)).toEqual([
      { id: "fa", shape: { type: "rect", x: 0, y: 0, w: 0.5, h: 1 } },
      { id: "fb", shape: { type: "rect", x: 0.5, y: 0, w: 1, h: 1 } },
    ]);
    const rtl = pairWithNext(
      singles([full("fa")], [full("fb")], { readingDirection: "rtl" }),
      0,
    );
    expect(rounded(rtl.walkthrough.views[0]!.cells)).toEqual([
      { id: "fa", shape: { type: "rect", x: 1, y: 0, w: 0.5, h: 1 } },
      { id: "fb", shape: { type: "rect", x: 0, y: 0, w: 1, h: 1 } },
    ]);
    expect(ltr.removedCells + rtl.removedCells).toBe(0);
    expectValid(ltr.walkthrough);
  });

  it("removes and counts unknown shapes", () => {
    const unknown: Cell = {
      shape: { type: "ellipse", bounds: { x: 0, y: 0, w: 0.1, h: 0.1 } },
    };
    const doc = singles([unknown, rect(0, 0, 0.1, 0.1)], [unknown]);
    const { walkthrough, removedCells } = pairWithNext(doc, 0);
    expect(removedCells).toBe(2);
    expect(walkthrough.views[0]!.cells).toHaveLength(1);
  });

  it("first view's id, overrides and unknown fields win", () => {
    const doc = deepFreeze(
      makeDoc(
        pages,
        [
          view(["A"], [], { id: "v1", background: "#111111", "x-k": 1 }),
          view(["B"], [], {
            id: "v2",
            background: "#222222",
            transitionMs: 5,
            "x-j": 2,
          }),
        ],
        { "x-top": { keep: true } },
      ),
    );
    const { walkthrough } = pairWithNext(doc, 0);
    expect(walkthrough.views[0]).toEqual({
      id: "v1",
      background: "#111111",
      "x-k": 1,
      pages: ["A", "B"],
      cells: [],
    });
    expect(walkthrough["x-top"]).toEqual({ keep: true });
    expectValid(walkthrough);
  });

  it("does not invent ids", () => {
    const { walkthrough } = pairWithNext(singles([], []), 0);
    expect("id" in walkthrough.views[0]!).toBe(false);
  });

  it("throws RangeError when impossible", () => {
    const doc = makeDoc(pages, [view(["A"]), view(["A"]), view(["B", "C"])]);
    expect(() => pairWithNext(doc, 0)).toThrow(RangeError);
    expect(() => pairWithNext(doc, 1)).toThrow(RangeError);
    expect(() => pairWithNext(doc, 2)).toThrow(RangeError);
    expect(() => pairWithNext(doc, 9)).toThrow(RangeError);
    expect(() => pairWithNext(doc, NaN)).toThrow(RangeError);
  });
});

describe("splitView", () => {
  const spread = (cells: Cell[], extra: Record<string, unknown> = {}) =>
    deepFreeze(makeDoc(pages, [view(["A", "B"], cells, extra)], extra));

  it("assigns cells to their page and shifts them (ltr)", () => {
    const doc = spread([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
      rect(0.7, 0.1, 0.3, 0.3, { id: "b" }),
      rect(0.6, 0.5, 0.1, 0.1, { id: "b2" }),
      poly(
        [
          [0.6, 0],
          [0.9, 0],
          [0.9, 0.2],
        ],
        { id: "pb" },
      ),
    ]);
    const { walkthrough, removedCells } = splitView(doc, 0);
    expect(removedCells).toBe(0);
    expect(walkthrough.views.map((v) => v.pages)).toEqual([["A"], ["B"]]);
    expect(rounded(walkthrough.views[0]!.cells)).toEqual([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
    ]);
    expect(rounded(walkthrough.views[1]!.cells)).toEqual([
      rect(0.2, 0.1, 0.3, 0.3, { id: "b" }),
      rect(0.1, 0.5, 0.1, 0.1, { id: "b2" }),
      poly(
        [
          [0.1, 0],
          [0.4, 0],
          [0.4, 0.2],
        ],
        { id: "pb" },
      ),
    ]);
    expectValid(walkthrough);
  });

  it("assigns cells to their page and shifts them (rtl)", () => {
    // rtl [A,B]: B on the left at 0..1, A on the right at 1..1.5.
    const doc = spread(
      [rect(1.1, 0.1, 0.2, 0.2, { id: "a" }), rect(0.2, 0.1, 0.3, 0.3)],
      { readingDirection: "rtl" },
    );
    const { walkthrough } = splitView(doc, 0);
    expect(walkthrough.views.map((v) => v.pages)).toEqual([["A"], ["B"]]);
    expect(rounded(walkthrough.views[0]!.cells)).toEqual([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
    ]);
    expect(rounded(walkthrough.views[1]!.cells)).toEqual([
      rect(0.2, 0.1, 0.3, 0.3),
    ]);
  });

  it("removes gutter-crossing cells but keeps ones that only touch", () => {
    const cells = [
      rect(0.3, 0, 0.2, 0.2, { id: "touchL" }), // ends exactly at 0.5
      rect(0.5, 0, 0.2, 0.2, { id: "touchR" }), // starts exactly at 0.5
      rect(0.4, 0, 0.2, 0.2, { id: "cross" }),
      rect(0.3, 0, 0.2 + 1e-9, 0.2, { id: "almost" }), // within epsilon
      rect(0.3, 0, 0.2 + 1e-3, 0.2, { id: "over" }), // within 0.002: still left
      rect(0.3, 0, 0.2 + 3e-3, 0.2, { id: "wayOver" }),
      poly(
        [
          [0.4, 0],
          [0.6, 0],
          [0.5, 0.2],
        ],
        { id: "polycross" },
      ),
    ];
    const { walkthrough, removedCells } = splitView(spread(cells), 0);
    expect(removedCells).toBe(3);
    const ids = (i: number) => walkthrough.views[i]!.cells.map((c) => c.id);
    expect(ids(0)).toEqual(["touchL", "almost", "over"]);
    expect(ids(1)).toEqual(["touchR"]);
  });

  it("uses the rtl gutter and ignores overshoot past the outer edges", () => {
    const doc = spread(
      [
        rect(0.8, 0, 0.2, 0.2, { id: "touchB" }), // B is left, gutter at 1
        rect(1, 0, 0.2, 0.2, { id: "touchA" }),
        rect(0.9, 0, 0.2, 0.2, { id: "cross" }),
        rect(-0.5, 0, 0.7, 0.2, { id: "overLeft" }),
        rect(1.2, 0, 0.9, 0.2, { id: "overRight" }),
      ],
      { readingDirection: "rtl" },
    );
    const { walkthrough, removedCells } = splitView(doc, 0);
    expect(removedCells).toBe(1);
    expect(walkthrough.views[0]!.cells.map((c) => c.id)).toEqual([
      "touchA",
      "overRight",
    ]);
    expect(walkthrough.views[1]!.cells.map((c) => c.id)).toEqual([
      "touchB",
      "overLeft",
    ]);
  });

  it("gives both views a full cell; only the first keeps the id", () => {
    const doc = spread([
      { id: "f", background: "#123456", shape: { type: "full" } },
      rect(0.1, 0, 0.1, 0.1, { id: "r" }),
    ]);
    const { walkthrough, removedCells } = splitView(doc, 0);
    expect(removedCells).toBe(0);
    expect(walkthrough.views[0]!.cells).toEqual([
      { id: "f", background: "#123456", shape: { type: "full" } },
      rect(0.1, 0, 0.1, 0.1, { id: "r" }),
    ]);
    expect(walkthrough.views[1]!.cells).toEqual([
      { background: "#123456", shape: { type: "full" } },
    ]);
    expectValid(walkthrough);
  });

  it("removes unknown shapes", () => {
    const unknown: Cell = {
      shape: { type: "blob", bounds: { x: 0, y: 0, w: 0.1, h: 0.1 } },
    };
    const { walkthrough, removedCells } = splitView(spread([unknown]), 0);
    expect(removedCells).toBe(1);
    expect(walkthrough.views.flatMap((v) => v.cells)).toEqual([]);
  });

  it("copies overrides and unknown fields; only the first keeps the id", () => {
    const doc = deepFreeze(
      makeDoc(
        pages,
        [
          view(["A", "B"], [], {
            id: "s",
            showFullPage: "after",
            background: "#000001",
            transitionMs: 10,
            "x-v": [1],
          }),
        ],
        { "x-top": 1 },
      ),
    );
    const { walkthrough } = splitView(doc, 0);
    const [first, second] = walkthrough.views;
    expect(first).toEqual({
      id: "s",
      showFullPage: "after",
      background: "#000001",
      transitionMs: 10,
      "x-v": [1],
      pages: ["A"],
      cells: [],
    });
    expect(second).toEqual({
      showFullPage: "after",
      background: "#000001",
      transitionMs: 10,
      "x-v": [1],
      pages: ["B"],
      cells: [],
    });
    expect(walkthrough["x-top"]).toBe(1);
    expectValid(walkthrough);
  });

  it("keeps untouched views and throws for non-spreads", () => {
    const doc = makeDoc(pages, [view(["C"]), view(["A", "B"])]);
    const { walkthrough } = splitView(doc, 1);
    expect(walkthrough.views[0]).toBe(doc.views[0]);
    expect(() => splitView(doc, 0)).toThrow(RangeError);
    expect(() => splitView(doc, 2)).toThrow(RangeError);
  });
});

describe("pair then split", () => {
  const cells = (): [Cell[], Cell[]] => [
    [
      rect(0.1, 0.1, 0.2, 0.2, { id: "a1" }),
      poly(
        [
          [0, 0],
          [0.3, 0],
          [0.3, 0.3],
        ],
        { id: "a2" },
      ),
    ],
    [rect(0.2, 0.1, 0.3, 0.3, { id: "b1" }), rect(0.9, 0.9, 0.1, 0.1)],
  ];

  for (const dir of ["ltr", "rtl"] as const) {
    it(`returns the original coordinates (${dir})`, () => {
      const [a, b] = cells();
      const doc = singles(a, b, { readingDirection: dir });
      const paired = pairWithNext(doc, 0).walkthrough;
      const { walkthrough, removedCells } = splitView(paired, 0);
      expect(removedCells).toBe(0);
      expect(rounded(walkthrough.views)).toEqual(rounded(doc.views));
    });
  }
});

describe("setReadingDirection", () => {
  const spreadDoc = (cells: Cell[], extra: Record<string, unknown> = {}) =>
    deepFreeze(
      makeDoc(
        pages,
        [view(["C"], [rect(0, 0, 0.1, 0.1)]), view(["A", "B"], cells)],
        extra,
      ),
    );

  it("is a no-op for the current direction (explicit or absent)", () => {
    const doc = spreadDoc([rect(0.1, 0.1, 0.1, 0.1)]);
    expect(setReadingDirection(doc, "ltr")).toEqual({
      walkthrough: doc,
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(setReadingDirection(doc, "ltr").walkthrough).toBe(doc);
    const rtl = spreadDoc([], { readingDirection: "rtl" });
    expect(setReadingDirection(rtl, "rtl").walkthrough).toBe(rtl);
  });

  it("moves spread cells with their pages and leaves singles alone", () => {
    // ltr: A at 0, B at 0.5. rtl: B at 0, A at 1.
    const doc = spreadDoc([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
      rect(0.7, 0.1, 0.3, 0.3, { id: "b" }),
      poly(
        [
          [0.6, 0],
          [0.9, 0],
          [0.9, 0.2],
        ],
        {},
      ),
    ]);
    const { walkthrough, removedCells } = setReadingDirection(doc, "rtl");
    expect(removedCells).toBe(0);
    expect(walkthrough.readingDirection).toBe("rtl");
    expect(walkthrough.views[0]).toBe(doc.views[0]);
    expect(rounded(walkthrough.views[1]!.cells)).toEqual([
      rect(1.1, 0.1, 0.2, 0.2, { id: "a" }),
      rect(0.2, 0.1, 0.3, 0.3, { id: "b" }),
      poly(
        [
          [0.1, 0],
          [0.4, 0],
          [0.4, 0.2],
        ],
        {},
      ),
    ]);
    expectValid(walkthrough);
  });

  it("returns the original after flipping twice", () => {
    const doc = spreadDoc([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
      rect(0.7, 0.1, 0.3, 0.3, { id: "b" }),
      { id: "f", shape: { type: "full" } },
    ]);
    const there = setReadingDirection(doc, "rtl").walkthrough;
    const back = setReadingDirection(there, "ltr");
    expect(back.removedCells).toBe(0);
    expect(rounded(back.walkthrough.views)).toEqual(rounded(doc.views));
  });

  it("removes and counts gutter-crossing and unknown cells, keeps full", () => {
    const doc = spreadDoc([
      rect(0.4, 0, 0.2, 0.2), // crosses
      rect(0.3, 0, 0.2, 0.2, { id: "touch" }), // touches
      { id: "f", shape: { type: "full" } },
      { shape: { type: "x", bounds: { x: 0, y: 0, w: 0.1, h: 0.1 } } },
    ]);
    const { walkthrough, removedCells } = setReadingDirection(doc, "rtl");
    expect(removedCells).toBe(2);
    expect(walkthrough.views[1]!.cells.map((c) => c.id)).toEqual([
      "touch",
      "f",
    ]);
    expect(rounded(walkthrough.views[1]!.cells[0])).toEqual(
      rect(1.3, 0, 0.2, 0.2, { id: "touch" }),
    );
  });

  it("keeps unknown shapes in single-page views", () => {
    const unknown: Cell = {
      shape: { type: "x", bounds: { x: 0, y: 0, w: 0.1, h: 0.1 } },
    };
    const doc = deepFreeze(makeDoc(pages, [view(["A"], [unknown])]));
    const { walkthrough, removedCells } = setReadingDirection(doc, "rtl");
    expect(removedCells).toBe(0);
    expect(walkthrough.views[0]).toBe(doc.views[0]);
  });

  it("keeps views without cells and top-level fields", () => {
    const doc = spreadDoc([], { "x-top": 1 });
    const { walkthrough } = setReadingDirection(doc, "rtl");
    expect(walkthrough.views[1]).toBe(doc.views[1]);
    expect(walkthrough["x-top"]).toBe(1);
  });
});
