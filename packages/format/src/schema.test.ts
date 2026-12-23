import { describe, expect, test } from "vitest";
import { WalkthroughSchema, WritableWalkthroughSchema } from "./index.js";
import { example1, example2 } from "./test-examples.js";

// Tests mutate deep paths of the example, so loose typing is intentional.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const clone = <T>(value: T): T => structuredClone(value);

describe("WalkthroughSchema", () => {
  test("parses spec example 11.1", () => {
    expect(WalkthroughSchema.safeParse(example1).success).toBe(true);
  });

  test("parses spec example 11.2", () => {
    expect(WalkthroughSchema.safeParse(example2).success).toBe(true);
  });

  test("keeps unknown and x- fields at every level", () => {
    const input = clone(example1) as Doc;
    input["x-top"] = 1;
    input.future = { a: 1 };
    input.views[1]["x-view"] = "v";
    input.views[1].cells[0]["x-cell"] = "c";
    input.views[1].cells[0].shape["x-shape"] = "s";
    input.views[1].cells[1].shape.extra = true;

    const result = WalkthroughSchema.safeParse(input);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(input);
  });

  test("accepts an unknown shape type that has bounds", () => {
    const input = clone(example1) as Doc;
    input.views[1].cells[0].shape = {
      type: "curve",
      bounds: { x: 0, y: 0, w: 0.5, h: 0.5 },
      d: "M0 0",
    };
    expect(WalkthroughSchema.safeParse(input).success).toBe(true);
  });

  const invalid: [string, (w: Doc) => void][] = [
    ["wrong format", (w) => (w.format = "other")],
    ["bad version", (w) => (w.version = "1")],
    ["missing views", (w) => delete w.views],
    ["bad reading direction", (w) => (w.readingDirection = "up")],
    ["bad background color", (w) => (w.defaults.background = "#fff")],
    ["negative transitionMs", (w) => (w.defaults.transitionMs = -1)],
    ["bad page sha256", (w) => (w.pages[0].sha256 = "ABC")],
    ["zero page width", (w) => (w.pages[0].width = 0)],
    ["view with no pages", (w) => (w.views[0].pages = [])],
    ["view with three pages", (w) => (w.views[0].pages = ["a", "b", "c"])],
    ["rect with zero width", (w) => (w.views[1].cells[0].shape.w = 0)],
    [
      "polygon with two points",
      (w) =>
        (w.views[1].cells[1].shape.points = [
          [0, 0],
          [1, 1],
        ]),
    ],
    ["cell without shape", (w) => delete w.views[1].cells[0].shape],
    [
      "broken rect with bounds is not an unknown shape",
      (w) =>
        (w.views[1].cells[0].shape = {
          type: "rect",
          bounds: { x: 0, y: 0, w: 1, h: 1 },
        }),
    ],
    [
      "unknown shape without bounds",
      (w) => (w.views[1].cells[0].shape = { type: "curve" }),
    ],
  ];

  test.each(invalid)("rejects: %s", (_name, mutate) => {
    const input = clone(example1) as Doc;
    mutate(input);
    expect(WalkthroughSchema.safeParse(input).success).toBe(false);
  });
});

// zod/mini says only "Invalid input" unless a locale is loaded.
describe("messages", () => {
  test("say what is wrong", () => {
    const result = WalkthroughSchema.safeParse({
      format: "cellwalker-walkthrough",
      version: "0.1",
      defaults: { transitionMs: -5 },
      pages: "none",
      views: [],
    });
    expect(result.error?.issues.map((i) => i.message)).toEqual([
      "Too small: expected number to be >=0",
      "Invalid input: expected array, received string",
    ]);
  });
});

describe("WritableWalkthroughSchema", () => {
  const issuesOf = (input: unknown) => {
    const result = WritableWalkthroughSchema.safeParse(input);
    expect(result.success).toBe(false);
    return (result.error?.issues ?? []).map((i) => ({
      path: i.path,
      message: i.message,
    }));
  };

  test.each([
    ["example 11.1", example1],
    ["example 11.2", example2],
  ])("accepts spec %s", (_name, example) => {
    expect(WritableWalkthroughSchema.safeParse(example).success).toBe(true);
  });

  test("accepts a walkthrough with no ids", () => {
    const input = clone(example1) as Doc;
    for (const view of input.views) {
      delete view.id;
      for (const cell of view.cells) delete cell.id;
    }
    expect(WritableWalkthroughSchema.safeParse(input).success).toBe(true);
  });

  test("accepts two views that use the same page", () => {
    const input = clone(example1) as Doc;
    input.views.push({ pages: ["002.jpg"], cells: [] });
    expect(WritableWalkthroughSchema.safeParse(input).success).toBe(true);
  });

  test("still applies the base schema rules", () => {
    const input = clone(example1) as Doc;
    input.views[0].pages = [];
    expect(WritableWalkthroughSchema.safeParse(input).success).toBe(false);
  });

  test("rejects a view page that is not listed in pages", () => {
    const input = clone(example1) as Doc;
    input.views[1].pages = ["002.jpg", "004.jpg"];
    expect(issuesOf(input)).toEqual([
      {
        path: ["views", 1, "pages", 1],
        message: 'page "004.jpg" is not listed in pages',
      },
    ]);
  });

  test("page file match is case-sensitive", () => {
    const input = clone(example1) as Doc;
    input.views[0].pages = ["001.JPG"];
    expect(issuesOf(input)).toEqual([
      {
        path: ["views", 0, "pages", 0],
        message: 'page "001.JPG" is not listed in pages',
      },
    ]);
  });

  test("rejects each repeated page file, not the first", () => {
    const input = clone(example1) as Doc;
    input.pages.push({ ...input.pages[0] }, { ...input.pages[0] });
    expect(issuesOf(input)).toEqual([
      {
        path: ["pages", 2, "file"],
        message: 'file "001.jpg" is already listed at pages.0',
      },
      {
        path: ["pages", 3, "file"],
        message: 'file "001.jpg" is already listed at pages.0',
      },
    ]);
  });

  test("rejects a repeated view id", () => {
    const input = clone(example1) as Doc;
    input.views[1].id = "cover";
    expect(issuesOf(input)).toEqual([
      {
        path: ["views", 1, "id"],
        message: 'id "cover" is already used at views.0',
      },
    ]);
  });

  test("rejects a view id that clashes with a cell id", () => {
    const input = clone(example1) as Doc;
    input.views[1].cells[0].id = "cover";
    expect(issuesOf(input)).toEqual([
      {
        path: ["views", 1, "cells", 0, "id"],
        message: 'id "cover" is already used at views.0',
      },
    ]);
    // The view comes first in document order, so a later view id is the repeat.
    const later = clone(example1) as Doc;
    later.views[0].id = "p2-1";
    expect(issuesOf(later)).toEqual([
      {
        path: ["views", 1, "cells", 0, "id"],
        message: 'id "p2-1" is already used at views.0',
      },
    ]);
  });

  test("rejects cells that share an id across views", () => {
    const input = clone(example1) as Doc;
    input.views[0].cells.push({
      id: "p2-2",
      shape: { type: "full" },
    });
    expect(issuesOf(input)).toEqual([
      {
        path: ["views", 1, "cells", 1, "id"],
        message: 'id "p2-2" is already used at views.0.cells.0',
      },
    ]);
  });

  test("handles ids like __proto__", () => {
    const input = clone(example1) as Doc;
    input.views[0].id = "__proto__";
    expect(WritableWalkthroughSchema.safeParse(input).success).toBe(true);
    input.views[1].id = "__proto__";
    expect(issuesOf(input)).toEqual([
      {
        path: ["views", 1, "id"],
        message: 'id "__proto__" is already used at views.0',
      },
    ]);
  });

  test("reports all problems together", () => {
    const input = clone(example1) as Doc;
    input.pages.push({ ...input.pages[1] });
    input.views[0].pages = ["009.jpg"];
    input.views[1].id = "cover";
    input.views[1].cells[1].id = "p2-1";
    expect(issuesOf(input).map((i) => i.path.join("."))).toEqual([
      "pages.2.file",
      "views.0.pages.0",
      "views.1.id",
      "views.1.cells.1.id",
    ]);
  });

  test("WalkthroughSchema itself still accepts duplicates", () => {
    const input = clone(example1) as Doc;
    input.pages.push({ ...input.pages[0] });
    input.views[0].pages = ["009.jpg"];
    input.views[1].id = "cover";
    expect(WalkthroughSchema.safeParse(input).success).toBe(true);
  });
});
