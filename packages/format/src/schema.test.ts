import { describe, expect, test } from "vitest";
import { WalkthroughSchema } from "./index.js";

// Examples from docs/walkthrough-format.md, sections 11.1 and 11.2.
const example1 = {
  format: "cellwalker-walkthrough",
  version: "0.1",
  readingDirection: "ltr",
  defaults: {
    background: "#000000",
    transitionMs: 400,
    showFullPage: "none",
  },
  pages: [
    {
      file: "001.jpg",
      width: 1988,
      height: 3056,
      sha256:
        "3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b8550",
    },
    {
      file: "002.jpg",
      width: 1988,
      height: 3056,
      sha256:
        "a1f3c8d2e4b5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f",
    },
  ],
  views: [
    {
      id: "cover",
      pages: ["001.jpg"],
      cells: [],
    },
    {
      id: "p2",
      pages: ["002.jpg"],
      showFullPage: "after",
      cells: [
        {
          id: "p2-1",
          shape: {
            type: "rect",
            x: 0.03,
            y: 0.03,
            w: 0.59,
            h: 0.3,
          },
        },
        {
          id: "p2-2",
          shape: {
            type: "polygon",
            points: [
              [0.03, 0.35],
              [0.62, 0.35],
              [0.62, 0.62],
              [0.03, 0.7],
            ],
          },
        },
        {
          id: "p2-reveal",
          shape: {
            type: "full",
          },
          transitionMs: 900,
        },
        {
          id: "p2-3",
          shape: {
            type: "polygon",
            points: [
              [0.03, 0.72],
              [0.62, 0.64],
              [0.62, 0.97],
              [0.03, 0.97],
            ],
          },
        },
      ],
    },
  ],
};

const example2 = {
  format: "cellwalker-walkthrough",
  version: "0.1",
  readingDirection: "rtl",
  defaults: {
    background: "#111111",
    transitionMs: 350,
    showFullPage: "before",
  },
  pages: [
    {
      file: "009.png",
      width: 1200,
      height: 1800,
    },
    {
      file: "010.png",
      width: 1200,
      height: 1800,
    },
    {
      file: "011.png",
      width: 1200,
      height: 1800,
    },
  ],
  views: [
    {
      id: "p9",
      pages: ["009.png"],
      showFullPage: "none",
      cells: [
        {
          shape: {
            type: "rect",
            x: 0.33,
            y: 0.02,
            w: 0.32,
            h: 0.4,
          },
        },
        {
          shape: {
            type: "rect",
            x: 0.02,
            y: 0.02,
            w: 0.3,
            h: 0.4,
          },
        },
        {
          shape: {
            type: "polygon",
            points: [
              [0.02, 0.44],
              [0.65, 0.44],
              [0.65, 0.98],
              [0.02, 0.9],
            ],
          },
        },
      ],
    },
    {
      id: "spread-10-11",
      pages: ["010.png", "011.png"],
      showFullPage: "both",
      cells: [
        {
          id: "gutter",
          shape: {
            type: "polygon",
            points: [
              [0.3, 0.03],
              [1.31, 0.03],
              [1.31, 0.45],
              [0.3, 0.52],
            ],
          },
        },
        {
          shape: {
            type: "rect",
            x: 0.69,
            y: 0.5,
            w: 0.62,
            h: 0.47,
          },
        },
        {
          id: "reveal",
          shape: {
            type: "rect",
            x: 0.02,
            y: 0.55,
            w: 0.64,
            h: 0.42,
          },
          background: "#ffffff",
          transitionMs: 1200,
        },
      ],
    },
  ],
};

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
