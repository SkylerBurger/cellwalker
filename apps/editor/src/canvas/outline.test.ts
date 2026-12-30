import { describe, expect, it } from "vitest";
import type { Shape } from "@panelwalker/format";
import { shapeOutline } from "./outline.js";

const shape = (s: unknown) => s as Shape;

describe("shapeOutline", () => {
  it("draws a rect", () => {
    expect(
      shapeOutline(shape({ type: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.4 }), 1),
    ).toEqual({
      kind: "rect",
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.4,
      dashed: false,
    });
  });

  it("normalises a negative rect", () => {
    expect(
      shapeOutline(shape({ type: "rect", x: 1, y: 1, w: -0.5, h: -0.25 }), 1),
    ).toMatchObject({ x: 0.5, y: 0.75, width: 0.5, height: 0.25 });
  });

  it("draws a polygon", () => {
    expect(
      shapeOutline(
        shape({
          type: "polygon",
          points: [
            [0, 0],
            [1, 0],
            [0.5, 1],
          ],
        }),
        1,
      ),
    ).toEqual({ kind: "polygon", points: "0,0 1,0 0.5,1", dashed: false });
  });

  it("skips degenerate polygons and non-finite numbers", () => {
    expect(
      shapeOutline(shape({ type: "polygon", points: [[0, 0]] }), 1),
    ).toBeNull();
    expect(
      shapeOutline(
        shape({
          type: "polygon",
          points: [
            [0, 0],
            [1, NaN],
            [1, 1],
          ],
        }),
        1,
      ),
    ).toBeNull();
    expect(
      shapeOutline(shape({ type: "rect", x: 0, y: 0, w: Infinity, h: 1 }), 1),
    ).toBeNull();
  });

  it("outlines the whole view for full", () => {
    expect(shapeOutline(shape({ type: "full" }), 1.5)).toMatchObject({
      kind: "rect",
      x: 0,
      y: 0,
      width: 1.5,
      height: 1,
      dashed: false,
    });
  });

  it("uses bounds, dashed, for unknown shapes", () => {
    expect(
      shapeOutline(
        shape({ type: "blob", bounds: { x: 0, y: 0, w: 0.5, h: 0.5 } }),
        1,
      ),
    ).toMatchObject({ kind: "rect", width: 0.5, dashed: true });
  });

  it("skips unknown shapes without bounds", () => {
    expect(shapeOutline(shape({ type: "blob" }), 1)).toBeNull();
  });
});
