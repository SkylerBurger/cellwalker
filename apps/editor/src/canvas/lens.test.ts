import { describe, expect, it } from "vitest";
import type { Point } from "@cellwalker/geometry";
import { zoomLimits } from "./camera.js";
import { LENS_GAP_PX, LENS_PX, lensAt, type LensInput } from "./lens.js";

const viewport = { width: 800, height: 600 };
const input: LensInput = {
  pointer: [400, 300],
  landing: [0.7, 0.4],
  viewport,
  zoom: 500,
  fitZoom: 500,
  zoomRatio: 8,
};
const maxZoom = zoomLimits(500).max;

/** The lens's center for a pointer, or a failure if there is no lens. */
function centerAt(pointer: Point, size = viewport): Point {
  const lens = lensAt({ ...input, pointer, viewport: size });
  if (!lens) throw new Error("no lens");
  return [lens.left + LENS_PX / 2, lens.top + LENS_PX / 2];
}

describe("what the lens shows", () => {
  it("shows the landing point, magnified", () => {
    expect(lensAt(input)?.camera).toEqual({
      center: [0.7, 0.4],
      zoom: 4000,
    });
  });

  it("magnifies what the canvas shows at any zoom", () => {
    for (const zoom of [125, 500, 1200]) {
      expect(lensAt({ ...input, zoom })?.camera.zoom).toBe(zoom * 8);
    }
  });

  it("does not go past the canvas's maximum zoom", () => {
    const zoom = maxZoom / 4;
    expect(lensAt({ ...input, zoom })?.camera.zoom).toBe(maxZoom);
  });
});

describe("where the lens sits", () => {
  it("is up and to the right of the pointer", () => {
    const [x, y] = centerAt([400, 300]);
    expect(x).toBeGreaterThan(400);
    expect(y).toBeLessThan(300);
  });

  it("leaves the gap between the pointer and its edge", () => {
    const [x, y] = centerAt([400, 300]);
    const distance = Math.hypot(x - 400, y - 300);
    expect(distance - LENS_PX / 2).toBeCloseTo(LENS_GAP_PX, 9);
  });

  it("moves to the left near the right edge", () => {
    const [x, y] = centerAt([790, 300]);
    expect(x).toBeLessThan(790);
    expect(y).toBeLessThan(300);
  });

  it("moves below near the top edge", () => {
    const [x, y] = centerAt([400, 10]);
    expect(x).toBeGreaterThan(400);
    expect(y).toBeGreaterThan(10);
  });

  it("is never cut off, and never closer than the gap with room beside it", () => {
    for (let x = 0; x <= viewport.width; x += 10) {
      for (let y = 0; y <= viewport.height; y += 10) {
        const [cx, cy] = centerAt([x, y]);
        const r = LENS_PX / 2;
        expect(cx - r).toBeGreaterThanOrEqual(0);
        expect(cy - r).toBeGreaterThanOrEqual(0);
        expect(cx + r).toBeLessThanOrEqual(viewport.width);
        expect(cy + r).toBeLessThanOrEqual(viewport.height);
        // Right at an edge it is moved in a little, away from the pointer.
        const gap = Math.hypot(cx - x, cy - y) - r;
        expect(gap).toBeGreaterThanOrEqual(LENS_GAP_PX - 1e-9);
      }
    }
  });

  it("stays whole on a canvas with room on neither side", () => {
    const small = { width: 200, height: 200 };
    const [x, y] = centerAt([100, 100], small);
    expect([x, y]).toEqual([200 - LENS_PX / 2, LENS_PX / 2]);
  });
});

describe("when there is no lens", () => {
  it.each([[[-1, 300]], [[801, 300]], [[400, -1]], [[400, 601]]] as [Point][])(
    "hides for a pointer off the canvas at %j",
    (pointer) => {
      expect(lensAt({ ...input, pointer })).toBeNull();
    },
  );

  it("hides at the maximum zoom, or a rounding error short of it", () => {
    expect(lensAt({ ...input, zoom: maxZoom })).toBeNull();
    expect(lensAt({ ...input, zoom: maxZoom - 1e-9 })).toBeNull();
    expect(lensAt({ ...input, zoom: maxZoom * 0.99 })).not.toBeNull();
  });

  it("hides on a canvas smaller than the lens", () => {
    const viewport = { width: LENS_PX - 1, height: 600 };
    expect(lensAt({ ...input, pointer: [50, 50], viewport })).toBeNull();
  });
});
