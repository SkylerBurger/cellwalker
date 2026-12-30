import { pointInPolygon } from "@panelwalker/geometry";
import type { Point } from "@panelwalker/geometry";
import type { Step } from "./steps.js";

/**
 * Finds the cell a view-space point lands on.
 *
 * Returns the index in `steps` of the first step, in array (reading) order,
 * that belongs to the view at `viewIndex` (`PlaybackView.viewIndex`), is a
 * step made from a cell and whose mask contains `point`; null on a miss. That
 * includes a cell whose shape is `full` (a `"full"` step with a cell index). A
 * `"full"` step that no cell made, a whole-view overview, never matches.
 */
export function cellAt(
  steps: readonly Step[],
  viewIndex: number,
  point: Point,
): number | null {
  const [px, py] = point;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.cellIndex === null || step.view.viewIndex !== viewIndex) continue;
    const { x, y, w, h } = step.bounds;
    if (px < x || px > x + w || py < y || py > y + h) continue;
    if (pointInPolygon(point, step.mask)) return i;
  }
  return null;
}
