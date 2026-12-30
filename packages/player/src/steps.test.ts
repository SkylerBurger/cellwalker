import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import type { Cell, Walkthrough } from "@panelwalker/format";
import { buildSteps, startTransition } from "./index.js";

const rect = { type: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
const full = { type: "full" };

/** Builds a walkthrough through the real parser, so inputs are realistic. */
function make(doc: Record<string, unknown>): Walkthrough {
  const result = parseWalkthrough({
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: [
      { file: "a.jpg", width: 1000, height: 2000 },
      { file: "b.jpg", width: 1200, height: 1800 },
    ],
    views: [{ pages: ["a.jpg"], cells: [] }],
    ...doc,
  });
  if (!result.ok) throw new Error("test walkthrough failed to parse");
  return result.walkthrough;
}

const oneView = (view: Record<string, unknown>, top = {}) =>
  make({ views: [{ pages: ["a.jpg"], cells: [], ...view }], ...top });

const kinds = (w: Walkthrough) =>
  buildSteps(w).map((s) => `${s.kind}:${s.cellIndex}`);

describe("showFullPage", () => {
  const cells = [{ shape: rect }, { shape: rect }];

  it.each([
    ["none", ["cell:0", "cell:1"]],
    ["before", ["full:null", "cell:0", "cell:1"]],
    ["after", ["cell:0", "cell:1", "full:null"]],
    ["both", ["full:null", "cell:0", "cell:1", "full:null"]],
  ])("%s", (showFullPage, expected) => {
    expect(kinds(oneView({ cells, showFullPage }))).toEqual(expected);
  });

  it("defaults to none", () => {
    expect(kinds(oneView({ cells }))).toEqual(["cell:0", "cell:1"]);
  });

  it("is read from defaults and overridden by the view", () => {
    const top = { defaults: { showFullPage: "both" } };
    expect(kinds(oneView({ cells }, top))).toHaveLength(4);
    expect(kinds(oneView({ cells, showFullPage: "none" }, top))).toHaveLength(
      2,
    );
  });
});

describe("full cells", () => {
  it("skips the leading full step when the first cell is full", () => {
    const w = oneView({
      showFullPage: "both",
      cells: [{ shape: full }, { shape: rect }],
    });
    expect(kinds(w)).toEqual(["full:0", "cell:1", "full:null"]);
  });

  it("skips the trailing full step when the last cell is full", () => {
    const w = oneView({
      showFullPage: "both",
      cells: [{ shape: rect }, { shape: full }],
    });
    expect(kinds(w)).toEqual(["full:null", "cell:0", "full:1"]);
  });

  it("gives one step for a single full cell with both", () => {
    const w = oneView({ showFullPage: "both", cells: [{ shape: full }] });
    expect(kinds(w)).toEqual(["full:0"]);
  });

  it("keeps a full cell in the middle", () => {
    const w = oneView({
      cells: [{ shape: rect }, { shape: full }, { shape: rect }],
    });
    expect(kinds(w)).toEqual(["cell:0", "full:1", "cell:2"]);
  });

  it("fits the whole view with a covering rectangle", () => {
    const [step] = buildSteps(oneView({ cells: [{ shape: full }] }));
    expect(step!.bounds).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(step!.mask).toEqual([
      [0, 0],
      [0.5, 0],
      [0.5, 1],
      [0, 1],
    ]);
  });
});

describe("empty views", () => {
  it.each(["none", "before", "after", "both"])(
    "give exactly one full step with %s",
    (showFullPage) => {
      expect(kinds(oneView({ showFullPage }))).toEqual(["full:null"]);
    },
  );

  it("uses the view's effective settings", () => {
    const [step] = buildSteps(
      oneView({ background: "#112233" }, { defaults: { transitionMs: 0 } }),
    );
    expect(step!.background).toBe("#112233");
    expect(step!.transitionMs).toBe(0);
  });
});

describe("settings order", () => {
  const cell = { shape: rect };

  it("falls back to the spec defaults", () => {
    const [s] = buildSteps(oneView({ cells: [cell] }));
    expect(s!.background).toBe("#000000");
    expect(s!.transitionMs).toBe(400);
  });

  it("uses defaults, then the view, then the cell", () => {
    const top = { defaults: { background: "#111111", transitionMs: 100 } };
    const get = (view: Record<string, unknown>, c = cell) =>
      buildSteps(oneView({ cells: [c], ...view }, top))[0]!;

    expect(get({}).background).toBe("#111111");
    expect(get({}).transitionMs).toBe(100);
    expect(get({ background: "#222222", transitionMs: 200 })).toMatchObject({
      background: "#222222",
      transitionMs: 200,
    });
    expect(
      get({ background: "#222222", transitionMs: 200 }, {
        shape: rect,
        background: "#333333",
        transitionMs: 300,
      } as never),
    ).toMatchObject({ background: "#333333", transitionMs: 300 });
  });

  it("treats transitionMs 0 as a value at every level", () => {
    const top = { defaults: { transitionMs: 0 } };
    expect(buildSteps(oneView({ cells: [cell] }, top))[0]!.transitionMs).toBe(
      0,
    );
    expect(
      buildSteps(
        oneView(
          { cells: [cell], transitionMs: 0 },
          { defaults: { transitionMs: 5 } },
        ),
      )[0]!.transitionMs,
    ).toBe(0);
    expect(
      buildSteps(
        oneView({ cells: [{ ...cell, transitionMs: 0 }], transitionMs: 7 }),
      )[0]!.transitionMs,
    ).toBe(0);
  });

  it("gives showFullPage steps the view settings, full cells their own", () => {
    const w = oneView({
      showFullPage: "both",
      background: "#222222",
      transitionMs: 200,
      cells: [
        { shape: rect, background: "#333333", transitionMs: 300 },
        { shape: full, background: "#444444", transitionMs: 0 },
        { shape: rect },
      ],
    });
    const steps = buildSteps(w);
    expect(steps.map((s) => [s.background, s.transitionMs])).toEqual([
      ["#222222", 200],
      ["#333333", 300],
      ["#444444", 0],
      ["#222222", 200],
      ["#222222", 200],
    ]);
  });
});

describe("shapes", () => {
  it("uses the rect as bounds and mask", () => {
    const [s] = buildSteps(oneView({ cells: [{ shape: rect }] }));
    expect(s!.kind).toBe("cell");
    expect(s!.bounds).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
    expect(s!.mask).toEqual([
      [0.1, 0.2],
      [0.4, 0.2],
      [0.4, 0.6000000000000001],
      [0.1, 0.6000000000000001],
    ]);
  });

  it("uses the polygon's points and their bounding box", () => {
    const points = [
      [0.1, 0.1],
      [0.5, 0.2],
      [0.3, 0.9],
    ];
    const [s] = buildSteps(
      oneView({ cells: [{ shape: { type: "polygon", points } }] }),
    );
    expect(s!.mask).toEqual(points);
    expect(s!.bounds.x).toBeCloseTo(0.1);
    expect(s!.bounds.y).toBeCloseTo(0.1);
    expect(s!.bounds.w).toBeCloseTo(0.4);
    expect(s!.bounds.h).toBeCloseTo(0.8);
  });

  it("uses the bounds of an unknown shape as a rectangle", () => {
    const bounds = { x: 0.2, y: 0.1, w: 0.2, h: 0.5 };
    const [s] = buildSteps(
      oneView({ cells: [{ shape: { type: "blob", bounds } }] }),
    );
    expect(s!.kind).toBe("cell");
    expect(s!.bounds).toEqual(bounds);
    expect(s!.mask).toEqual([
      [0.2, 0.1],
      [0.4, 0.1],
      [0.4, 0.6],
      [0.2, 0.6],
    ]);
  });
});

describe("spreads", () => {
  const view = { pages: ["a.jpg", "b.jpg"], cells: [{ shape: full }] };
  const width = 0.5 + 1200 / 1800;

  it("lays out left to right by default", () => {
    const [s] = buildSteps(make({ views: [view] }));
    expect(s!.view.layout.width).toBeCloseTo(width);
    expect(s!.view.layout.pages[0]!.offsetX).toBe(0);
    expect(s!.view.files).toEqual(["a.jpg", "b.jpg"]);
    expect(s!.bounds.w).toBeCloseTo(width);
  });

  it("puts the first page on the right for rtl", () => {
    const [s] = buildSteps(make({ views: [view], readingDirection: "rtl" }));
    const [first, second] = s!.view.layout.pages;
    expect(second!.offsetX).toBe(0);
    expect(first!.offsetX).toBeCloseTo(1200 / 1800);
    expect(s!.view.layout.width).toBeCloseTo(width);
  });
});

describe("missing and unlisted pages", () => {
  const w = make({
    views: [
      { pages: ["a.jpg"], cells: [] },
      { pages: ["a.jpg", "b.jpg"], cells: [] },
      { pages: ["b.jpg"], cells: [] },
    ],
  });

  it("skips views with a missing page", () => {
    const steps = buildSteps(w, { missingFiles: new Set(["b.jpg"]) });
    expect(steps.map((s) => s.view.viewIndex)).toEqual([0]);
  });

  it("returns nothing when every view is skipped", () => {
    const all = new Set(["a.jpg", "b.jpg"]);
    expect(buildSteps(w, { missingFiles: all })).toEqual([]);
  });

  it("skips views whose pages are not in walkthrough.pages", () => {
    // Hand-built: the parser never produces this.
    const odd = { ...w, pages: [w.pages[0]!] };
    expect(buildSteps(odd).map((s) => s.view.viewIndex)).toEqual([0]);
  });

  it("keeps original view indexes", () => {
    const steps = buildSteps(w, { missingFiles: new Set(["a.jpg"]) });
    expect(steps.map((s) => s.view.viewIndex)).toEqual([2]);
  });

  it("returns an empty list for a walkthrough without views", () => {
    expect(buildSteps(make({ views: [] }))).toEqual([]);
  });
});

describe("view identity", () => {
  it("shares one PlaybackView per view", () => {
    const w = make({
      views: [
        { pages: ["a.jpg"], showFullPage: "both", cells: [{ shape: rect }] },
        { pages: ["b.jpg"], cells: [{ shape: rect }] },
      ],
    });
    const [a, b, c, d] = buildSteps(w);
    expect(a!.view).toBe(b!.view);
    expect(b!.view).toBe(c!.view);
    expect(c!.view).not.toBe(d!.view);
    expect(a!.view.view).toBe(w.views[0]);
    expect(d!.view.viewIndex).toBe(1);
  });
});

describe("input", () => {
  it("is not mutated", () => {
    const w = make({
      readingDirection: "rtl",
      defaults: { showFullPage: "both" },
      views: [
        {
          pages: ["a.jpg", "b.jpg"],
          cells: [{ shape: rect }, { shape: full }],
        },
      ],
    });
    const before = structuredClone(w);
    buildSteps(w, { missingFiles: new Set(["zzz"]) });
    expect(w).toEqual(before);
  });
});

describe("degenerate cells", () => {
  const good = { shape: rect };
  const poly = (points: number[][]) => ({
    shape: { type: "polygon", points },
  });
  const repeated = poly([
    [0.1, 0.1],
    [0.1, 0.1],
    [0.1, 0.1],
  ]);
  const backAndForth = poly([
    [0.1, 0.1],
    [0.3, 0.3],
    [0.1, 0.1],
  ]);
  // Closer than alignPolygons' tolerance (1e-9 of the size), so one point.
  const nearlyRepeated = poly([
    [0, 0],
    [1e-12, 0],
    [1, 0],
  ]);
  const collinear = poly([
    [0.1, 0.1],
    [0.2, 0.2],
    [0.3, 0.3],
  ]);

  it.each([
    ["one repeated point", repeated],
    ["two distinct points", backAndForth],
    ["points within the tolerance", nearlyRepeated],
  ])("skips a polygon with %s", (_, bad) => {
    const w = oneView({ cells: [bad, good, bad] });
    expect(kinds(w)).toEqual(["cell:1"]);
  });

  it("keeps a collinear polygon with three distinct points", () => {
    const w = oneView({ cells: [collinear] });
    expect(kinds(w)).toEqual(["cell:0"]);
  });

  it("keeps the original cell index", () => {
    const w = oneView({ cells: [repeated, good, backAndForth, good] });
    expect(kinds(w)).toEqual(["cell:1", "cell:3"]);
  });

  it("gives one full step when every cell is skipped", () => {
    for (const showFullPage of ["none", "both"]) {
      const w = oneView({ cells: [repeated, backAndForth], showFullPage });
      expect(kinds(w)).toEqual(["full:null"]);
    }
  });

  it("applies the full-page rules to the cells that remain", () => {
    const cells = [repeated, { shape: full }, good, backAndForth];
    expect(kinds(oneView({ cells, showFullPage: "both" }))).toEqual([
      "full:1",
      "cell:2",
      "full:null",
    ]);
    const first = [repeated, good, backAndForth];
    expect(kinds(oneView({ cells: first, showFullPage: "both" }))).toEqual([
      "full:null",
      "cell:1",
      "full:null",
    ]);
    const lastFull = [good, backAndForth, { shape: full }, repeated];
    expect(kinds(oneView({ cells: lastFull, showFullPage: "after" }))).toEqual([
      "cell:0",
      "full:2",
    ]);
  });

  it("skips rects and unknown shapes that have no usable box or outline", () => {
    // `parseWalkthrough` rejects these; a hand-built walkthrough can have them.
    const w = oneView({
      cells: [good, good, good, good, good],
    });
    const cells = w.views[0]!.cells;
    // `rect.type` is a plain string here, so spell the shapes as rects.
    const asRect = (shape: object) => shape as Cell["shape"];
    cells[0]!.shape = asRect({ ...rect, w: 0, h: 0 });
    cells[1]!.shape = asRect({ ...rect, w: 0 });
    cells[2]!.shape = asRect({ ...rect, h: 0 });
    cells[3]!.shape = asRect({ ...rect, w: -1 });
    cells[4]!.shape = { type: "future", bounds: { x: 0, y: 0, w: 0, h: 0 } };
    expect(kinds(w)).toEqual(["full:null"]);
  });

  it("builds steps that can all be played between", () => {
    const w = oneView({
      cells: [repeated, good, backAndForth, collinear, nearlyRepeated, good],
    });
    const steps = buildSteps(w);
    expect(steps).toHaveLength(3);
    for (const a of steps) {
      for (const b of steps) {
        expect(() =>
          startTransition(a, b, { width: 400, height: 800 }),
        ).not.toThrow();
      }
    }
  });
});
