import { buildSteps } from "@panelwalker/player";
import { layoutView } from "@panelwalker/geometry";
import type { Cell, Walkthrough } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import {
  autoPair,
  pairWithNext,
  setReadingDirection,
  splitView,
} from "./edits.js";
import { addPageAsView } from "./walkthrough.js";
import { GUTTER_EPSILON } from "./remap.js";
import {
  deepFreeze,
  expectValid,
  makeDoc,
  narrow,
  page,
  rect,
  rounded,
  square,
  view,
} from "./test-helpers.js";

// Regression tests for the CW-12 code-review findings.

const pages = [narrow("A"), square("B"), narrow("C"), narrow("D")];
const frozen = <T>(v: T) => deepFreeze(v);

/** [background, transitionMs] of each cell step, in order. */
const cellSettings = (doc: Walkthrough, viewIndex = 0) =>
  buildSteps(doc)
    .filter((s) => s.kind === "cell" && s.view.viewIndex === viewIndex)
    .map((s) => [s.background, s.transitionMs]);

describe("finding 1: pairing carries the second view's settings", () => {
  it("keeps the second view's effective values when only the first overrides", () => {
    const doc = frozen(
      makeDoc(pages, [
        view(["A"], [rect(0, 0, 0.2, 0.2)], {
          background: "#111111",
          transitionMs: 10,
        }),
        view(["B"], [rect(0, 0, 0.2, 0.2)]),
      ]),
    );
    const { walkthrough, droppedSettings } = pairWithNext(doc, 0);
    expect(droppedSettings).toBe(0);
    expect(cellSettings(walkthrough)).toEqual([
      ["#111111", 10],
      ["#000000", 400],
    ]);
    expectValid(walkthrough);
  });

  it("uses the book defaults as the second view's effective value", () => {
    const doc = frozen(
      makeDoc(
        pages,
        [
          view(["A"], [rect(0, 0, 0.2, 0.2)], { background: "#111111" }),
          view(["B"], [rect(0, 0, 0.2, 0.2)]),
        ],
        { defaults: { background: "#222222", transitionMs: 900 } },
      ),
    );
    const { walkthrough } = pairWithNext(doc, 0);
    expect(cellSettings(walkthrough)).toEqual([
      ["#111111", 900],
      ["#222222", 900],
    ]);
  });

  it("keeps a cell's own value and writes nothing when the effective values match", () => {
    const doc = frozen(
      makeDoc(pages, [
        view(["A"], [], { background: "#111111" }),
        view(
          ["B"],
          [
            rect(0, 0, 0.2, 0.2, { background: "#abcdef" }),
            rect(0.5, 0, 0.2, 0.2),
          ],
        ),
      ]),
    );
    const { walkthrough } = pairWithNext(doc, 0);
    expect(cellSettings(walkthrough)).toEqual([
      ["#111111", 400], // the rect added over the empty first page
      ["#abcdef", 400],
      ["#000000", 400],
    ]);

    const same = frozen(
      makeDoc(pages, [
        view(["A"], [rect(0, 0, 0.2, 0.2)]),
        view(["B"], [rect(0, 0, 0.2, 0.2)]),
      ]),
    );
    const cells = pairWithNext(same, 0).walkthrough.views[0]!.cells;
    expect(
      cells.every((c) => !("background" in c) && !("transitionMs" in c)),
    ).toBe(true);
  });

  it("counts settings that cannot be carried, once per source view", () => {
    const count = (second: Record<string, unknown>, cells: Cell[]) =>
      pairWithNext(
        frozen(
          makeDoc(pages, [
            view(["A"], [rect(0, 0.1, 0.1, 0.1)], { "x-same": 1 }),
            view(["B"], cells, second),
          ]),
        ),
        0,
      ).droppedSettings;
    const some = [rect(0, 0, 0.2, 0.2)];
    expect(count({ showFullPage: "after" }, some)).toBe(1);
    expect(count({ showFullPage: "after" }, [])).toBe(0); // no cells: plays full
    expect(count({ "x-k": 1 }, some)).toBe(1);
    expect(count({ "x-same": 1 }, some)).toBe(0);
    expect(count({ "x-same": 2 }, some)).toBe(1);
    expect(count({ showFullPage: "after", "x-k": 1, "x-j": 2 }, some)).toBe(1);
    expect(count({ background: "#123456", transitionMs: 5 }, some)).toBe(0);
    expect(count({ id: "other" }, some)).toBe(0);
  });

  it("does not count the first view's own settings, and split/direction drop nothing", () => {
    const doc = frozen(
      makeDoc(pages, [
        view(["A"], [rect(0, 0, 0.2, 0.2)], {
          showFullPage: "both",
          "x-k": 1,
        }),
        view(["B"], [rect(0, 0, 0.2, 0.2)], { showFullPage: "both", "x-k": 1 }),
      ]),
    );
    expect(pairWithNext(doc, 0).droppedSettings).toBe(0);
    const spread = frozen(
      makeDoc(pages, [
        view(["A", "B"], [rect(0, 0, 0.2, 0.2)], { showFullPage: "both" }),
      ]),
    );
    expect(splitView(spread, 0).droppedSettings).toBe(0);
    expect(setReadingDirection(spread, "rtl").droppedSettings).toBe(0);
  });

  it("auto-pair counts per source view and leaves untouched views alone", () => {
    const doc = frozen(
      makeDoc(pages, [
        view(["A"], [rect(0, 0, 0.2, 0.2)]),
        view(["B"], [rect(0, 0, 0.2, 0.2)], { showFullPage: "before" }),
        view(["C"], [rect(0, 0, 0.2, 0.2)], { background: "#101010" }),
        view(["D"], [rect(0, 0, 0.2, 0.2)], { showFullPage: "after" }),
      ]),
    );
    const result = autoPair(doc, { leadingSingles: 1 }); // A | B+C | D
    expect(result.droppedSettings).toBe(1); // C has none; B is the base
    expect(cellSettings(result.walkthrough, 1)).toEqual([
      ["#000000", 400],
      ["#101010", 400],
    ]);
    expect(result.walkthrough.views[0]).toBe(doc.views[0]);
    expect(result.walkthrough.views[2]).toBe(doc.views[3]);

    const none = autoPair(doc, { leadingSingles: 4 });
    expect(none.droppedSettings).toBe(0);
    expect(none.walkthrough).toBe(doc);
  });

  it("every other edit result reports 0", () => {
    const doc = makeDoc(pages, [view(["A"]), view(["B"])]);
    expect(
      addPageAsView(doc, narrow("C"), ["A", "B", "C"]).droppedSettings,
    ).toBe(0);
    expect(setReadingDirection(doc, "ltr").droppedSettings).toBe(0);
  });
});

describe("finding 2: addPageAsView with a listed page of a new size", () => {
  const archive = ["A", "B", "C"];
  it("updates width/height, drops sha256 and keeps other fields", () => {
    const listed = {
      file: "C",
      width: 100,
      height: 200,
      sha256: "ab".repeat(32),
      "x-extra": 1,
    };
    const doc = frozen(
      makeDoc([narrow("A"), narrow("B"), listed], [view(["A"]), view(["B"])]),
    );
    const { walkthrough } = addPageAsView(doc, page("C", 300, 400), archive);
    expect(walkthrough.pages[2]).toEqual({
      file: "C",
      width: 300,
      height: 400,
      "x-extra": 1,
    });
    expect(walkthrough.pages[0]).toBe(doc.pages[0]);
    expect(walkthrough.pages).not.toBe(doc.pages);
    expect(doc.pages[2]).toBe(listed);
    expect(walkthrough.views.map((v) => v.pages)).toEqual([
      ["A"],
      ["B"],
      ["C"],
    ]);
  });

  it("leaves an entry of the same size as it was", () => {
    const listed = {
      file: "C",
      width: 100,
      height: 200,
      sha256: "cd".repeat(32),
    };
    const doc = frozen(
      makeDoc([narrow("A"), narrow("B"), listed], [view(["A"]), view(["B"])]),
    );
    const { walkthrough } = addPageAsView(doc, page("C", 100, 200), archive);
    expect(walkthrough.pages).toBe(doc.pages);
    expect(walkthrough.pages[2]).toBe(listed);
  });
});

describe("finding 4: gutter tolerance for rounded coordinates", () => {
  it("is 0.002 view units", () => {
    expect(GUTTER_EPSILON).toBe(0.002);
  });

  // The page on the gutter's left is 2/3 wide (so the gutter, 0.66667, rounds
  // up when stored); the other is 0.5 wide.
  const third = page("L", 200, 300);
  const other = narrow("R");
  const round = (v: number, d: number) => Number(v.toFixed(d));

  for (const decimals of [3, 4]) {
    for (const direction of ["ltr", "rtl"] as const) {
      const leftFirst = direction === "ltr";
      const order = leftFirst ? ["L", "R"] : ["R", "L"];
      const g = layoutView([third, third], "ltr").pages[0]!.scaledWidth;
      const tag = `${direction}, ${decimals} decimals`;
      const left = (id: string): Cell =>
        rect(0.1, 0, round(g, decimals) - 0.1, 0.2, { id });
      const right = (id: string): Cell =>
        rect(round(g, decimals), 0, 0.2, 0.2, { id });
      const spreadDoc = (cells: Cell[]) =>
        frozen(
          makeDoc([third, other], [view(order, cells)], {
            readingDirection: direction,
          }),
        );
      const L = (w: Walkthrough, v = 0) => w.views[v]!.cells.map((c) => c.id);

      it(`split keeps rounded edge cells (${tag})`, () => {
        // the rounded values are the "touching the gutter" cases
        const doc = spreadDoc([left("l"), right("r")]);
        const { walkthrough, removedCells } = splitView(doc, 0);
        expect(removedCells).toBe(0);
        const leftView = leftFirst ? 0 : 1;
        expect(L(walkthrough, leftView)).toEqual(["l"]);
        expect(L(walkthrough, 1 - leftView)).toEqual(["r"]);
      });

      it(`flip keeps them and still removes a real crossing (${tag})`, () => {
        const doc = spreadDoc([
          left("l"),
          right("r"),
          rect(0.1, 0, round(g, decimals) + 0.004 - 0.1, 0.2, { id: "x" }),
        ]);
        const { walkthrough, removedCells } = setReadingDirection(
          doc,
          leftFirst ? "rtl" : "ltr",
        );
        expect(removedCells).toBe(1);
        expect(L(walkthrough)).toEqual(["l", "r"]);
        expectValid(walkthrough);
      });

      it(`auto-pair keeps them (${tag})`, () => {
        const doc = frozen(
          makeDoc(
            [third, other, narrow("X")],
            [view(order, [left("l"), right("r")]), view(["X"])],
            { readingDirection: direction },
          ),
        );
        // One leading single splits the spread, so each cell needs an owner.
        const { walkthrough, removedCells } = autoPair(doc, {
          leadingSingles: 1,
        });
        expect(removedCells).toBe(0);
        expect(walkthrough.views.length).toBe(2);
        const ids = walkthrough.views
          .flatMap((v) => L({ ...doc, views: [v] }))
          .filter((id) => id !== undefined); // skip rects added over empty pages
        expect(ids.sort()).toEqual(["l", "r"]);
      });
    }
  }

  it("assigns a tiny shape that fits both sides by its centre", () => {
    const g = layoutView([page("L", 200, 300), narrow("R")], "ltr").pages[0]!
      .scaledWidth;
    const doc = frozen(
      makeDoc(
        [page("L", 200, 300), narrow("R")],
        [
          view(
            ["L", "R"],
            [
              rect(g - 0.0016, 0, 0.003, 0.1, { id: "toLeft" }),
              rect(g - 0.0014, 0, 0.003, 0.1, { id: "toRight" }),
            ],
          ),
        ],
      ),
    );
    const { walkthrough, removedCells } = splitView(doc, 0);
    expect(removedCells).toBe(0);
    expect(walkthrough.views[0]!.cells.map((c) => c.id)).toEqual(["toLeft"]);
    expect(walkthrough.views[1]!.cells.map((c) => c.id)).toEqual(["toRight"]);
  });

  it("still removes a cell crossing by more than the tolerance", () => {
    const doc = frozen(
      makeDoc(
        [narrow("A"), square("B")],
        [view(["A", "B"], [rect(0.4, 0, 0.1 + 0.003, 0.2)])],
      ),
    );
    expect(splitView(doc, 0).removedCells).toBe(1);
  });
});

describe("finding 5: an empty page gets a cell when merged with one that has cells", () => {
  const steps = (doc: Walkthrough) => buildSteps(doc);

  it("adds a rect over an empty second page, after the first page's cells", () => {
    const doc = frozen(
      makeDoc(pages, [
        view(["A"], [rect(0.1, 0.1, 0.2, 0.2, { id: "a" })]),
        view(["B"]),
      ]),
    );
    const { walkthrough, removedCells, droppedSettings } = pairWithNext(doc, 0);
    expect(removedCells).toBe(0);
    expect(droppedSettings).toBe(0);
    expect(rounded(walkthrough.views[0]!.cells)).toEqual([
      rect(0.1, 0.1, 0.2, 0.2, { id: "a" }),
      rect(0.5, 0, 1, 1),
    ]);
    const s = steps(walkthrough);
    expect(s).toHaveLength(2);
    expect(rounded(s[1]!.bounds)).toEqual({ x: 0.5, y: 0, w: 1, h: 1 });
    expectValid(walkthrough);
  });

  it("adds it first when the empty page is first, and works in rtl", () => {
    const doc = frozen(
      makeDoc(
        pages,
        [view(["A"]), view(["B"], [rect(0, 0, 0.2, 0.2, { id: "b" })])],
        { readingDirection: "rtl" },
      ),
    );
    const { walkthrough } = pairWithNext(doc, 0);
    // rtl: A (first in reading order) sits on the right, at x = 1
    expect(rounded(walkthrough.views[0]!.cells)).toEqual([
      rect(1, 0, 0.5, 1),
      rect(0, 0, 0.2, 0.2, { id: "b" }),
    ]);
  });

  it("adds nothing when neither half has cells, including auto-pairing a new book", () => {
    const doc = frozen(
      makeDoc(
        pages,
        pages.map((p) => view([p.file])),
      ),
    );
    expect(pairWithNext(doc, 0).walkthrough.views[0]!.cells).toEqual([]);
    const paired = autoPair(doc, { leadingSingles: 1 }).walkthrough;
    expect(paired.views.flatMap((v) => v.cells)).toEqual([]);
  });

  it("adds nothing when the other half's cells were all removed", () => {
    const unknown: Cell = {
      shape: { type: "ellipse", bounds: { x: 0, y: 0, w: 0.1, h: 0.1 } },
    };
    const doc = frozen(makeDoc(pages, [view(["A"], [unknown]), view(["B"])]));
    const r = pairWithNext(doc, 0);
    expect(r.removedCells).toBe(1);
    expect(r.walkthrough.views[0]!.cells).toEqual([]);
  });

  it("adds nothing for a spread that has cells, none on this page", () => {
    const doc = frozen(
      makeDoc(
        [...pages, narrow("E")],
        [
          view(["A", "B"], [rect(0, 0, 0.2, 0.2, { id: "a" })]),
          view(["C"], [rect(0, 0, 0.2, 0.2, { id: "c" })]),
          view(["D"]),
        ],
      ),
    );
    // leading 1: A | B+C | D ; B comes from a spread with a cell only on A
    const { walkthrough } = autoPair(doc, { leadingSingles: 1 });
    expect(walkthrough.views.map((v) => v.pages)).toEqual([
      ["A"],
      ["B", "C"],
      ["D"],
    ]);
    expect(walkthrough.views[1]!.cells.map((c) => c.id)).toEqual(["c"]);
  });

  it("follows rule 1 for the added cell's settings", () => {
    const doc = frozen(
      makeDoc(pages, [
        view(["A"], [], { background: "#333333", transitionMs: 7 }),
        view(["B"], [rect(0, 0, 0.2, 0.2)]),
      ]),
    );
    const { walkthrough } = pairWithNext(doc, 0);
    // The merged view takes A's settings, which B's cell must not inherit.
    expect(cellSettings(walkthrough)).toEqual([
      ["#333333", 7],
      ["#000000", 400],
    ]);
    // Second page empty with a different effective value: it is written.
    const other = frozen(
      makeDoc(pages, [
        view(["A"], [rect(0, 0, 0.2, 0.2)]),
        view(["B"], [], { background: "#444444" }),
      ]),
    );
    const cells = pairWithNext(other, 0).walkthrough.views[0]!.cells;
    expect(cells).toHaveLength(2);
    expect(cells[1]!.background).toBe("#444444");
    expect("id" in cells[1]!).toBe(false);
    expect(cellSettings(pairWithNext(other, 0).walkthrough)).toEqual([
      ["#000000", 400],
      ["#444444", 400],
    ]);
  });
});
