import { describe, expect, it } from "vitest";
import { paintOrder } from "./paint-order.js";

const outlines = [{ cell: 0 }, { cell: 1 }, { cell: 2 }];
const cells = (list: { cell: number }[]) => list.map((o) => o.cell);

describe("paintOrder", () => {
  it("keeps the order with no selection", () => {
    expect(cells(paintOrder(outlines, null))).toEqual([0, 1, 2]);
  });

  it("moves a selected first outline last", () => {
    expect(cells(paintOrder(outlines, 0))).toEqual([1, 2, 0]);
  });

  it("moves a selected middle outline last", () => {
    expect(cells(paintOrder(outlines, 1))).toEqual([0, 2, 1]);
  });

  it("keeps a selected last outline last", () => {
    expect(cells(paintOrder(outlines, 2))).toEqual([0, 1, 2]);
  });

  it("keeps the order when the selected cell has no outline", () => {
    expect(cells(paintOrder(outlines, 7))).toEqual([0, 1, 2]);
  });

  it("does not mutate the input", () => {
    const input = [{ cell: 0 }, { cell: 1 }];
    const copy = [...input];
    const result = paintOrder(input, 0);
    expect(input).toEqual(copy);
    expect(result).not.toBe(input);
  });
});
