import { describe, expect, it } from "vitest";
import type { Walkthrough } from "@panelwalker/format";
import { FALLBACK_PAGE_SIZE, buildScene, imageWindow } from "./scene.js";

const doc = (over: Partial<Walkthrough> = {}) =>
  ({
    format: "cellwalker/walkthrough",
    version: 1,
    pages: [
      { file: "a.jpg", width: 1000, height: 2000 },
      { file: "b.jpg", width: 1000, height: 1000 },
    ],
    views: [
      { pages: ["a.jpg", "b.jpg"], cells: [{ shape: { type: "full" } }] },
      { pages: ["b.jpg"], cells: [] },
      { pages: ["c.jpg"], cells: [] },
    ],
    ...over,
  }) as Walkthrough;

const paths = new Set(["a.jpg", "b.jpg", "c.jpg"]);

describe("buildScene", () => {
  it("lays pages out with the listed sizes, ltr", () => {
    const scene = buildScene({
      walkthrough: doc(),
      viewIndex: 0,
      archivePaths: paths,
      sizes: new Map(),
    })!;
    expect(scene.width).toBeCloseTo(1.5);
    expect(scene.pages.map((p) => [p.file, p.x, p.width])).toEqual([
      ["a.jpg", 0, 0.5],
      ["b.jpg", 0.5, 1],
    ]);
    expect(scene.outlines).toHaveLength(1);
  });

  it("gives each outline its cell index, skipping undrawable shapes", () => {
    const w = doc();
    w.views = [
      {
        pages: ["a.jpg"],
        cells: [
          { shape: { type: "polygon", points: [[0, 0]] } },
          { shape: { type: "full" } },
          { shape: { type: "rect", x: 0, y: 0, w: 0.1, h: 0.1 } },
        ],
      },
    ] as Walkthrough["views"];
    const scene = buildScene({
      walkthrough: w,
      viewIndex: 0,
      archivePaths: paths,
      sizes: new Map(),
    })!;
    expect(scene.outlines.map((o) => o.cell)).toEqual([1, 2]);
  });

  it("puts the first page on the right for rtl", () => {
    const scene = buildScene({
      walkthrough: doc({ readingDirection: "rtl" }),
      viewIndex: 0,
      archivePaths: paths,
      sizes: new Map(),
    })!;
    expect(scene.pages[0]!.x).toBeCloseTo(1);
    expect(scene.pages[1]!.x).toBe(0);
  });

  it("ignores the actual size when the walkthrough lists one", () => {
    const scene = buildScene({
      walkthrough: doc(),
      viewIndex: 1,
      archivePaths: paths,
      sizes: new Map([["b.jpg", { width: 50, height: 500 }]]),
    })!;
    expect(scene.width).toBe(1);
  });

  it("falls back to the actual size, then to 2:3, for unlisted pages", () => {
    const actual = buildScene({
      walkthrough: doc(),
      viewIndex: 2,
      archivePaths: paths,
      sizes: new Map([["c.jpg", { width: 400, height: 200 }]]),
    })!;
    expect(actual.width).toBe(2);
    const none = buildScene({
      walkthrough: doc(),
      viewIndex: 2,
      archivePaths: paths,
      sizes: new Map(),
    })!;
    expect(none.width).toBeCloseTo(
      FALLBACK_PAGE_SIZE.width / FALLBACK_PAGE_SIZE.height,
    );
  });

  it("marks pages the archive lacks", () => {
    const scene = buildScene({
      walkthrough: doc(),
      viewIndex: 0,
      archivePaths: new Set(["a.jpg"]),
      sizes: new Map(),
    })!;
    expect(scene.pages.map((p) => p.exists)).toEqual([true, false]);
  });

  it("returns null for a missing view and survives an empty one", () => {
    const input = { archivePaths: paths, sizes: new Map() };
    expect(
      buildScene({ walkthrough: doc(), viewIndex: 9, ...input }),
    ).toBeNull();
    const empty = doc({ views: [{ pages: [], cells: [] }] });
    expect(
      buildScene({ walkthrough: empty, viewIndex: 0, ...input })!.pages,
    ).toEqual([]);
  });

  it("keeps the layout key when only cells change", () => {
    const input = { viewIndex: 0, archivePaths: paths, sizes: new Map() };
    const a = buildScene({ walkthrough: doc(), ...input })!;
    const edited = doc();
    edited.views = [
      { ...edited.views[0]!, cells: [] },
      ...edited.views.slice(1),
    ];
    const b = buildScene({ walkthrough: edited, ...input })!;
    expect(b.layoutKey).toBe(a.layoutKey);
    const rtl = buildScene({
      walkthrough: doc({ readingDirection: "rtl" }),
      ...input,
    })!;
    expect(rtl.layoutKey).not.toBe(a.layoutKey);
  });
});

describe("imageWindow", () => {
  it("lists the view's pages, then the next view's, then the previous", () => {
    expect(imageWindow(doc(), 1, paths)).toEqual({
      current: ["b.jpg"],
      near: ["c.jpg", "a.jpg", "b.jpg"],
    });
  });

  it("skips pages the archive lacks and views past the ends", () => {
    expect(imageWindow(doc(), 0, new Set(["a.jpg"]))).toEqual({
      current: ["a.jpg"],
      near: [],
    });
  });
});
