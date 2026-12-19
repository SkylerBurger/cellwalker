import { describe, expect, test } from "vitest";
import {
  alignPolygons,
  interpolate,
  polygonArea,
  polygonBounds,
  rectToPolygon,
  type Point,
} from "./index.js";

const TS = [0, 0.25, 0.5, 0.75, 1] as const;
const PANEL_W = 220;
const PANEL_H = 300;
const PAD = 20;
const LABEL_H = 28;

/** Fixed 3-decimal rounding that never prints "-0". */
function num(v: number): string {
  const s = v.toFixed(3);
  return s === "-0.000" ? "0.000" : s;
}

/** Render a five-panel filmstrip of the morph from `a` to `b` as SVG text. */
function renderFilmstrip(a: readonly Point[], b: readonly Point[]): string {
  const { from, to } = alignPolygons(a, b);
  const ba = polygonBounds(a);
  const bb = polygonBounds(b);
  const minX = Math.min(ba.x, bb.x);
  const minY = Math.min(ba.y, bb.y);
  const maxX = Math.max(ba.x + ba.w, bb.x + bb.w);
  const maxY = Math.max(ba.y + ba.h, bb.y + bb.h);
  const scale = Math.min(
    (PANEL_W - 2 * PAD) / (maxX - minX),
    (PANEL_H - 2 * PAD) / (maxY - minY),
  );
  // Center the shared bounds in each panel's drawing area.
  const offX = (PANEL_W - scale * (maxX - minX)) / 2 - scale * minX;
  const offY = (PANEL_H - scale * (maxY - minY)) / 2 - scale * minY;

  const path = (pts: readonly Point[], ox: number): string =>
    pts
      .map(([x, y]) => `${num(ox + offX + x * scale)},${num(offY + y * scale)}`)
      .join(" ");

  const width = PANEL_W * TS.length;
  const height = PANEL_H + LABEL_H;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="sans-serif">`,
    `  <rect width="${width}" height="${height}" fill="#ffffff"/>`,
  ];
  TS.forEach((t, i) => {
    const ox = i * PANEL_W;
    const frame = interpolate(from, to, t);
    lines.push(
      `  <g id="t-${num(t)}">`,
      `    <rect x="${ox}" y="0" width="${PANEL_W}" height="${PANEL_H}" fill="#f4f4f4" stroke="#cccccc"/>`,
      `    <polygon points="${path(a, ox)}" fill="none" stroke="#2a7fff" stroke-opacity="0.45" stroke-dasharray="4 3"/>`,
      `    <polygon points="${path(b, ox)}" fill="none" stroke="#e8590c" stroke-opacity="0.45" stroke-dasharray="4 3"/>`,
      `    <polygon points="${path(frame, ox)}" fill="#ffd8a8" fill-opacity="0.8" stroke="#212529" stroke-width="2" stroke-linejoin="round"/>`,
    );
    frame.forEach(([x, y], k) => {
      const cx = num(ox + offX + x * scale);
      const cy = num(offY + y * scale);
      if (k === 0) {
        lines.push(
          `    <circle cx="${cx}" cy="${cy}" r="6" fill="#d6336c" stroke="#ffffff" stroke-width="1.5"/>`,
        );
      } else {
        lines.push(
          `    <circle cx="${cx}" cy="${cy}" r="2.5" fill="#212529"/>`,
        );
      }
    });
    lines.push(
      `    <text x="${ox + PANEL_W / 2}" y="${PANEL_H + 19}" text-anchor="middle" font-size="14" fill="#212529">t = ${t}</text>`,
      `  </g>`,
    );
  });
  lines.push("</svg>", "");
  return lines.join("\n");
}

const cases: Record<string, { a: Point[]; b: Point[] }> = {
  "rect-to-rect": {
    a: rectToPolygon({ x: 0.04, y: 0.05, w: 0.5, h: 0.28 }),
    b: rectToPolygon({ x: 0.3, y: 0.4, w: 0.28, h: 0.52 }),
  },
  "rect-to-polygon": {
    a: rectToPolygon({ x: 0.05, y: 0.05, w: 0.55, h: 0.4 }),
    b: [
      [0.08, 0.5],
      [0.4, 0.46],
      [0.6, 0.58],
      [0.56, 0.9],
      [0.28, 0.95],
      [0.06, 0.8],
    ],
  },
  "polygon-to-polygon": {
    // Clockwise in screen space (y down).
    a: [
      [0.06, 0.08],
      [0.36, 0.04],
      [0.58, 0.2],
      [0.5, 0.42],
      [0.12, 0.38],
    ],
    // Opposite winding, six corners.
    b: [
      [0.1, 0.55],
      [0.08, 0.82],
      [0.3, 0.96],
      [0.56, 0.88],
      [0.6, 0.64],
      [0.36, 0.5],
    ],
  },
  concave: {
    // L-shaped panel.
    a: [
      [0.05, 0.05],
      [0.35, 0.05],
      [0.35, 0.35],
      [0.6, 0.35],
      [0.6, 0.6],
      [0.05, 0.6],
    ],
    b: rectToPolygon({ x: 0.1, y: 0.65, w: 0.5, h: 0.3 }),
  },
};

describe("morph filmstrips", () => {
  for (const [name, { a, b }] of Object.entries(cases)) {
    test(name, async () => {
      const { from, to } = alignPolygons(a, b);
      expect(polygonArea(interpolate(from, to, 0))).toBeCloseTo(
        polygonArea(a),
        9,
      );
      expect(polygonArea(interpolate(from, to, 1))).toBeCloseTo(
        polygonArea(b),
        9,
      );
      await expect(renderFilmstrip(a, b)).toMatchFileSnapshot(
        `__snapshots__/morph-${name}.svg`,
      );
    });
  }
});
