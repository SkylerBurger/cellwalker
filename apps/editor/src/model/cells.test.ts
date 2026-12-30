import { describe, expect, it } from "vitest";
import type { RectShape, Shape } from "@panelwalker/format";
import {
  addCell,
  duplicateCell,
  moveCell,
  removeCell,
  updateCellShape,
} from "./cells.js";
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
  it("puts the new cell last, after existing cells", () => {
    const withIds = deepFreeze(
      makeDoc(
        [narrow("a.png")],
        [
          view(
            ["a.png"],
            [rect(0, 0, 1, 1, { id: "x" }), rect(0, 0, 1, 1, { id: "y" })],
          ),
        ],
      ),
    );
    const ids = addCell(withIds, 0, newShape).walkthrough.views[0]!.cells.map(
      (c) => c.id,
    );
    expect(ids.slice(0, 2)).toEqual(["x", "y"]);
    expect(ids).toHaveLength(3);
    expect(ids[2]).not.toBe("x");
    expect(ids[2]).not.toBe("y");
  });
  it("throws on a bad view", () => {
    expect(() => addCell(doc(), 2, newShape)).toThrow(RangeError);
    expect(() => addCell(doc(), -1, newShape)).toThrow(RangeError);
    expect(() => addCell(doc(), 0.5, newShape)).toThrow(RangeError);
  });
});

describe("duplicateCell", () => {
  it("puts a copy with a new id right after the original", () => {
    const d = doc();
    const r = duplicateCell(d, 0, 0);
    const cells = r.walkthrough.views[0]!.cells;
    expect(cells).toHaveLength(3);
    expect(cells[0]).toBe(d.views[0]!.cells[0]);
    expect(cells[1]).toEqual({
      ...d.views[0]!.cells[0],
      id: expect.stringMatching(/^c-[0-9a-z]{8}$/) as string,
    });
    expect(cells[2]).toBe(d.views[0]!.cells[1]);
    expect(r.walkthrough.views[1]).toBe(d.views[1]);
    expect(r.removedCells).toBe(0);
    expectValid(r.walkthrough);
  });

  it("copies the last cell and replaces an existing id", () => {
    const d = deepFreeze(
      makeDoc(
        [narrow("a.png")],
        [view(["a.png"], [rect(0, 0, 1, 1, { id: "x" })])],
      ),
    );
    const cells = duplicateCell(d, 0, 0).walkthrough.views[0]!.cells;
    expect(cells).toHaveLength(2);
    expect(cells[0]!.id).toBe("x");
    expect(cells[1]!.id).not.toBe("x");
  });

  it("throws on a bad view or cell", () => {
    expect(() => duplicateCell(doc(), 2, 0)).toThrow(RangeError);
    expect(() => duplicateCell(doc(), 0, 2)).toThrow(RangeError);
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

describe("moveCell", () => {
  const four = () =>
    deepFreeze(
      makeDoc(
        [narrow("a.png"), narrow("b.png")],
        [
          view(
            ["a.png"],
            ["a", "b", "c", "d"].map((id) => rect(0, 0, 1, 1, { id })),
          ),
          view(["b.png"], [rect(0, 0, 1, 1, { id: "z" })]),
        ],
      ),
    );
  const ids = (d: ReturnType<typeof four>) =>
    d.views[0]!.cells.map((c) => c.id);

  it("moves a cell forward", () => {
    expect(ids(moveCell(four(), 0, 0, 2).walkthrough)).toEqual([
      "b",
      "c",
      "a",
      "d",
    ]);
  });
  it("moves a cell backward", () => {
    expect(ids(moveCell(four(), 0, 2, 0).walkthrough)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
  });
  it("moves to the first and last positions", () => {
    expect(ids(moveCell(four(), 0, 3, 0).walkthrough)).toEqual([
      "d",
      "a",
      "b",
      "c",
    ]);
    expect(ids(moveCell(four(), 0, 0, 3).walkthrough)).toEqual([
      "b",
      "c",
      "d",
      "a",
    ]);
  });
  it("swaps adjacent cells", () => {
    expect(ids(moveCell(four(), 0, 1, 2).walkthrough)).toEqual([
      "a",
      "c",
      "b",
      "d",
    ]);
    expect(ids(moveCell(four(), 0, 2, 1).walkthrough)).toEqual([
      "a",
      "c",
      "b",
      "d",
    ]);
  });
  it("keeps the moved cell object and other views", () => {
    const d = four();
    const r = moveCell(d, 0, 0, 2);
    expect(r.walkthrough.views[0]!.cells[2]).toBe(d.views[0]!.cells[0]);
    expect(r.walkthrough.views[0]!.cells[0]).toBe(d.views[0]!.cells[1]);
    expect(r.walkthrough.views[1]).toBe(d.views[1]);
    expect(r.removedCells).toBe(0);
    expect(r.droppedSettings).toBe(0);
    expectValid(r.walkthrough);
  });
  it("returns the same doc when from equals to", () => {
    const d = four();
    const r = moveCell(d, 0, 1, 1);
    expect(r.walkthrough).toBe(d);
    expect(r.removedCells).toBe(0);
    expect(r.droppedSettings).toBe(0);
  });
  it("throws on out-of-range or invalid indexes", () => {
    const d = four();
    expect(() => moveCell(d, 0, -1, 1)).toThrow(RangeError);
    expect(() => moveCell(d, 0, 4, 1)).toThrow(RangeError);
    expect(() => moveCell(d, 0, 1, -1)).toThrow(RangeError);
    expect(() => moveCell(d, 0, 1, 4)).toThrow(RangeError);
    expect(() => moveCell(d, 0, 0.5, 1)).toThrow(RangeError);
    expect(() => moveCell(d, 0, 1, 1.5)).toThrow(RangeError);
    expect(() => moveCell(d, 0, 4, 4)).toThrow(RangeError);
    expect(() => moveCell(d, 2, 0, 1)).toThrow(RangeError);
  });
});
