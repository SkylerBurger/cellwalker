import { describe, expect, it } from "vitest";
import { layoutView, pageToView, rectToPolygon, viewToPage } from "./index.js";
import type { PageSize } from "./index.js";

const A4: PageSize = { width: 1200, height: 1800 };
const spread: PageSize[] = [A4, A4];
const mixed: PageSize[] = [
  { width: 1000, height: 2000 },
  { width: 1500, height: 1500 },
];

describe("layoutView", () => {
  it("lays out the spec's rtl spread", () => {
    const l = layoutView(spread, "rtl");
    expect(l.width).toBeCloseTo(4 / 3);
    expect(l.pages[0]!.offsetX).toBeCloseTo(2 / 3);
    expect(l.pages[0]!.pageIndex).toBe(0);
    expect(l.pages[1]!.offsetX).toBeCloseTo(0);
    expect(l.pages[0]!.scaledWidth).toBeCloseTo(2 / 3);
  });

  it("lays out the same pages ltr", () => {
    const l = layoutView(spread, "ltr");
    expect(l.pages[0]!.offsetX).toBe(0);
    expect(l.pages[1]!.offsetX).toBeCloseTo(2 / 3);
  });

  it("handles a single page", () => {
    for (const dir of ["ltr", "rtl"] as const) {
      const l = layoutView([A4], dir);
      expect(l.width).toBeCloseTo(2 / 3);
      expect(l.pages).toHaveLength(1);
      expect(l.pages[0]!.offsetX).toBe(0);
    }
  });

  it("handles mixed sizes in both directions", () => {
    const ltr = layoutView(mixed, "ltr");
    expect(ltr.width).toBeCloseTo(1.5);
    expect(ltr.pages[0]!.offsetX).toBe(0);
    expect(ltr.pages[1]!.offsetX).toBeCloseTo(0.5);
    const rtl = layoutView(mixed, "rtl");
    expect(rtl.width).toBeCloseTo(1.5);
    expect(rtl.pages[0]!.offsetX).toBeCloseTo(1);
    expect(rtl.pages[1]!.offsetX).toBe(0);
  });

  it("rejects invalid input", () => {
    expect(() => layoutView([], "ltr")).toThrow(RangeError);
    expect(() => layoutView([{ width: 0, height: 10 }], "ltr")).toThrow(
      RangeError,
    );
    expect(() => layoutView([{ width: 10, height: -1 }], "ltr")).toThrow(
      RangeError,
    );
    expect(() => layoutView([{ width: NaN, height: 10 }], "rtl")).toThrow(
      RangeError,
    );
    expect(() => layoutView([{ width: 10, height: Infinity }], "rtl")).toThrow(
      RangeError,
    );
  });
});

describe("pageToView / viewToPage", () => {
  it("applies the spec formula", () => {
    const l = layoutView(spread, "rtl");
    const [x, y] = pageToView(l, 0, 600, 900);
    expect(x).toBeCloseTo(2 / 3 + 600 / 1800);
    expect(y).toBeCloseTo(0.5);
  });

  it("does not clamp pixels outside the image", () => {
    const l = layoutView([A4], "ltr");
    const [x, y] = pageToView(l, 0, -180, 3600);
    expect(x).toBeCloseTo(-0.1);
    expect(y).toBeCloseTo(2);
  });

  it("round-trips on each page in each direction", () => {
    for (const sizes of [spread, mixed]) {
      for (const dir of ["ltr", "rtl"] as const) {
        const l = layoutView(sizes, dir);
        for (const page of l.pages) {
          for (const [fx, fy] of [
            [0.1, 0.1],
            [0.5, 0.5],
            [0.9, 0.95],
          ] as const) {
            const px = fx * page.width;
            const py = fy * page.height;
            const [x, y] = pageToView(l, page.pageIndex, px, py);
            const back = viewToPage(l, x, y)!;
            expect(back.pageIndex).toBe(page.pageIndex);
            expect(back.px).toBeCloseTo(px);
            expect(back.py).toBeCloseTo(py);
          }
        }
      }
    }
  });

  it("gives gutter ownership to the right-hand page", () => {
    const l = layoutView(spread, "rtl");
    const gutter = 2 / 3;
    const g = viewToPage(l, gutter, 0.5)!;
    expect(g.pageIndex).toBe(0); // right page in rtl
    expect(g.px).toBeCloseTo(0);
    const end = viewToPage(l, l.width, 0.5)!;
    expect(end.pageIndex).toBe(0);
    expect(end.px).toBeCloseTo(1200);
    const start = viewToPage(l, 0, 0.5)!;
    expect(start.pageIndex).toBe(1);
    expect(start.px).toBe(0);

    const ltr = layoutView(spread, "ltr");
    expect(viewToPage(ltr, gutter, 0.5)!.pageIndex).toBe(1);
  });

  it("returns null off the pages", () => {
    const l = layoutView(spread, "rtl");
    expect(viewToPage(l, -0.001, 0.5)).toBeNull();
    expect(viewToPage(l, l.width + 0.001, 0.5)).toBeNull();
    expect(viewToPage(l, 0.5, -0.001)).toBeNull();
    expect(viewToPage(l, 0.5, 1.001)).toBeNull();
    expect(viewToPage(l, NaN, 0.5)).toBeNull();
    expect(viewToPage(l, 0.5, 0)).not.toBeNull();
    expect(viewToPage(l, 0.5, 1)).not.toBeNull();
  });

  it("maps a cell crossing the gutter onto both pages", () => {
    const l = layoutView(spread, "rtl");
    const corners = rectToPolygon({ x: 0.5, y: 0.4, w: 0.4, h: 0.2 });
    const mapped = corners.map(([x, y]) => viewToPage(l, x, y)!);
    // [TL, TR, BR, BL]: left corners on the left page (reading index 1).
    expect(mapped[0]!.pageIndex).toBe(1);
    expect(mapped[3]!.pageIndex).toBe(1);
    expect(mapped[1]!.pageIndex).toBe(0);
    expect(mapped[2]!.pageIndex).toBe(0);
    mapped.forEach((m, i) => {
      const [x, y] = pageToView(l, m.pageIndex, m.px, m.py);
      expect(x).toBeCloseTo(corners[i]![0]);
      expect(y).toBeCloseTo(corners[i]![1]);
    });
  });

  it("rejects a bad pageIndex", () => {
    const l = layoutView(spread, "ltr");
    expect(() => pageToView(l, 2, 0, 0)).toThrow(RangeError);
    expect(() => pageToView(l, -1, 0, 0)).toThrow(RangeError);
    expect(() => pageToView(l, 0.5, 0, 0)).toThrow(RangeError);
  });

  it.each(["ltr", "rtl"] as const)(
    "closes the rightmost page at exactly W with 3 pages (%s)",
    (direction) => {
      const l = layoutView(
        [
          { width: 1, height: 10 },
          { width: 2, height: 10 },
          { width: 3, height: 10 },
        ],
        direction,
      );
      const rightmost = l.pages.reduce((a, b) =>
        b.offsetX > a.offsetX ? b : a,
      );
      expect(rightmost.offsetX + rightmost.scaledWidth).toBe(l.width);
      const hit = viewToPage(l, l.width, 0.5);
      expect(hit).not.toBeNull();
      expect(hit!.pageIndex).toBe(rightmost.pageIndex);
      expect(hit!.px).toBeCloseTo(rightmost.width);
    },
  );
});
