import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import { buildSteps, planPages, type Step } from "./index.js";

const rect = (w: number, h: number) => ({
  shape: { type: "rect", x: 0, y: 0, w, h },
});

/**
 * Pages are 1000 x 2000 (view width 0.5) unless noted. The viewport used below
 * is 500 x 1000 with no padding, so a full step has zoom 1000.
 */
function make(views: Record<string, unknown>[]): Step[] {
  const files = ["a", "b", "c", "d", "e", "wide"].map((n) => `${n}.jpg`);
  const result = parseWalkthrough({
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: files.map((file) => ({
      file,
      width: file === "wide.jpg" ? 6000 : 1000,
      height: 2000,
    })),
    views,
  });
  if (!result.ok) throw new Error("test walkthrough failed to parse");
  return buildSteps(result.walkthrough);
}

const viewport = { width: 500, height: 1000 };
const options = { padding: 0 };
const single = (file: string, cells: unknown[] = []) => ({
  pages: [file],
  cells,
});
const files = (r: { file: string }[]) => r.map((x) => x.file);

describe("planPages order", () => {
  const steps = make([
    single("a.jpg", [rect(1, 1), rect(1, 1)]),
    single("b.jpg"),
    single("c.jpg", [rect(1, 1), rect(1, 1)]),
    single("d.jpg"),
    single("e.jpg"),
  ]);
  // steps: a a b c c d e

  it("covers the current view, then next, then previous", () => {
    expect(files(planPages(steps, 2, viewport, 1, options))).toEqual([
      "b.jpg",
      "c.jpg",
      "a.jpg",
    ]);
  });

  it("treats steps of one view as one view", () => {
    expect(files(planPages(steps, 0, viewport, 1, options))).toEqual([
      "a.jpg",
      "b.jpg",
    ]);
    expect(files(planPages(steps, 4, viewport, 1, options))).toEqual([
      "c.jpg",
      "d.jpg",
      "b.jpg",
    ]);
  });

  it("alternates by distance with more neighbours", () => {
    const plan = planPages(steps, 3, viewport, 1, {
      ...options,
      neighbours: 2,
    });
    expect(files(plan)).toEqual(["c.jpg", "d.jpg", "b.jpg", "e.jpg", "a.jpg"]);
  });

  it("covers only the current view with no neighbours", () => {
    const plan = planPages(steps, 3, viewport, 1, {
      ...options,
      neighbours: 0,
    });
    expect(files(plan)).toEqual(["c.jpg"]);
  });

  it.each([Infinity, Number.MAX_VALUE, 1e9])(
    "covers every view with neighbours %s, and returns",
    (neighbours) => {
      const plan = planPages(steps, 3, viewport, 1, { ...options, neighbours });
      expect(files(plan)).toEqual([
        "c.jpg",
        "d.jpg",
        "b.jpg",
        "e.jpg",
        "a.jpg",
      ]);
    },
  );

  it("treats NaN neighbours as the default", () => {
    const plan = planPages(steps, 3, viewport, 1, {
      ...options,
      neighbours: NaN,
    });
    expect(files(plan)).toEqual(["c.jpg", "d.jpg", "b.jpg"]);
  });

  it("rejects a bad index", () => {
    expect(() => planPages(steps, 7, viewport, 1)).toThrow(RangeError);
    expect(() => planPages([], 0, viewport, 1)).toThrow(RangeError);
  });
});

describe("planPages size", () => {
  it("uses the closest zoom over the view's steps", () => {
    // Rects are in view units. The first fits at zoom 1000, the second (a
    // quarter of the view width, half its height) at min(2000, 2000).
    const steps = make([single("a.jpg", [rect(0.5, 1), rect(0.25, 0.5)])]);
    const [r] = planPages(steps, 0, viewport, 1, options);
    expect(r).toEqual({ file: "a.jpg", width: 1000, height: 2000 });
  });

  it("scales with the pixel ratio and follows the aspect ratio", () => {
    const steps = make([single("a.jpg")]);
    expect(planPages(steps, 0, viewport, 1, options)[0]).toEqual({
      file: "a.jpg",
      width: 500,
      height: 1000,
    });
    expect(planPages(steps, 0, viewport, 0.5, options)[0]).toEqual({
      file: "a.jpg",
      width: 250,
      height: 500,
    });
  });

  it("never exceeds the declared page size", () => {
    const steps = make([single("a.jpg")]);
    expect(planPages(steps, 0, viewport, 10, options)[0]).toEqual({
      file: "a.jpg",
      width: 1000,
      height: 2000,
    });
  });

  it("uses the default padding unless given", () => {
    const steps = make([single("a.jpg")]);
    const padded = planPages(steps, 0, viewport, 1)[0]!;
    // 4% of 500 = 20 px on each side: zoom 920 by width.
    expect(padded.height).toBe(920);
    expect(planPages(steps, 0, viewport, 1, { padding: 0.1 })[0]!.height).toBe(
      800,
    );
  });

  it("caps width x height and stays within the cap after rounding", () => {
    const steps = make([single("a.jpg")]);
    for (const maxPixels of [100_000, 99_999, 77_777, 12_345]) {
      const [r] = planPages(steps, 0, viewport, 1, { ...options, maxPixels });
      expect(r!.width * r!.height).toBeLessThanOrEqual(maxPixels);
      expect(r!.width * r!.height).toBeGreaterThan(maxPixels * 0.9);
      expect(Number.isInteger(r!.width)).toBe(true);
      expect(Number.isInteger(r!.height)).toBe(true);
    }
  });

  it("uses a default cap of 8,000,000 pixels", () => {
    const steps = make([single("wide.jpg")]);
    const [r] = planPages(steps, 0, { width: 5000, height: 10000 }, 1, options);
    expect(r!.width * r!.height).toBeLessThanOrEqual(8_000_000);
    expect(r!.width * r!.height).toBeGreaterThan(7_900_000);
  });

  it("never plans less than one pixel", () => {
    const steps = make([single("wide.jpg")]);
    const [r] = planPages(steps, 0, viewport, 0.0001, options);
    expect(r!.width).toBeGreaterThanOrEqual(1);
    expect(r!.height).toBe(1);
  });

  it("sizes every page of a two-page view by its own aspect ratio", () => {
    const steps = make([{ pages: ["a.jpg", "wide.jpg"], cells: [] }]);
    // View width 0.5 + 3 = 3.5; zoom = min(500/3.5, 1000) = 142.857.
    const plan = planPages(steps, 0, viewport, 1, options);
    expect(plan).toEqual([
      { file: "a.jpg", width: 71, height: 143 },
      { file: "wide.jpg", width: 429, height: 143 },
    ]);
  });
});

describe("planPages shared files", () => {
  it("lists a file once, at its first position, at the largest size", () => {
    const steps = make([
      single("a.jpg", [rect(1, 1)]),
      single("b.jpg"),
      // a.jpg again, in a closer view
      single("a.jpg", [rect(0.25, 0.5)]),
    ]);
    const plan = planPages(steps, 1, viewport, 1, options);
    expect(files(plan)).toEqual(["b.jpg", "a.jpg"]);
    expect(plan[1]).toEqual({ file: "a.jpg", width: 1000, height: 2000 });
  });
});

describe("planPages zoomFactor", () => {
  const steps = make([
    single("a.jpg", [rect(0.5, 0.5)]),
    single("b.jpg", [rect(0.5, 0.5)]),
  ]);
  // Fit zoom of each is 2000, so 2000 device px tall at ratio 1 hits the page.
  const small = make([
    single("a.jpg", [rect(1, 1)]),
    single("b.jpg", [rect(1, 1)]),
  ]);

  it("multiplies the current view's request only", () => {
    const base = planPages(small, 0, viewport, 0.25, options);
    const zoomed = planPages(small, 0, viewport, 0.25, {
      ...options,
      zoomFactor: 2,
    });
    expect(zoomed[0]!.height).toBe(base[0]!.height * 2);
    expect(zoomed[1]).toEqual(base[1]);
  });

  it("stays within the source height and maxPixels", () => {
    const r = planPages(steps, 0, viewport, 1, { ...options, zoomFactor: 5 });
    expect(r[0]!.height).toBe(2000);
    expect(r[0]!.width).toBe(1000);
    const capped = planPages(small, 0, viewport, 1, {
      ...options,
      zoomFactor: 5,
      maxPixels: 100_000,
    });
    expect(capped[0]!.width * capped[0]!.height).toBeLessThanOrEqual(100_000);
  });

  it("ignores a bad factor", () => {
    const base = planPages(small, 0, viewport, 0.25, options);
    for (const zoomFactor of [NaN, 0, -2, Infinity]) {
      expect(
        planPages(small, 0, viewport, 0.25, { ...options, zoomFactor }),
      ).toEqual(base);
    }
  });
});
