import { describe, expect, test } from "vitest";
import { parseWalkthrough, serializeWalkthrough } from "./index.js";
import type { Walkthrough } from "./index.js";
import { example1, example2 } from "./test-examples.js";

const examples = { example1, example2 };

const parseOk = (text: string): Walkthrough => {
  const result = parseWalkthrough(text);
  if (!result.ok) throw new Error("parse failed");
  expect(result.issues).toEqual([]);
  return result.walkthrough;
};

// Keys are inserted in scrambled order at every level, with unknown and
// `x-` keys mixed in.
const scrambled = (): Walkthrough =>
  ({
    "x-top": { z: 1, a: { y: [3, 1, 2], b: null } },
    views: [
      {
        cells: [
          {
            transitionMs: 100,
            "x-cell": true,
            shape: {
              bounds: { h: 0.5, "x-b": 1, w: 0.5, y: 0.1, x: 0.2 },
              "x-s": "s",
              h: 0.5,
              w: 0.5,
              y: 0.1,
              x: 0.2,
              type: "rect",
            },
            id: "c1",
          },
          {
            shape: {
              extra: 1,
              bounds: { w: 1, h: 1, y: 0, x: 0 },
              type: "star",
            },
          },
          {
            shape: {
              "x-p": 1,
              points: [
                [0.1, 0.52],
                [0.9, 0.5],
                [0.5, 0.9],
              ],
              type: "polygon",
            },
          },
        ],
        unknownView: 1,
        transitionMs: 5,
        background: "#ffffff",
        showFullPage: "both",
        pages: ["a.jpg"],
        id: "v1",
      },
    ],
    pages: [
      { zeta: 1, sha256: "a".repeat(64), height: 20, width: 10, file: "a.jpg" },
    ],
    defaults: {
      "x-d": 1,
      showFullPage: "none",
      transitionMs: 1,
      background: "#000000",
    },
    readingDirection: "rtl",
    version: "0.1",
    format: "cellwalker-walkthrough",
  }) as unknown as Walkthrough;

describe("serializeWalkthrough", () => {
  test.each(Object.entries(examples))("round-trips %s", (_name, example) => {
    const w = example as Walkthrough;
    const result = parseWalkthrough(serializeWalkthrough(w));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.issues).toEqual([]);
    expect(result.walkthrough).toEqual(w);
  });

  test.each(Object.entries(examples))("is idempotent for %s", (_n, example) => {
    const first = serializeWalkthrough(example as Walkthrough);
    expect(serializeWalkthrough(parseOk(first))).toBe(first);
  });

  test("writes known keys in spec order, then the rest in insertion order", () => {
    const small = {
      views: [
        {
          cells: [
            {
              "x-c": 1,
              shape: { "x-s": 2, h: 2, y: 0, w: 1, x: 0, type: "rect" },
              id: "a",
            },
          ],
          pages: ["a.jpg"],
          id: "v",
        },
      ],
      pages: [{ "x-p": 0, height: 2, width: 1, file: "a.jpg" }],
      "x-top": "t",
      version: "0.1",
      format: "cellwalker-walkthrough",
    } as unknown as Walkthrough;
    expect(serializeWalkthrough(small)).toBe(`{
  "format": "cellwalker-walkthrough",
  "version": "0.1",
  "pages": [
    {
      "file": "a.jpg",
      "width": 1,
      "height": 2,
      "x-p": 0
    }
  ],
  "views": [
    {
      "id": "v",
      "pages": ["a.jpg"],
      "cells": [
        {
          "id": "a",
          "shape": {
            "type": "rect",
            "x": 0,
            "y": 0,
            "w": 1,
            "h": 2,
            "x-s": 2
          },
          "x-c": 1
        }
      ]
    }
  ],
  "x-top": "t"
}
`);
  });

  test("orders every level, including shapes, bounds and defaults", () => {
    const parsed = JSON.parse(serializeWalkthrough(scrambled()));
    const view = parsed.views[0];
    expect(Object.keys(parsed)).toEqual([
      "format",
      "version",
      "readingDirection",
      "defaults",
      "pages",
      "views",
      "x-top",
    ]);
    expect(Object.keys(parsed.defaults)).toEqual([
      "background",
      "transitionMs",
      "showFullPage",
      "x-d",
    ]);
    expect(Object.keys(parsed.pages[0])).toEqual([
      "file",
      "width",
      "height",
      "sha256",
      "zeta",
    ]);
    expect(Object.keys(view)).toEqual([
      "id",
      "pages",
      "showFullPage",
      "background",
      "transitionMs",
      "cells",
      "unknownView",
    ]);
    expect(Object.keys(view.cells[0])).toEqual([
      "id",
      "shape",
      "transitionMs",
      "x-cell",
    ]);
    expect(Object.keys(view.cells[0].shape)).toEqual([
      "type",
      "x",
      "y",
      "w",
      "h",
      "bounds",
      "x-s",
    ]);
    expect(Object.keys(view.cells[0].shape.bounds)).toEqual([
      "x",
      "y",
      "w",
      "h",
      "x-b",
    ]);
    expect(Object.keys(view.cells[1].shape)).toEqual([
      "type",
      "bounds",
      "extra",
    ]);
    expect(Object.keys(view.cells[2].shape)).toEqual(["type", "points", "x-p"]);
  });

  test("keeps unknown values untouched, without reordering their keys", () => {
    const text = serializeWalkthrough(scrambled());
    const parsed = JSON.parse(text);
    expect(parsed["x-top"]).toEqual({ z: 1, a: { y: [3, 1, 2], b: null } });
    expect(Object.keys(parsed["x-top"])).toEqual(["z", "a"]);
    expect(Object.keys(parsed["x-top"].a)).toEqual(["y", "b"]);
    expect(parsed["x-top"].a.y).toEqual([3, 1, 2]);
  });

  test("prints each polygon point on one line", () => {
    const text = serializeWalkthrough(example1 as Walkthrough);
    expect(text).toContain(
      `"points": [\n              [0.03, 0.35],\n              [0.62, 0.35],`,
    );
    expect(text).not.toMatch(/\[\n\s+\d/);
  });

  test("prints a two-page view's pages on one line", () => {
    const w = structuredClone(example1) as unknown as Walkthrough;
    w.pages = [
      { file: "010.png", width: 1, height: 2 },
      { file: "011.png", width: 1, height: 2 },
    ];
    w.views = [{ ...w.views[0]!, pages: ["010.png", "011.png"] }];
    const text = serializeWalkthrough(w);
    expect(text).toContain('\n      "pages": ["010.png", "011.png"],\n');
    expect(parseOk(text).views[0]!.pages).toEqual(["010.png", "011.png"]);
  });

  test("escapes view page names that need it", () => {
    const name = 'a"b\\c-é日.png';
    const w = structuredClone(example1) as unknown as Walkthrough;
    w.pages[0]!.file = name;
    w.views[0]!.pages = [name];
    const text = serializeWalkthrough(w);
    expect(JSON.parse(text).views[0].pages).toEqual([name]);
    expect(JSON.parse(text).pages[0].file).toBe(name);
  });

  test("keeps the top-level pages objects multi-line", () => {
    const text = serializeWalkthrough(example1 as Walkthrough);
    expect(text).toMatch(/\n {2}"pages": \[\n {4}\{\n {6}"file": /);
  });

  test("does not touch string values that look like points", () => {
    const w = scrambled();
    (w as Record<string, unknown>)["x-note"] = "[\n 1,\n 2\n]";
    expect(JSON.parse(serializeWalkthrough(w))["x-note"]).toBe("[\n 1,\n 2\n]");
  });

  test("formats with 2-space indent, one trailing newline, no BOM", () => {
    const text = serializeWalkthrough(example2 as Walkthrough);
    expect(text.endsWith("}\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text.startsWith('{\n  "format"')).toBe(true);
    for (const line of text.split("\n")) {
      const indent = line.length - line.trimStart().length;
      expect(indent % 2).toBe(0);
    }
  });

  test("keeps non-ASCII text as is", () => {
    const w = structuredClone(example1) as unknown as Walkthrough;
    w.pages[0]!.file = "ページ😀.jpg";
    w.views[0]!.pages = ["ページ😀.jpg"];
    const text = serializeWalkthrough(w);
    expect(text).toContain("ページ😀.jpg");
    expect(parseOk(text).pages[0]!.file).toBe("ページ😀.jpg");
  });

  test("does not write absent optional fields or undefined", () => {
    const w = structuredClone(example1) as unknown as Walkthrough;
    delete w.readingDirection;
    delete w.defaults;
    w.views[0]!.showFullPage = undefined;
    (w.views[0] as Record<string, unknown>)["x-gone"] = undefined;
    const text = serializeWalkthrough(w);
    expect(text).not.toContain("readingDirection");
    expect(text).not.toContain("defaults");
    expect(text).not.toContain("undefined");
    expect(text).not.toContain("x-gone");
    expect(text).not.toContain('showFullPage": "before');
    expect(JSON.parse(text).views[0]).not.toHaveProperty("showFullPage");
  });

  test("does not mutate its input", () => {
    const w = scrambled();
    const before = structuredClone(w);
    serializeWalkthrough(w);
    expect(w).toEqual(before);
    expect(Object.keys(w)).toEqual(Object.keys(before));
    expect(Object.keys(w.views[0]!)).toEqual(Object.keys(before.views[0]!));
  });

  test("throws a clear error for invalid input", () => {
    const bad = structuredClone(example1) as unknown as Walkthrough;
    bad.views[0]!.pages = [];
    expect(() => serializeWalkthrough(bad)).toThrow(TypeError);
    expect(() => serializeWalkthrough(bad)).toThrow(/views\.0\.pages/);
    expect(() => serializeWalkthrough({} as Walkthrough)).toThrow(
      /invalid walkthrough/,
    );
  });

  test("rejects what the reader only warns about", () => {
    const input = structuredClone(example1) as unknown as Walkthrough;
    input.pages.push({ ...input.pages[0]! });
    input.views[1]!.id = "cover";

    const result = parseWalkthrough(JSON.stringify(input));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.issues.map((i) => i.code).sort()).toEqual([
      "duplicate_file",
      "duplicate_id",
    ]);
    expect(() => serializeWalkthrough(result.walkthrough)).toThrow(TypeError);
    expect(() => serializeWalkthrough(result.walkthrough)).toThrow(
      /pages\.2\.file: file "001\.jpg" is already listed at pages\.0; views\.1\.id: id "cover" is already used at views\.0/,
    );
  });
});
