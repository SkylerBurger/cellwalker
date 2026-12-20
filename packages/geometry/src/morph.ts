import { signedPolygonArea, type Point } from "./shapes.js";

function assertFinitePoints(points: readonly Point[], name: string): void {
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError(`${name} requires finite coordinates`);
    }
  }
}

/** Number of evenly spaced samples used to score a candidate alignment. */
const SCORE_SAMPLES = 64;
/** Normalized arc-length distance under which two vertices count as coincident. */
const MERGE_TOLERANCE = 1e-9;
/**
 * Relative tolerance for cleaning an outline: points closer than this, or off
 * a straight edge by less than this, times the larger side of the polygon's
 * bounding box, are redundant.
 */
const CLEAN_TOLERANCE = 1e-9;

/**
 * Cumulative distances along the closed outline: `cum[i]` is the distance to
 * `points[i]`, and `cum[points.length]` is the perimeter (after the closing
 * edge).
 */
function outlineLengths(points: readonly Point[]): number[] {
  const m = points.length;
  const cum: number[] = [0];
  for (let i = 0; i < m; i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[(i + 1) % m]!;
    cum.push(cum[i]! + Math.hypot(bx - ax, by - ay));
  }
  return cum;
}

/**
 * Write the outline point at distance `d` into `out[o]`, `out[o + 1]` and
 * return the edge it lies on. `edge` is a hint: callers walking the outline in
 * increasing `d` pass back the previous result so the search never restarts;
 * a hint past `d` falls back to edge 0.
 */
function sampleInto(
  points: readonly Point[],
  cum: readonly number[],
  d: number,
  edge: number,
  out: Float64Array,
  o: number,
): number {
  const m = points.length;
  if (cum[edge]! > d) edge = 0;
  // Never advance past the last edge, whatever rounding does.
  while (edge < m - 1 && cum[edge + 1]! < d) edge++;
  const [ax, ay] = points[edge]!;
  const [bx, by] = points[(edge + 1) % m]!;
  const len = cum[edge + 1]! - cum[edge]!;
  const f = len > 0 ? Math.min(Math.max((d - cum[edge]!) / len, 0), 1) : 0;
  out[o] = ax + (bx - ax) * f;
  out[o + 1] = ay + (by - ay) * f;
  return edge;
}

/**
 * Fill `out` with `count` points evenly spaced along the outline, the first at
 * distance `start` (0 <= start < perimeter), wrapping past the end.
 */
function sampleEvenly(
  points: readonly Point[],
  cum: readonly number[],
  count: number,
  start: number,
  out: Float64Array,
): void {
  const perimeter = cum[points.length]!;
  let edge = 0;
  for (let k = 0; k < count; k++) {
    let d = start + (k * perimeter) / count;
    if (d >= perimeter) d -= perimeter;
    edge = sampleInto(points, cum, d, edge, out, 2 * k);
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

  const cum = outlineLengths(points);
  const perimeter = cum[points.length]!;
  if (!Number.isFinite(perimeter) || perimeter <= 0) {
    throw new RangeError(
      "resamplePolygon requires a finite, non-zero perimeter",
    );
  }

  const samples = new Float64Array(2 * n);
  sampleEvenly(points, cum, n, 0, samples);
  const result: Point[] = [];
  for (let k = 0; k < n; k++)
    result.push([samples[2 * k]!, samples[2 * k + 1]!]);
  return result;
}

/**
 * Linearly blend two point lists, point by point: `from[i] + (to[i] - from[i]) * t`.
 * `t` is clamped to 0..1; at `t <= 0` and `t >= 1` the exact coordinates of
 * `from` and `to` are returned. The result is always a new array of new
 * points, and the inputs are never mutated.
 *
 * The lists must already be matched: point `i` of `from` is paired with point
 * `i` of `to`. Use `alignPolygons` to produce such lists from two outlines.
 * Strongly concave shapes can briefly self-intersect mid-morph.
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

/**
 * Whether `p` lies on the segment from `a` to `b` to within `tol`: its
 * perpendicular distance to the line is at most `tol` and its projection falls
 * between the two ends. A zero-length segment never contains anything.
 */
function liesBetween(p: Point, a: Point, b: Point, tol: number): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return false;
  const along = (p[0] - a[0]) * dx + (p[1] - a[1]) * dy;
  if (along < 0 || along > len2) return false;
  const across = (p[0] - a[0]) * dy - (p[1] - a[1]) * dx;
  return Math.abs(across) / Math.sqrt(len2) <= tol;
}

/**
 * Reduce an outline to its real corners: drop near-duplicate neighbours, then
 * points that lie on the straight line between their neighbours. Both use one
 * tolerance relative to the polygon's size, so position does not matter. Kept
 * points keep their exact coordinates.
 */
function cleanPolygon(points: readonly Point[], name: string): Point[] {
  if (points.length < 3) {
    throw new RangeError(`alignPolygons requires at least 3 points in ${name}`);
  }
  assertFinitePoints(points, "alignPolygons");

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const tol = CLEAN_TOLERANCE * Math.max(maxX - minX, maxY - minY);

  const near = (p: Point, q: Point): boolean =>
    Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;
  const deduped: Point[] = [];
  for (const [x, y] of points) {
    const last = deduped[deduped.length - 1];
    if (last && near(last, [x, y])) continue;
    deduped.push([x, y]);
  }
  while (
    deduped.length > 1 &&
    near(deduped[deduped.length - 1]!, deduped[0]!)
  ) {
    deduped.pop();
  }
  if (deduped.length < 3) {
    throw new RangeError(
      `alignPolygons requires at least 3 distinct points in ${name}`,
    );
  }

  // Drop one redundant point at a time, always judged against the neighbours
  // that are currently kept, until none is left (this handles runs and
  // wraparound, including a redundant points[0]).
  const kept = deduped.slice();
  for (let i = 0; i < kept.length && kept.length > 2;) {
    const prev = kept[(i + kept.length - 1) % kept.length]!;
    const next = kept[(i + 1) % kept.length]!;
    if (liesBetween(kept[i]!, prev, next, tol)) {
      kept.splice(i, 1);
      i = 0;
    } else {
      i++;
    }
  }
  // A zero-area outline has no real corners: keep it as given.
  return kept.length >= 3 ? kept : deduped;
}

/** Subtract the mean point from a flat x,y sample list, in place. */
function centre(samples: Float64Array): void {
  const count = samples.length / 2;
  let mx = 0;
  let my = 0;
  for (let k = 0; k < count; k++) {
    mx += samples[2 * k]!;
    my += samples[2 * k + 1]!;
  }
  mx /= count;
  my /= count;
  for (let k = 0; k < count; k++) {
    samples[2 * k] = samples[2 * k]! - mx;
    samples[2 * k + 1] = samples[2 * k + 1]! - my;
  }
}

function alignSameCount(
  a: Point[],
  b: Point[],
): { from: Point[]; to: Point[] } {
  const n = a.length;
  let bestRotation = 0;
  let bestScore = Infinity;
  for (let r = 0; r < n; r++) {
    let score = 0;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = a[i]!;
      const [bx, by] = b[(i + r) % n]!;
      score += (ax - bx) ** 2 + (ay - by) ** 2;
    }
    if (score < bestScore) {
      bestScore = score;
      bestRotation = r;
    }
  }
  return {
    from: a.map(([x, y]): Point => [x, y]),
    to: a.map((_, i): Point => {
      const [x, y] = b[(i + bestRotation) % n]!;
      return [x, y];
    }),
  };
}

/** A vertex of `a` and/or `b` at normalized position `s` along a's outline. */
interface AlignEvent {
  s: number;
  a: number;
  b: number;
}

function alignDifferentCount(
  a: Point[],
  b: Point[],
): { from: Point[]; to: Point[] } {
  const n = a.length;
  const m = b.length;
  const cumA = outlineLengths(a);
  const cumB = outlineLengths(b);
  const perimA = cumA[n]!;
  const perimB = cumB[m]!;
  if (
    !Number.isFinite(perimA) ||
    !Number.isFinite(perimB) ||
    perimA <= 0 ||
    perimB <= 0
  ) {
    throw new RangeError("alignPolygons requires finite, non-zero perimeters");
  }

  // Normalized arc-length position of each vertex.
  const sa = cumA.slice(0, n).map((d) => d / perimA);
  const sb = cumB.slice(0, m).map((d) => d / perimB);

  // Score every shift that lines a vertex of a up with a vertex of b. Shift
  // `h` maps b's position u to a's position u + h (mod 1).
  const aSamples = new Float64Array(2 * SCORE_SAMPLES);
  const bSamples = new Float64Array(2 * SCORE_SAMPLES);
  sampleEvenly(a, cumA, SCORE_SAMPLES, 0, aSamples);
  centre(aSamples);
  let bestShift = 0;
  let bestScore = Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      let shift = sa[i]! - sb[j]!;
      shift -= Math.floor(shift);
      if (shift >= 1) shift = 0;
      // a's sample at s = k / S pairs with b's at u = k / S - shift.
      const start = (shift === 0 ? 0 : 1 - shift) * perimB;
      sampleEvenly(b, cumB, SCORE_SAMPLES, Math.min(start, perimB), bSamples);
      centre(bSamples);
      let score = 0;
      for (let k = 0; k < bSamples.length; k++) {
        score += (aSamples[k]! - bSamples[k]!) ** 2;
      }
      if (score < bestScore) {
        bestScore = score;
        bestShift = shift;
      }
    }
  }

  // Union of a's vertices and b's shifted vertices, merging a coincident
  // a/b pair into one event but never two vertices of the same polygon.
  const events: AlignEvent[] = sa.map((s, i) => ({ s, a: i, b: -1 }));
  for (let j = 0; j < m; j++) {
    let s = sb[j]! + bestShift;
    s -= Math.floor(s);
    if (s >= 1) s = 0;
    let match: AlignEvent | undefined;
    let matchGap = MERGE_TOLERANCE;
    for (let i = 0; i < n; i++) {
      const diff = Math.abs(sa[i]! - s);
      const gap = Math.min(diff, 1 - diff);
      if (gap < matchGap && events[i]!.b === -1) {
        match = events[i];
        matchGap = gap;
      }
    }
    if (match) match.b = j;
    else events.push({ s, a: -1, b: j });
  }
  // Stable sort: a's own vertices were added first, so a[0] (s = 0) leads.
  events.sort((p, q) => p.s - q.s);

  const from: Point[] = [];
  const to: Point[] = [];
  const scratch = new Float64Array(2);
  for (const e of events) {
    if (e.a >= 0) {
      const [x, y] = a[e.a]!;
      from.push([x, y]);
    } else {
      sampleInto(a, cumA, e.s * perimA, 0, scratch, 0);
      from.push([scratch[0]!, scratch[1]!]);
    }
    if (e.b >= 0) {
      const [x, y] = b[e.b]!;
      to.push([x, y]);
    } else {
      let u = e.s - bestShift;
      u -= Math.floor(u);
      sampleInto(b, cumB, Math.min(u * perimB, perimB), 0, scratch, 0);
      to.push([scratch[0]!, scratch[1]!]);
    }
  }
  return { from, to };
}

/**
 * Prepare two polygon outlines for morphing: returns lists `from` and `to` of
 * equal length such that `interpolate(from, to, t)` blends one outline into the
 * other. Call it once per transition (it searches for the best alignment) and
 * reuse the result for every animation frame.
 *
 * `from` traces the outline of `a`, starting at its first real corner (`a[0]`
 * unless that point is redundant) and keeping its direction; `to` traces the
 * outline of `b`. Every real corner of either polygon is kept as an exact
 * vertex, so panels are never clipped mid-morph. Redundant points are dropped
 * first: near-duplicate neighbours (including a last point next to the first)
 * and points on a straight edge, both judged within 1e-9 of the polygon's
 * larger bounding-box side. "Corners" below means these real corners. An
 * outline with no area (all points collinear) keeps its de-duplicated points.
 * If the polygons wind in opposite directions, `b` is reversed so the two do
 * not turn inside out against each other.
 *
 * - Same number of corners: corners are paired directly, using the rotation of
 *   `b` that minimizes the sum of squared distances between pairs (the lowest
 *   rotation on ties). Matching by arc length instead would skew rectangles of
 *   different proportions into lopsided hexagons part-way through, because
 *   their corners sit at different fractions of the perimeter.
 * - Different numbers of corners: outlines are matched by normalized arc
 *   length. Each shift that lines up a vertex of `a` with a vertex of `b` is
 *   scored on 64 evenly spaced samples (compared relative to each sample set's
 *   own mean, so position on the page does not matter) and the best shift wins.
 *   The result contains the union of both polygons' vertices, with extra
 *   points inserted along the other outline; an `a` vertex and a `b` vertex
 *   that coincide are paired as one point. The length is between
 *   `max(n, m)` and `n + m`.
 *
 * Strongly concave shapes can briefly self-intersect mid-morph, since points
 * move in straight lines.
 *
 * @throws RangeError if either polygon has fewer than 3 points, any
 *   coordinate is not finite, or fewer than 3 distinct points remain after
 *   removing near-duplicate neighbours.
 */
export function alignPolygons(
  a: readonly Point[],
  b: readonly Point[],
): { from: Point[]; to: Point[] } {
  const cleanA = cleanPolygon(a, "a");
  let cleanB = cleanPolygon(b, "b");
  if (signedPolygonArea(cleanA) * signedPolygonArea(cleanB) < 0) {
    cleanB = cleanB.reverse();
  }
  return cleanA.length === cleanB.length
    ? alignSameCount(cleanA, cleanB)
    : alignDifferentCount(cleanA, cleanB);
}
