import { describe, expect, test } from "vitest";
import { WalkthroughSchema } from "./index.js";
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
