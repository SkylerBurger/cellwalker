import { describe, expect, it } from "vitest";
import { fitBounds, layoutView, shapeBounds } from "./index.js";

describe("fitBounds", () => {
  it("is width-limited for a wide box in a tall viewport", () => {
    const c = fitBounds(
      { x: 1, y: 2, w: 4, h: 1 },
      { width: 400, height: 1000 },
    );
    expect(c.zoom).toBeCloseTo(100);
    expect(c.center[0]).toBeCloseTo(3);
    expect(c.center[1]).toBeCloseTo(2.5);
  });

  it("is height-limited for a tall box in a wide viewport", () => {
    const c = fitBounds(
      { x: 0, y: 0, w: 1, h: 4 },
      { width: 1000, height: 400 },
    );
    expect(c.zoom).toBeCloseTo(100);
    expect(c.center[0]).toBeCloseTo(0.5);
    expect(c.center[1]).toBeCloseTo(2);
  });

  it("reduces zoom by padding on every side", () => {
    const box = { x: 0, y: 0, w: 2, h: 1 };
    const vp = { width: 400, height: 400 };
    expect(fitBounds(box, vp).zoom).toBeCloseTo(200);
    // aw = 300, ah = 300 -> min(150, 300)
    expect(fitBounds(box, vp, 50).zoom).toBeCloseTo(150);
  });

  it("fits the spec spread into a 1920x1080 viewport", () => {
    const layout = layoutView(
      [
        { width: 1200, height: 1800 },
        { width: 1200, height: 1800 },
      ],
      "rtl",
    );
    const bounds = shapeBounds({ type: "full" }, layout.width);
    const c = fitBounds(bounds, { width: 1920, height: 1080 });
    expect(c.zoom).toBeCloseTo(1080);
    expect(c.center[0]).toBeCloseTo(2 / 3);
    expect(c.center[1]).toBeCloseTo(0.5);
  });

  it("has equal terms when the aspect matches the viewport", () => {
    const c = fitBounds(
      { x: 0, y: 0, w: 4, h: 3 },
      { width: 800, height: 600 },
    );
    expect(c.zoom).toBeCloseTo(200);
  });

  it("uses only the height term for zero width", () => {
    const c = fitBounds({ x: 1, y: 1, w: 0, h: 2 }, { width: 10, height: 400 });
    expect(c.zoom).toBeCloseTo(200);
    expect(c.center).toEqual([1, 2]);
  });

  it("uses only the width term for zero height", () => {
    const c = fitBounds({ x: 1, y: 1, w: 2, h: 0 }, { width: 400, height: 10 });
    expect(c.zoom).toBeCloseTo(200);
    expect(c.center).toEqual([2, 1]);
  });

  describe("errors", () => {
    const vp = { width: 100, height: 100 };
    const box = { x: 0, y: 0, w: 1, h: 1 };
    it("rejects an empty box", () => {
      expect(() => fitBounds({ x: 0, y: 0, w: 0, h: 0 }, vp)).toThrow(
        RangeError,
      );
    });
    it("rejects negative sizes", () => {
      expect(() => fitBounds({ ...box, w: -1 }, vp)).toThrow(RangeError);
      expect(() => fitBounds({ ...box, h: -1 }, vp)).toThrow(RangeError);
    });
    it("rejects non-finite input", () => {
      expect(() => fitBounds({ ...box, x: NaN }, vp)).toThrow(RangeError);
      expect(() => fitBounds({ ...box, w: Infinity }, vp)).toThrow(RangeError);
      expect(() => fitBounds(box, { width: NaN, height: 100 })).toThrow(
        RangeError,
      );
      expect(() => fitBounds(box, vp, NaN)).toThrow(RangeError);
    });
    it("rejects non-positive viewports", () => {
      expect(() => fitBounds(box, { width: 0, height: 100 })).toThrow(
        RangeError,
      );
      expect(() => fitBounds(box, { width: 100, height: -5 })).toThrow(
        RangeError,
      );
    });
    it("rejects negative padding", () => {
      expect(() => fitBounds(box, vp, -1)).toThrow(RangeError);
    });
    it("rejects padding that eats the viewport", () => {
      expect(() => fitBounds(box, vp, 50)).toThrow(RangeError);
      expect(() => fitBounds(box, { width: 100, height: 300 }, 50)).toThrow(
        RangeError,
      );
    });
  });

  it("fits inside the padded area and touches it on one axis", () => {
    const boxes = [
      { x: 0, y: 0, w: 1.333, h: 1 },
      { x: 3, y: -2, w: 0.2, h: 5 },
      { x: -1, y: 4, w: 7, h: 0.3 },
      { x: 0, y: 0, w: 2, h: 2 },
    ];
    const viewports = [
      { width: 1920, height: 1080 },
      { width: 375, height: 812 },
      { width: 500, height: 500 },
    ];
    for (const b of boxes) {
      for (const vp of viewports) {
        for (const pad of [0, 10, 40]) {
          const { zoom } = fitBounds(b, vp, pad);
          const aw = vp.width - 2 * pad;
          const ah = vp.height - 2 * pad;
          const sw = b.w * zoom;
          const sh = b.h * zoom;
          expect(sw).toBeLessThanOrEqual(aw + 1e-6);
          expect(sh).toBeLessThanOrEqual(ah + 1e-6);
          expect(Math.max(aw - sw, ah - sh) >= -1e-6).toBe(true);
          expect(Math.min(Math.abs(aw - sw), Math.abs(ah - sh))).toBeLessThan(
            1e-6,
          );
        }
      }
    }
  });
});
