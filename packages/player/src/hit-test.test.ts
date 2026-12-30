import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import type { Walkthrough } from "@panelwalker/format";
import { buildSteps } from "./index.js";
import { cellAt } from "./hit-test.js";

const rect = { type: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
const triangle = {
  type: "polygon",
  points: [
    [0.1, 0.1],
    [0.5, 0.1],
    [0.1, 0.9],
  ],
};

function make(views: Record<string, unknown>[], top = {}): Walkthrough {
  const result = parseWalkthrough({
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: [
      { file: "a.jpg", width: 1000, height: 2000 },
      { file: "b.jpg", width: 1000, height: 2000 },
    ],
    views,
    ...top,
  });
  if (!result.ok) throw new Error("test walkthrough failed to parse");
  return result.walkthrough;
}

describe("cellAt", () => {
  it("hits a rect cell", () => {
    const steps = buildSteps(
      make([{ pages: ["a.jpg"], cells: [{ shape: rect }] }]),
    );
    expect(cellAt(steps, 0, [0.2, 0.3])).toBe(0);
  });

  it("tests the polygon, not just its bounds", () => {
    const steps = buildSteps(
      make([{ pages: ["a.jpg"], cells: [{ shape: triangle }] }]),
    );
    expect(cellAt(steps, 0, [0.15, 0.2])).toBe(0);
    // Inside the bounding box, outside the triangle.
    expect(cellAt(steps, 0, [0.45, 0.8])).toBeNull();
  });

  it("returns null on a miss", () => {
    const steps = buildSteps(
      make([{ pages: ["a.jpg"], cells: [{ shape: rect }] }]),
    );
    expect(cellAt(steps, 0, [0.45, 0.3])).toBeNull();
    expect(cellAt(steps, 0, [0.2, 0.9])).toBeNull();
  });

  it("returns the earlier step where cells overlap", () => {
    const steps = buildSteps(
      make([
        {
          pages: ["a.jpg"],
          cells: [
            { shape: rect },
            { shape: { type: "rect", x: 0.15, y: 0.25, w: 0.3, h: 0.4 } },
          ],
        },
      ]),
    );
    expect(cellAt(steps, 0, [0.2, 0.3])).toBe(0);
    expect(cellAt(steps, 0, [0.42, 0.62])).toBe(1);
  });

  it("ignores steps of other views", () => {
    const steps = buildSteps(
      make([
        { pages: ["a.jpg"], cells: [{ shape: rect }] },
        { pages: ["b.jpg"], cells: [{ shape: rect }] },
      ]),
    );
    expect(steps).toHaveLength(2);
    expect(cellAt(steps, 0, [0.2, 0.3])).toBe(0);
    expect(cellAt(steps, 1, [0.2, 0.3])).toBe(1);
    expect(cellAt(steps, 2, [0.2, 0.3])).toBeNull();
  });

  it("ignores full-page steps", () => {
    const steps = buildSteps(
      make([
        {
          pages: ["a.jpg"],
          showFullPage: "before",
          cells: [{ shape: rect }],
        },
      ]),
    );
    expect(steps.map((s) => s.kind)).toEqual(["full", "cell"]);
    // Inside the full step's bounds but outside the cell.
    expect(cellAt(steps, 0, [0.45, 0.8])).toBeNull();
    expect(cellAt(steps, 0, [0.2, 0.3])).toBe(1);
  });

  it("counts a cell whose shape is full", () => {
    const steps = buildSteps(
      make([{ pages: ["a.jpg"], cells: [{ shape: { type: "full" } }] }]),
    );
    expect(steps.map((s) => s.kind)).toEqual(["full"]);
    expect(cellAt(steps, 0, [0.2, 0.3])).toBe(0);
  });
});
