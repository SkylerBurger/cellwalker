import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@cellwalker/format";
import { gridCells, gridWalkthrough } from "./grid-walkthrough.js";
import { withTransitionMs } from "./walkthrough-tools.js";

const page = { file: "a.jpg", width: 2000, height: 3000 };

describe("gridCells", () => {
  it("makes 2 x 3 rect cells in reading order, inside the page", () => {
    const cells = gridCells(page);
    expect(cells).toHaveLength(6);
    const rects = cells.map(
      (c) => c.shape as { x: number; y: number; w: number; h: number },
    );
    expect(rects[1]!.x).toBeGreaterThan(rects[0]!.x);
    expect(rects[1]!.y).toBe(rects[0]!.y);
    expect(rects[2]!.y).toBeGreaterThan(rects[0]!.y);
    for (const r of rects) {
      expect(r.x).toBeGreaterThan(0);
      expect(r.y).toBeGreaterThan(0);
      expect(r.x + r.w).toBeLessThan(2 / 3);
      expect(r.y + r.h).toBeLessThan(1);
    }
  });

  it("leaves a gutter between neighbours", () => {
    const [a, b, c] = gridCells(page, { gutter: 0.02 }).map(
      (cell) => cell.shape as { x: number; y: number; w: number; h: number },
    );
    expect(b!.x - (a!.x + a!.w)).toBeCloseTo(0.02);
    expect(c!.y - (a!.y + a!.h)).toBeCloseTo(0.02);
  });
});

describe("gridWalkthrough", () => {
  it("is a valid walkthrough with one view per page", () => {
    const pages = [page, { ...page, file: "b.jpg" }];
    const result = parseWalkthrough(gridWalkthrough(pages));
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    if (result.ok) {
      expect(result.walkthrough.views).toHaveLength(2);
      expect(result.walkthrough.defaults?.showFullPage).toBe("before");
    }
  });
});

describe("withTransitionMs", () => {
  it("sets the default and removes the overrides without changing the input", () => {
    const wt = gridWalkthrough([page]);
    wt.views[0]!.transitionMs = 900;
    wt.views[0]!.cells[0]!.transitionMs = 0;
    const out = withTransitionMs(wt, 250);
    expect(out.defaults?.transitionMs).toBe(250);
    expect(out.defaults?.showFullPage).toBe("before");
    expect(out.views[0]!.transitionMs).toBeUndefined();
    expect(out.views[0]!.cells[0]!.transitionMs).toBeUndefined();
    expect(out.views[0]!.cells).toHaveLength(6);
    expect(wt.views[0]!.transitionMs).toBe(900);
    expect(wt.views[0]!.cells[0]!.transitionMs).toBe(0);
  });
});
