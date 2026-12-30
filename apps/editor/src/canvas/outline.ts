// Turns cell shapes into read-only SVG outlines in view coordinates.

import type { Shape } from "@panelwalker/format";

export type Outline =
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      dashed: boolean;
    }
  | { kind: "polygon"; points: string; dashed: boolean };

const finite = (...values: unknown[]) =>
  values.every((v) => typeof v === "number" && Number.isFinite(v));

function rectOutline(
  x: number,
  y: number,
  w: number,
  h: number,
  dashed: boolean,
): Outline | null {
  if (!finite(x, y, w, h)) return null;
  // SVG rejects negative sizes; draw the same box.
  return {
    kind: "rect",
    x: Math.min(x, x + w),
    y: Math.min(y, y + h),
    width: Math.abs(w),
    height: Math.abs(h),
    dashed,
  };
}

/**
 * The outline for a cell's shape in a view `viewWidth` units wide, or null if
 * there is nothing sensible to draw. Rects and polygons are solid, `full` is
 * the whole view, unknown shapes are their `bounds`, dashed.
 */
export function shapeOutline(shape: Shape, viewWidth: number): Outline | null {
  const s = shape as Record<string, unknown>;
  switch (s["type"]) {
    case "rect":
      return rectOutline(
        s["x"] as number,
        s["y"] as number,
        s["w"] as number,
        s["h"] as number,
        false,
      );
    case "polygon": {
      const points = s["points"];
      if (!Array.isArray(points) || points.length < 3) return null;
      for (const p of points) {
        if (!Array.isArray(p) || !finite(p[0], p[1])) return null;
      }
      return {
        kind: "polygon",
        points: (points as [number, number][])
          .map(([x, y]) => `${x},${y}`)
          .join(" "),
        dashed: false,
      };
    }
    case "full":
      return rectOutline(0, 0, viewWidth, 1, false);
    default: {
      const b = s["bounds"] as
        { x: number; y: number; w: number; h: number } | undefined;
      return b && typeof b === "object"
        ? rectOutline(b.x, b.y, b.w, b.h, true)
        : null;
    }
  }
}
