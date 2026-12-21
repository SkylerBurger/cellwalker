// Where a cell's number badge is anchored on its outline.

import type { Outline } from "./outline.js";

/**
 * The top-left corner of an outline's bounding box, in view units. Rects give
 * x,y directly; polygons take the smallest x and y of their points, parsed
 * from the already-validated `points` string, which keeps `Outline` as is.
 * The inset from this corner is applied in screen pixels when drawing.
 */
export function badgeAnchor(outline: Outline): [number, number] {
  if (outline.kind === "rect") return [outline.x, outline.y];
  let minX = Infinity;
  let minY = Infinity;
  for (const pair of outline.points.split(" ")) {
    const [x, y] = pair.split(",").map(Number) as [number, number];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  return [minX, minY];
}
