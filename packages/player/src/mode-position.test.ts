import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import {
  mapSliceCamera,
  pageLanding,
  pageSliceStep,
  pageStep,
  stepLanding,
  stepPage,
  suggestPageMode,
} from "./mode-position.js";
import { buildSteps, type Step } from "./steps.js";
import { buildPageWalkthrough } from "./page-walkthrough.js";
import { stepFrame } from "./transition.js";

const rect = (x: number, y = 0.2) => ({
  shape: { type: "rect", x, y, w: 0.1, h: 0.1 },
});

const files = ["p0", "p1", "p2", "p3", "p4", "p5"];

/**
 * Steps: view 0 (p0) -> 0, 1; view 1 (spread p1 p2) -> 2 (left on screen),
 * 3 (right on screen); view 2 (p3, no cells) -> 4; view 3 (p5) -> 5. Page p4
 * is in no view. Each page is 0.5 wide in view space, so a spread is 1 wide.
 */
function steps(direction: "ltr" | "rtl" = "ltr", pages = files): Step[] {
  const result = parseWalkthrough({
    format: "cellwalker-walkthrough",
    version: "0.1",
    readingDirection: direction,
    pages: pages.map((file) => ({ file, width: 1000, height: 2000 })),
    views: [
      { pages: ["p0"], cells: [rect(0.1), rect(0.3)] },
      { pages: ["p1", "p2"], cells: [rect(0.1), rect(0.7)] },
      { pages: ["p3"], cells: [] },
      { pages: ["p5"], cells: [rect(0.1)] },
    ],
  });
  if (!result.ok) throw new Error("fixture failed to parse");
  return buildSteps(result.walkthrough);
}

describe("stepPage", () => {
  it("is the page under the centre of a cell", () => {
    const all = steps();
    expect(all.map(stepPage)).toEqual(["p0", "p0", "p1", "p2", "p3", "p5"]);
  });

  it("follows the layout of a right-to-left spread", () => {
    const all = steps("rtl");
    expect(stepPage(all[2]!)).toBe("p2");
    expect(stepPage(all[3]!)).toBe("p1");
  });

  it("is the first file in reading order for a full step on a spread", () => {
    const full = steps()[2]!;
    const spreadFull = (direction: "ltr" | "rtl"): Step => ({
      ...steps(direction)[2]!,
      kind: "full",
      cellIndex: null,
    });
    expect(full.view.files).toEqual(["p1", "p2"]);
    expect(stepPage(spreadFull("ltr"))).toBe("p1");
    expect(stepPage(spreadFull("rtl"))).toBe("p1");
  });

  it("goes to the nearest page when the centre is on none", () => {
    const base = steps()[2]!;
    const at = (x: number, y = 0.5): Step => ({
      ...base,
      bounds: { x, y, w: 0, h: 0 },
    });
    expect(stepPage(at(-3))).toBe("p1");
    expect(stepPage(at(7))).toBe("p2");
    // Above and below the view still count as the page beside them.
    expect(stepPage(at(0.9, 5))).toBe("p2");
    expect(stepPage(at(0.1, -5))).toBe("p1");
  });
});

describe("suggestPageMode", () => {
  it("is true only for strictly more than half of the views without steps", () => {
    // The fixture plays 4 views.
    expect(suggestPageMode(4, steps())).toBe(false);
    expect(suggestPageMode(8, steps())).toBe(false);
    expect(suggestPageMode(9, steps())).toBe(true);
    expect(suggestPageMode(1, [])).toBe(true);
    expect(suggestPageMode(0, [])).toBe(false);
  });
});

describe("pageLanding", () => {
  const only =
    (...usable: number[]) =>
    (index: number) =>
      usable.includes(index);
  it("keeps a usable page", () => {
    expect(pageLanding("p2", files, only(0, 2, 3))).toBe(2);
  });
  it("takes the next usable page, else the closest earlier one", () => {
    expect(pageLanding("p1", files, only(0, 2, 3))).toBe(2);
    expect(pageLanding("p4", files, only(0, 2, 3))).toBe(3);
    expect(pageLanding("p5", files, only(0, 2, 3))).toBe(3);
    expect(pageLanding("p5", files, only(0, 1))).toBe(1);
  });
  it("is null when no page is usable", () => {
    expect(pageLanding("p1", files, only())).toBeNull();
  });
});

describe("pageStep", () => {
  const all = steps();
  it("is the first step of the page", () => {
    expect(files.slice(0, 4).map((f) => pageStep(f, all))).toEqual([
      0, 2, 3, 4,
    ]);
  });
  it("is the first step of the spread for a page with no step of its own", () => {
    const onlyLeft = all.filter((s) => s !== all[3]);
    expect(pageStep("p2", onlyLeft)).toBe(2);
  });
  it("is null for a page in no view, with no fallback to its neighbours", () => {
    expect(pageStep("p4", all)).toBeNull();
    expect(pageStep("p0", [])).toBeNull();
  });
});

describe("stepLanding", () => {
  const all = steps();
  it("returns the exact step of the departure on the same page", () => {
    expect(stepLanding("p0", files, all, { step: 1, page: "p0" })).toBe(1);
  });
  it("ignores a departure from another page, or out of range", () => {
    expect(stepLanding("p0", files, all, { step: 4, page: "p3" })).toBe(0);
    expect(stepLanding("p0", files, all, { step: 99, page: "p0" })).toBe(0);
  });
  it("takes the first step of the page", () => {
    expect(stepLanding("p2", files, all)).toBe(3);
    expect(stepLanding("p3", files, all)).toBe(4);
  });
  it("takes the first step whose view contains the page", () => {
    // A cell on p1 hides p2's own step only if p2 has none; remove it.
    const onlyLeft = all.filter((s) => s !== all[3]);
    expect(stepLanding("p2", files, onlyLeft)).toBe(2);
  });
  it("goes forward in book order, then back, for a page without steps", () => {
    expect(stepLanding("p4", files, all)).toBe(5);
    const withoutLast = all.slice(0, 5);
    expect(stepLanding("p4", files, withoutLast)).toBe(4);
    expect(stepLanding("p5", files, withoutLast)).toBe(4);
  });
  it("is null with no steps", () => {
    expect(stepLanding("p0", files, [])).toBeNull();
  });
});

describe("pageSliceStep", () => {
  const viewport = { width: 800, height: 600 };
  const viewOf = (all: Step[], files: string[]) =>
    all.find((s) => s.view.files.join() === files.join())!.view;

  it("is the whole view for a single page, like its full step", () => {
    const all = steps();
    const view = viewOf(all, ["p3"]);
    const full = all.find((s) => s.view === view)!;
    const slice = pageSliceStep(view, "p3")!;
    expect(slice.view).toBe(view);
    expect(slice.kind).toBe("full");
    expect(slice.cellIndex).toBeNull();
    expect(slice.bounds).toEqual(full.bounds);
    expect(slice.mask).toEqual(full.mask);
  });

  it("is each page's half of a spread", () => {
    const view = viewOf(steps(), ["p1", "p2"]);
    expect(pageSliceStep(view, "p1")!.bounds).toEqual({
      x: 0,
      y: 0,
      w: 0.5,
      h: 1,
    });
    const right = pageSliceStep(view, "p2")!;
    expect(right.bounds).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(right.mask).toEqual([
      [0.5, 0],
      [1, 0],
      [1, 1],
      [0.5, 1],
    ]);
  });

  it("follows a right-to-left layout", () => {
    const view = viewOf(steps("rtl"), ["p1", "p2"]);
    expect(pageSliceStep(view, "p1")!.bounds.x).toBe(0.5);
    expect(pageSliceStep(view, "p2")!.bounds.x).toBe(0);
  });

  it("is null for a file not in the view", () => {
    const view = viewOf(steps(), ["p1", "p2"]);
    expect(pageSliceStep(view, "p3")).toBeNull();
  });

  it("takes background and duration from options", () => {
    const view = viewOf(steps(), ["p3"]);
    const slice = pageSliceStep(view, "p3", {
      background: "#112233",
      transitionMs: 90,
    })!;
    expect(slice.background).toBe("#112233");
    expect(slice.transitionMs).toBe(90);
  });

  it("frames a page as the page-mode player does", () => {
    for (const direction of ["ltr", "rtl"] as const) {
      const all = steps(direction);
      const view = viewOf(all, ["p1", "p2"]);
      const pageMode = buildSteps(
        buildPageWalkthrough(
          files.map((file) => ({ file, width: 1000, height: 2000 })),
          { readingDirection: direction },
        ),
      );
      for (const file of ["p1", "p2"]) {
        const slice = pageSliceStep(view, file)!;
        const guided = stepFrame(slice, viewport);
        const alone = stepFrame(
          pageMode.find((s) => s.view.files[0] === file)!,
          viewport,
        );
        const { offsetX } = view.layout.pages[view.files.indexOf(file)]!;
        expect(guided.camera.zoom).toBeCloseTo(alone.camera.zoom, 9);
        expect(guided.camera.center[0] - offsetX).toBeCloseTo(
          alone.camera.center[0],
          9,
        );
        expect(guided.camera.center[1]).toBeCloseTo(alone.camera.center[1], 9);
        expect(guided.background).toBe(alone.background);
      }
    }
  });
});

describe("mapSliceCamera", () => {
  const viewOf = (all: Step[], files: string[]) =>
    all.find((s) => s.view.files.join() === files.join())!.view;

  it("shifts the centre by the page's offset in the other view, keeping the zoom", () => {
    const page = viewOf(steps(), ["p3"]);
    const spread = viewOf(steps(), ["p1", "p2"]);
    // p2 is at 0 in a view of its own, and at 0.5 in the spread.
    const alone = pageSliceStep(page, "p3")!;
    const right = pageSliceStep(spread, "p2")!;
    const camera = { center: [0.2, 0.4] as const, zoom: 700 };
    expect(mapSliceCamera(camera, alone, right)).toEqual({
      center: [0.7, 0.4],
      zoom: 700,
    });
    expect(mapSliceCamera(camera, right, alone)).toEqual({
      center: [-0.3, 0.4],
      zoom: 700,
    });
  });

  it("is the same camera when the offsets are equal", () => {
    const view = viewOf(steps(), ["p3"]);
    const slice = pageSliceStep(view, "p3")!;
    const camera = { center: [0.3, 0.6] as const, zoom: 2 };
    expect(mapSliceCamera(camera, slice, slice)).toEqual(camera);
  });

  it("is null if the slices differ in size", () => {
    const all = steps();
    const a = pageSliceStep(viewOf(all, ["p3"]), "p3")!;
    const wide = all.find((s) => s.view.files.length === 2)!;
    const b = { ...a, bounds: { ...a.bounds, w: wide.bounds.w } };
    expect(mapSliceCamera({ center: [0, 0], zoom: 1 }, a, b)).toBeNull();
  });
});
