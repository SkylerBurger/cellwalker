# @cellwalker/geometry

Math shared by the editor and the player: shapes, view/spread coordinates, and camera fitting. Polygon morphing (mask resampling) is not here yet; it comes with the player (M2).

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
import { layoutView, viewToPage } from "@cellwalker/geometry";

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
import { fitBounds, shapeBounds } from "@cellwalker/geometry";

const shape = { type: "rect", x: 0.1, y: 0.2, w: 0.5, h: 0.3 } as const;
const camera = fitBounds(shapeBounds(shape, 0.667), { width: 800, height: 600 }, 24);
// camera.center is [0.35, 0.35]; camera.zoom is screen pixels per view unit
```

`clamp(value, min, max)` limits a number to a range.
