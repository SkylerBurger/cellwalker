import type { PolygonShape, RectShape, Shape } from "@panelwalker/format";
import { pointInPolygon, polygonBounds } from "@panelwalker/geometry";
import type { Point } from "@panelwalker/geometry";

/**
 * Indices of the cells whose interior contains `point`, topmost first
 * (CW-43). Paint order is cell order, so the topmost cell is the highest
 * index; the selection-on-top display rule is deliberately ignored.
 *
 * `shapes` is a view's cell shapes and `point` is in view space, the same
 * space as the pointer's `viewPoint`. Only rect and polygon cells count:
 * `full` and unknown shapes are clickable on their stroke only, so they never
 * block the cells under them. Rect edges are inclusive.
 */
export function cellsAt(shapes: readonly Shape[], point: Point): number[] {
  const [px, py] = point;
  const hits: number[] = [];
  for (let i = shapes.length - 1; i >= 0; i--) {
    // Unknown shapes make `type` a string, so literals do not narrow.
    const shape = shapes[i]!;
    if (shape.type === "rect") {
      const { x, y, w, h } = shape as RectShape;
      if (px >= x && px <= x + w && py >= y && py <= y + h) hits.push(i);
    } else if (shape.type === "polygon") {
      const { points } = shape as PolygonShape;
      if (points.length < 3) continue;
      const { x, y, w, h } = polygonBounds(points);
      if (px < x || px > x + w || py < y || py > y + h) continue;
      if (pointInPolygon(point, points)) hits.push(i);
    }
  }
  return hits;
}

/**
 * The cell after `current` in a `cellsAt` stack, wrapping from the last back
 * to the first (CW-43). Null when `current` is not in the stack or the stack
 * has fewer than two cells, meaning there is nothing to cycle to.
 */
export function nextCellDown(
  stack: readonly number[],
  current: number,
): number | null {
  const at = stack.indexOf(current);
  if (at === -1 || stack.length < 2) return null;
  return stack[(at + 1) % stack.length]!;
}
