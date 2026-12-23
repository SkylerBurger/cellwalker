import { describe, expect, it } from "vitest";
import {
  canLockBox,
  MIN_BOX_PX,
  draftRect,
  finalRect,
  polygonBackspaceAction,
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

describe("polygonBackspaceAction", () => {
  const base = {
    key: "Backspace",
    tool: "polygon" as const,
    hasPolygonDraft: true,
    dragging: false,
  };

  it("undoes a draft point with Backspace in the polygon tool", () => {
    expect(polygonBackspaceAction(base)).toBe("undo-point");
  });

  it("swallows Backspace without a draft or during a drag", () => {
    expect(polygonBackspaceAction({ ...base, hasPolygonDraft: false })).toBe(
      "swallow",
    );
    expect(polygonBackspaceAction({ ...base, dragging: true })).toBe("swallow");
  });

  it("leaves other keys and tools to the global shortcuts", () => {
    expect(polygonBackspaceAction({ ...base, key: "Delete" })).toBe("none");
    expect(polygonBackspaceAction({ ...base, tool: "select" })).toBe("none");
    expect(polygonBackspaceAction({ ...base, tool: "box" })).toBe("none");
  });
});

describe("canLockBox", () => {
  // At zoom 100, MIN_BOX_PX (6) is 0.06 view units.
  it("needs the minimum size in one direction", () => {
    expect(canLockBox([0.2, 0.2], [0.2, 0.2], 1, 100)).toBe(false);
    expect(canLockBox([0.2, 0.2], [0.25, 0.25], 1, 100)).toBe(false);
    expect(canLockBox([0.2, 0.2], [0.2, 0.5], 1, 100)).toBe(true);
    expect(canLockBox([0.2, 0.2], [0.5, 0.2], 1, 100)).toBe(true);
  });

  it("measures the box inside the view", () => {
    expect(canLockBox([-0.5, 0.2], [-0.1, 0.2], 1, 100)).toBe(false);
  });
});
