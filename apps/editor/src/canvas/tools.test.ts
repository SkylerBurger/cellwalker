import { describe, expect, it } from "vitest";
import {
  MIN_BOX_PX,
  deleteKeyAction,
  draftRect,
  finalRect,
  toolForKey,
  viewUnits,
} from "./tools.js";

describe("toolForKey", () => {
  it("maps v, b and p in either case", () => {
    expect(toolForKey("v")).toBe("select");
    expect(toolForKey("B")).toBe("box");
    expect(toolForKey("p")).toBe("polygon");
    expect(toolForKey("P")).toBe("polygon");
  });

  it("ignores other keys", () => {
    expect(toolForKey("x")).toBeNull();
    expect(toolForKey("Escape")).toBeNull();
    expect(toolForKey("")).toBeNull();
  });
});

describe("viewUnits", () => {
  it("divides pixels by the zoom", () => {
    expect(viewUnits(6, 600)).toBeCloseTo(0.01);
    expect(viewUnits(10, 2)).toBe(5);
  });
});

describe("draftRect", () => {
  it("previews any size, in any direction, clamped to the view", () => {
    expect(draftRect([0.5, 0.5], [0.4, 0.3], 1)).toEqual({
      type: "rect",
      x: 0.4,
      y: 0.3,
      w: expect.closeTo(0.1),
      h: expect.closeTo(0.2),
    });
    expect(draftRect([0.5, 0.5], [3, -2], 1)).toEqual({
      type: "rect",
      x: 0.5,
      y: 0,
      w: 0.5,
      h: 0.5,
    });
  });

  it("is a zero-size rect for a click", () => {
    expect(draftRect([0.2, 0.2], [0.2, 0.2], 1)).toMatchObject({ w: 0, h: 0 });
  });
});

describe("finalRect", () => {
  it("rejects a side under the pixel threshold at the current zoom", () => {
    const zoom = 600;
    const tiny = (MIN_BOX_PX - 1) / zoom;
    expect(finalRect([0.1, 0.1], [0.1 + tiny, 0.5], 1, zoom)).toBeNull();
    expect(finalRect([0.1, 0.1], [0.5, 0.1 + tiny], 1, zoom)).toBeNull();
  });

  it("accepts a larger drag, clamped to the view", () => {
    expect(finalRect([0.5, 0.5], [2, 0.9], 1.5, 600)).toEqual({
      type: "rect",
      x: 0.5,
      y: 0.5,
      w: 1,
      h: expect.closeTo(0.4),
    });
  });

  it("uses a bigger view threshold when zoomed out", () => {
    expect(finalRect([0.1, 0.1], [0.12, 0.5], 1, 100)).toBeNull();
    expect(finalRect([0.1, 0.1], [0.12, 0.5], 1, 1000)).not.toBeNull();
  });
});

describe("deleteKeyAction", () => {
  const base = {
    key: "Delete",
    repeat: false,
    tool: "select" as const,
    hasPolygonDraft: false,
    dragging: false,
    selectedCell: 2 as number | null,
  };

  it("deletes the selected cell with Delete or Backspace", () => {
    expect(deleteKeyAction(base)).toBe("delete-cell");
    expect(deleteKeyAction({ ...base, key: "Backspace" })).toBe("delete-cell");
    expect(deleteKeyAction({ ...base, tool: "box" })).toBe("delete-cell");
  });

  it("does nothing without a selection or for other keys", () => {
    expect(deleteKeyAction({ ...base, selectedCell: null })).toBe("none");
    expect(deleteKeyAction({ ...base, key: "x" })).toBe("none");
  });

  it("never deletes on key repeat", () => {
    expect(deleteKeyAction({ ...base, repeat: true })).toBe("none");
  });

  it("does nothing during a drag", () => {
    expect(deleteKeyAction({ ...base, dragging: true })).toBe("none");
    expect(
      deleteKeyAction({
        ...base,
        key: "Backspace",
        tool: "polygon",
        hasPolygonDraft: true,
        dragging: true,
      }),
    ).toBe("none");
  });

  it("uses Backspace to undo polygon points, even on repeat", () => {
    const poly = { ...base, key: "Backspace", tool: "polygon" as const };
    expect(deleteKeyAction({ ...poly, hasPolygonDraft: true })).toBe(
      "undo-point",
    );
    expect(
      deleteKeyAction({ ...poly, hasPolygonDraft: true, repeat: true }),
    ).toBe("undo-point");
  });

  it("never deletes a cell with Backspace in the polygon tool", () => {
    const poly = { ...base, key: "Backspace", tool: "polygon" as const };
    expect(deleteKeyAction(poly)).toBe("none");
    expect(deleteKeyAction({ ...poly, repeat: true })).toBe("none");
  });

  it("still deletes with Delete in the polygon tool", () => {
    expect(deleteKeyAction({ ...base, tool: "polygon" })).toBe("delete-cell");
    expect(
      deleteKeyAction({ ...base, tool: "polygon", hasPolygonDraft: true }),
    ).toBe("delete-cell");
  });
});
