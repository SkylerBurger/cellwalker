import { pointInPolygon } from "@cellwalker/geometry";
import type { Point } from "@cellwalker/geometry";
import type { Step } from "./steps.js";

/**
 * Finds the cell a view-space point lands on.
 *
 * Returns the index in `steps` of the first step, in array (reading) order,
 * that belongs to the view at `viewIndex` (`PlaybackView.viewIndex`), is a
 * `"cell"` step and whose mask contains `point`; null on a miss. `"full"`
 * steps are whole-page overviews, not cells, so they never match.
 */
export function cellAt(
  steps: readonly Step[],
  viewIndex: number,
  point: Point,
): number | null {
  const [px, py] = point;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.kind !== "cell" || step.view.viewIndex !== viewIndex) continue;
    const { x, y, w, h } = step.bounds;
    if (px < x || px > x + w || py < y || py > y + h) continue;
    if (pointInPolygon(point, step.mask)) return i;
  }
  return null;
}
