import { describe, expect, it } from "vitest";
import type { RectShape, Shape } from "@cellwalker/format";
import { addCell, removeCell, updateCellShape } from "./cells.js";
import {
  deepFreeze,
  expectValid,
  makeDoc,
  narrow,
  rect,
  view,
} from "./test-helpers.js";

const doc = () =>
  deepFreeze(
    makeDoc(
      [narrow("a.png"), narrow("b.png")],
      [
        view(
          ["a.png"],
          [
            rect(0.1, 0.1, 0.2, 0.2, { label: "one" }),
            rect(0.3, 0.3, 0.2, 0.2),
          ],
        ),
        view(["b.png"], [rect(0.1, 0.1, 0.2, 0.2)]),
      ],
    ),
  );
const newShape: RectShape = { type: "rect", x: 0.2, y: 0.2, w: 0.1, h: 0.1 };

describe("addCell", () => {
  it("assigns an id unique across all views", () => {
    const withIds = deepFreeze(
      makeDoc(
        [narrow("a.png"), narrow("b.png")],
        [
          view(["a.png"], [rect(0, 0, 1, 1, { id: "x" })]),
          view(["b.png"], [rect(0, 0, 1, 1, { id: "y" })]),
        ],
      ),
    );
    const r = addCell(withIds, 1, newShape);
    const cells = r.walkthrough.views.flatMap((v) => v.cells);
    expect(cells.map((c) => c.id).slice(0, 2)).toEqual(["x", "y"]);
    expect(new Set(cells.map((c) => c.id)).size).toBe(3);
    expect(r.walkthrough.views[1]!.cells[1]!.shape).toEqual(newShape);
  });

  it("appends a cell and keeps other views", () => {
    const d = doc();
    const r = addCell(d, 0, newShape);
    expect(r.walkthrough.views[0]!.cells).toHaveLength(3);
    expect(r.walkthrough.views[0]!.cells[2]).toEqual({
      shape: newShape,
      id: expect.stringMatching(/^c-[0-9a-z]{8}$/) as string,
    });
    expect(r.walkthrough.views[1]).toBe(d.views[1]);
    expect(r.walkthrough.views[0]!.cells[0]).toBe(d.views[0]!.cells[0]);
    expect(r.removedCells).toBe(0);
    expect(r.droppedSettings).toBe(0);
    expectValid(r.walkthrough);
  });
  it("throws on a bad view", () => {
    expect(() => addCell(doc(), 2, newShape)).toThrow(RangeError);
    expect(() => addCell(doc(), -1, newShape)).toThrow(RangeError);
    expect(() => addCell(doc(), 0.5, newShape)).toThrow(RangeError);
  });
});

describe("updateCellShape", () => {
  it("replaces the shape and keeps other cell fields", () => {
    const d = doc();
    const r = updateCellShape(d, 0, 0, newShape);
    expect(r.walkthrough.views[0]!.cells[0]).toEqual({
      shape: newShape,
      label: "one",
    });
    expect(r.walkthrough.views[0]!.cells[1]).toBe(d.views[0]!.cells[1]);
    expect(r.walkthrough.views[1]).toBe(d.views[1]);
    expect(r.removedCells).toBe(0);
    expect(r.droppedSettings).toBe(0);
  });
  it("recomputes bounds when present", () => {
    const withBounds = {
      ...newShape,
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    } as Shape;
    const r = updateCellShape(doc(), 0, 0, withBounds);
    expect(r.walkthrough.views[0]!.cells[0]!.shape).toEqual({
      ...newShape,
      bounds: { x: 0.2, y: 0.2, w: 0.1, h: 0.1 },
    });
  });
  it("is a no-op for the same shape reference", () => {
    const d = doc();
    const r = updateCellShape(d, 0, 0, d.views[0]!.cells[0]!.shape);
    expect(r.walkthrough).toBe(d);
    expect(r.removedCells).toBe(0);
  });
  it("throws on bad indices", () => {
    expect(() => updateCellShape(doc(), 5, 0, newShape)).toThrow(RangeError);
    expect(() => updateCellShape(doc(), 0, 2, newShape)).toThrow(RangeError);
    expect(() => updateCellShape(doc(), 0, -1, newShape)).toThrow(RangeError);
  });
});

describe("removeCell", () => {
  it("removes the cell and reports it", () => {
    const d = doc();
    const r = removeCell(d, 0, 0);
    expect(r.walkthrough.views[0]!.cells).toEqual([d.views[0]!.cells[1]]);
    expect(r.walkthrough.views[1]).toBe(d.views[1]);
    expect(r.removedCells).toBe(1);
    expect(r.droppedSettings).toBe(0);
  });
  it("throws on bad indices", () => {
    expect(() => removeCell(doc(), 9, 0)).toThrow(RangeError);
    expect(() => removeCell(doc(), 1, 1)).toThrow(RangeError);
  });
});
