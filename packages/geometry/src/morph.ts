import type { Point } from "./shapes.js";

function assertFinitePoints(points: readonly Point[], name: string): void {
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError(`${name} requires finite coordinates`);
    }
  }
}

/**
 * Resample a closed polygon outline to `n` points evenly spaced by arc length.
 * The outline includes the closing edge from the last point back to the first.
 * Point `k` lies at distance `k * perimeter / n` along the outline, so point 0
 * is exactly `points[0]` and the input's winding direction is kept. Distances
 * are in the same units as the input coordinates. Consecutive duplicate points
 * (zero-length edges) are tolerated.
 *
 * Evenly spaced samples generally do not land on the polygon's corners.
 *
 * @throws RangeError if there are fewer than 3 points, any coordinate is not
 *   finite, the perimeter is zero, or `n` is not an integer >= 3.
 */
export function resamplePolygon(points: readonly Point[], n: number): Point[] {
  if (points.length < 3) {
    throw new RangeError("resamplePolygon requires at least 3 points");
  }
  if (!Number.isInteger(n) || n < 3) {
    throw new RangeError("resamplePolygon requires an integer n >= 3");
  }
  assertFinitePoints(points, "resamplePolygon");

  const m = points.length;
  // cum[i] is the distance along the outline to points[i]; cum[m] is the
  // perimeter (after the closing edge).
  const cum: number[] = [0];
  for (let i = 0; i < m; i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[(i + 1) % m]!;
    cum.push(cum[i]! + Math.hypot(bx - ax, by - ay));
  }
  const perimeter = cum[m]!;
  if (!Number.isFinite(perimeter) || perimeter <= 0) {
    throw new RangeError(
      "resamplePolygon requires a finite, non-zero perimeter",
    );
  }

  const result: Point[] = [[points[0]![0], points[0]![1]]];
  let edge = 0;
  for (let k = 1; k < n; k++) {
    const d = (k * perimeter) / n;
    // Never advance past the last edge, whatever rounding does.
    while (edge < m - 1 && cum[edge + 1]! < d) edge++;
    const [ax, ay] = points[edge]!;
    const [bx, by] = points[(edge + 1) % m]!;
    const len = cum[edge + 1]! - cum[edge]!;
    const f = len > 0 ? Math.min(Math.max((d - cum[edge]!) / len, 0), 1) : 0;
    result.push([ax + (bx - ax) * f, ay + (by - ay) * f]);
  }
  return result;
}

/**
 * Linearly blend two point lists, point by point: `from[i] + (to[i] - from[i]) * t`.
 * `t` is clamped to 0..1; at `t <= 0` and `t >= 1` the exact coordinates of
 * `from` and `to` are returned. The result is always a new array of new
 * points, and the inputs are never mutated.
 *
 * The lists must already be matched: point `i` of `from` is paired with point
 * `i` of `to`. Strongly concave shapes can briefly self-intersect mid-morph.
 *
 * @throws RangeError if the lists differ in length, have fewer than 3 points,
 *   or `t` is NaN.
 */
export function interpolate(
  from: readonly Point[],
  to: readonly Point[],
  t: number,
): Point[] {
  if (from.length !== to.length) {
    throw new RangeError("interpolate requires lists of equal length");
  }
  if (from.length < 3) {
    throw new RangeError("interpolate requires at least 3 points");
  }
  if (Number.isNaN(t)) {
    throw new RangeError("interpolate requires a non-NaN t");
  }
  const c = Math.min(Math.max(t, 0), 1);
  if (c === 0) return from.map(([x, y]): Point => [x, y]);
  if (c === 1) return to.map(([x, y]): Point => [x, y]);
  const out: Point[] = new Array<Point>(from.length);
  for (let i = 0; i < from.length; i++) {
    const [ax, ay] = from[i]!;
    const [bx, by] = to[i]!;
    out[i] = [ax + (bx - ax) * c, ay + (by - ay) * c];
  }
  return out;
}
