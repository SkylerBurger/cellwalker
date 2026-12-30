# @panelwalker/geometry

Math shared by the editor and the player: shapes, view/spread coordinates, camera fitting, and polygon morphing.

## Units

Coordinates are in view space, as defined in [docs/walkthrough-format.md](../../docs/walkthrough-format.md) section 5.2: pages are scaled to height 1 and placed side by side, x runs right and y runs down, and the view width W is the sum of the scaled page widths. A camera's `zoom` is screen pixels per view unit, and padding is in screen pixels.

## Shapes

- `Point`: `readonly [number, number]`.
- `rectToPolygon(rect)`: the rect's four corners, clockwise on screen, starting top-left.
- `polygonBounds(points)`: axis-aligned bounding box of a point list.
- `shapeBounds(shape, viewWidth)`: bounding box of a format `Shape`. Rect and polygon bounds are computed and any stored bounds are ignored; `full` covers the whole view; unknown types use their stored bounds.
- `signedPolygonArea(points)`: shoelace area, positive for clockwise on screen (y down).
- `polygonArea(points)`: absolute area.
- `pointInPolygon(point, points)`: even-odd test. Boundary points are half-open: for an axis-aligned rect, left and top edges are in, right and bottom edges are out. Use your own tolerance if exact edge hits matter.
- `isSimplePolygon(points)`: the validity check from spec section 6.2. Geometry only provides the check; callers such as the player decide to skip invalid polygons.

## Views

- `layoutView(pageSizes, direction)`: places pages given in reading order. With `ltr` the first page is on the left; with `rtl` it is on the right. Returns `{ width, pages }`, where each page has `pageIndex`, `offsetX`, `scaledWidth`, `width`, `height`.
- `pageToView(layout, pageIndex, px, py)`: page pixel to view point. Does not clamp.
- `viewToPage(layout, x, y)`: view point to `{ pageIndex, px, py }`, or `null` if it is on no page. A point in the gutter belongs to the right-hand page, and the rightmost page is closed at W.

```ts
import { layoutView, viewToPage } from "@panelwalker/geometry";

// rtl spread of two 1200x1800 pages: each is 2/3 wide, W = 4/3.
// The first page in reading order sits on the right (offsetX 2/3).
const layout = layoutView(
  [
    { width: 1200, height: 1800 },
    { width: 1200, height: 1800 },
  ],
  "rtl",
);
viewToPage(layout, 0.7, 0.5); // { pageIndex: 0, px: ~60, py: 900 }
viewToPage(layout, 0.6, 0.5); // { pageIndex: 1, px: 1080, py: 900 }
```

## Camera

`fitBounds(bounds, viewport, padding = 0)` returns `{ center, zoom }`: the camera that centers a view-space box in the viewport with `padding` screen pixels on every side. A box with zero width or height is fitted on the other axis. It throws `RangeError` for non-finite input, a negative or empty (0 x 0) box, a non-positive viewport, or negative padding or padding that leaves no room.

```ts
import { fitBounds, shapeBounds } from "@panelwalker/geometry";

const shape = { type: "rect", x: 0.1, y: 0.2, w: 0.5, h: 0.3 } as const;
const camera = fitBounds(shapeBounds(shape, 0.667), { width: 800, height: 600 }, 24);
// camera.center is [0.35, 0.35]; camera.zoom is screen pixels per view unit
```

## Morphing

Turns one cell shape into another, even when they have different numbers of corners. Align once per transition, then interpolate on every frame:

```ts
import { alignPolygons, interpolate, rectToPolygon } from "@panelwalker/geometry";

const a = rectToPolygon({ x: 0.05, y: 0.05, w: 0.55, h: 0.25 });
const b = rectToPolygon({ x: 0.3, y: 0.4, w: 0.28, h: 0.52 });

const { from, to } = alignPolygons(a, b); // once per transition
const mask = interpolate(from, to, 0.5); // every frame, t from 0 to 1
```

- `alignPolygons(a, b)`: returns `{ from, to }`, two matched point lists of equal length that trace `a` and `b` exactly. `b` is reversed if it winds the other way. Redundant points (near-duplicates, or on a straight edge) are ignored, so only real corners count.
  - Same number of corners: corners are paired directly, using the rotation that moves them least, so a rect stays a rect all the way through.
  - Different numbers: the outlines are matched by arc length from the best start point, and every corner of both shapes is kept.
- `interpolate(from, to, t)`: blends two matched lists point by point. `t` is clamped to 0..1, so easing that overshoots stops at the target shape.
- `resamplePolygon(points, n)`: `n` points evenly spaced by arc length, starting at the first point. Even samples usually miss corners, so use `alignPolygons` for morphs.

All three throw `RangeError` on invalid input, such as fewer than 3 points. They take point lists, so convert other shapes first (for example with `rectToPolygon`).

Limits:

- With different corner counts, corners can look cut off partway through a morph. They are exact at both ends.
- Strongly concave shapes can briefly cross over themselves.
- Alignment time grows with the product of the two corner counts. It is well under a millisecond for typical panels, but can take longer than a frame when both shapes have 100 or more corners.

To see morphs in motion, run `pnpm --filter @panelwalker/viewer dev` and open <http://localhost:5174/morph-demo.html>. The page is for development only and is not part of the viewer build. The SVG filmstrips in `src/__snapshots__` show the same kind of morphs frame by frame.

`clamp(value, min, max)` limits a number to a range.
