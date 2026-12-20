import { describe, expect, it } from "vitest";
import { isZoomed, visibleArea, type ViewportLike } from "./visible-area.js";

const rect = { left: 100, top: 50, width: 300, height: 600 };
const viewport = (props: Partial<ViewportLike>): ViewportLike => ({
  scale: 2,
  offsetLeft: 0,
  offsetTop: 0,
  width: 500,
  height: 500,
  ...props,
});

describe("isZoomed", () => {
  it("needs a scale above 1 by more than the tolerance", () => {
    expect(isZoomed(null)).toBe(false);
    expect(isZoomed({ scale: 1 })).toBe(false);
    expect(isZoomed({ scale: 1.005 })).toBe(false);
    expect(isZoomed({ scale: 1.5 })).toBe(true);
  });
});

describe("visibleArea", () => {
  it("is the whole rect without a viewport or when unzoomed", () => {
    expect(visibleArea(rect, null)).toEqual(rect);
    expect(
      visibleArea(rect, viewport({ scale: 1, width: 50, height: 50 })),
    ).toEqual(rect);
  });

  it("clips to the visual viewport when zoomed", () => {
    expect(
      visibleArea(
        rect,
        viewport({ offsetLeft: 250, offsetTop: 0, width: 400, height: 300 }),
      ),
    ).toEqual({ left: 250, top: 50, width: 150, height: 250 });
  });

  it("stays inside the rect when the viewport is larger", () => {
    expect(visibleArea(rect, viewport({ width: 2000, height: 2000 }))).toEqual(
      rect,
    );
  });

  it("is null when nothing is visible or the rect is empty", () => {
    expect(visibleArea(rect, viewport({ offsetLeft: 400 }))).toBeNull();
    expect(visibleArea({ ...rect, width: 0 }, null)).toBeNull();
  });
});
