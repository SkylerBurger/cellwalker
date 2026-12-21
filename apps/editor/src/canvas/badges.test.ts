import { describe, expect, it } from "vitest";
import { badgeAnchor } from "./badges.js";
import { shapeOutline } from "./outline.js";

const anchorOf = (shape: Parameters<typeof shapeOutline>[0], w = 2) => {
  const outline = shapeOutline(shape, w);
  if (!outline) throw new Error("no outline");
  return badgeAnchor(outline);
};

describe("badgeAnchor", () => {
  it("is a rect's top-left", () => {
    expect(anchorOf({ type: "rect", x: 0.2, y: 0.3, w: 0.4, h: 0.1 })).toEqual([
      0.2, 0.3,
    ]);
  });

  it("uses the normalised corner for a negative-size rect", () => {
    expect(
      anchorOf({ type: "rect", x: 0.75, y: 0.5, w: -0.5, h: -0.25 }),
    ).toEqual([0.25, 0.25]);
  });

  it("is the bounding box corner of a concave, slanted polygon", () => {
    // The min x and min y come from different points.
    expect(
      anchorOf({
        type: "polygon",
        points: [
          [0.5, 0.2],
          [0.9, 0.6],
          [0.5, 0.5],
          [0.1, 0.8],
        ],
      }),
    ).toEqual([0.1, 0.2]);
  });

  it("is the view's top-left for a full shape", () => {
    expect(anchorOf({ type: "full" }, 1.5)).toEqual([0, 0]);
  });
});
