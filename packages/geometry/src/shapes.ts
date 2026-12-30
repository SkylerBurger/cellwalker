import type {
  Bounds,
  PolygonShape,
  RectShape,
  Shape,
  UnknownShape,
} from "@panelwalker/format";

/** A 2D point as `[x, y]`. Compatible with the format's polygon point tuples. */
export type Point = readonly [number, number];

/**
 * The four corners of a rect, clockwise in screen space (y down), starting at
 * the top-left: top-left, top-right, bottom-right, bottom-left.
 */
export function rectToPolygon(rect: {
  x: number;
  y: number;
  w: number;
  h: number;
}): Point[] {
  const { x, y, w, h } = rect;
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

/** Axis-aligned bounding box of a set of points. Requires at least one point. */
export function polygonBounds(points: readonly Point[]): Bounds {
  if (points.length === 0) {
    throw new RangeError("polygonBounds requires at least one point");
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of points) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * AABB of a shape, per the format spec (section 6.4). Rect and polygon bounds
 * are computed from geometry; any stored `bounds` is ignored. A `full` shape
 * covers `{0, 0, viewWidth, 1}`. Unknown shapes use their stored `bounds`.
 */
export function shapeBounds(shape: Shape, viewWidth: number): Bounds {
  // `UnknownShape.type` is `string`, so literal checks do not narrow the
  // union; the casts are safe because unknown shapes never use these types.
  if (shape.type === "rect") {
    const { x, y, w, h } = shape as RectShape;
    return { x, y, w, h };
  }
  if (shape.type === "polygon") {
    return polygonBounds((shape as PolygonShape).points);
  }
  if (shape.type === "full") {
    return { x: 0, y: 0, w: viewWidth, h: 1 };
  }
  return (shape as UnknownShape).bounds;
}

/**
 * Signed polygon area (shoelace). In screen space (y down), a polygon that is
 * clockwise on screen (e.g. the output of `rectToPolygon`) has a POSITIVE
 * signed area; counter-clockwise has a negative one.
 */
export function signedPolygonArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[(i + 1) % points.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Absolute polygon area (shoelace). Meaningful for simple polygons. */
export function polygonArea(points: readonly Point[]): number {
  return Math.abs(signedPolygonArea(points));
}

/**
 * Even-odd (ray casting) point-in-polygon test.
 *
 * Boundary behavior is deterministic but only partly inclusive: each edge is
 * treated as half-open, so a point exactly on the boundary may be reported
 * either way. For an axis-aligned rectangle, points on the left and top
 * (minimum x / minimum y) edges and their shared corners count as inside,
 * while points on the right and bottom (maximum x / maximum y) edges count as
 * outside. Do not rely on exact boundary inclusion for general polygons.
 */
export function pointInPolygon(
  point: Point,
  points: readonly Point[],
): boolean {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Sign of the cross product (b - a) x (c - a): 1, -1 or 0 (collinear). */
function orient(a: Point, b: Point, c: Point): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Whether collinear point `c` lies within the bounding box of segment a-b. */
function onSegment(a: Point, b: Point, c: Point): boolean {
  return (
    Math.min(a[0], b[0]) <= c[0] &&
    c[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= c[1] &&
    c[1] <= Math.max(a[1], b[1])
  );
}

/** Closed segments a-b and c-d share at least one point (touching counts). */
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

/**
 * Whether the closed polygon is simple: at least 3 vertices, no duplicate
 * consecutive vertices, non-zero area, no two non-adjacent edges intersecting
 * or touching (including collinear overlap), and no adjacent edges folding
 * back over each other. O(n^2). Uses exact floating-point orientation tests
 * (no epsilon).
 */
export function isSimplePolygon(points: readonly Point[]): boolean {
  const n = points.length;
  if (n < 3) return false;

  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    if (a[0] === b[0] && a[1] === b[1]) return false;
  }

  if (signedPolygonArea(points) === 0) return false;

  // Adjacent edges (prev->cur, cur->next) must only meet at `cur`: reject a
  // collinear fold-back, where both edges extend to the same side of `cur`.
  for (let i = 0; i < n; i++) {
    const prev = points[(i + n - 1) % n]!;
    const cur = points[i]!;
    const next = points[(i + 1) % n]!;
    if (orient(prev, cur, next) === 0) {
      const dot =
        (prev[0] - cur[0]) * (next[0] - cur[0]) +
        (prev[1] - cur[1]) * (next[1] - cur[1]);
      if (dot > 0) return false;
    }
  }

  // Non-adjacent edges must not intersect or touch.
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent via wraparound
      if (
        segmentsIntersect(
          points[i]!,
          points[(i + 1) % n]!,
          points[j]!,
          points[(j + 1) % n]!,
        )
      ) {
        return false;
      }
    }
  }
  return true;
}
