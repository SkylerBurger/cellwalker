import type { ReadingDirection } from "@cellwalker/format";
import type { Point } from "./shapes.js";

/** Pixel size of a page image. */
export interface PageSize {
  width: number;
  height: number;
}

/** Placement of one page within a view. */
export interface PageLayout {
  /** Index into the reading-order input list. */
  pageIndex: number;
  /** View x of the page's left edge. */
  offsetX: number;
  /** Page width in view units (pixel width / pixel height). */
  scaledWidth: number;
  /** Pixel width of the page image. */
  width: number;
  /** Pixel height of the page image. */
  height: number;
}

export interface ViewLayout {
  /** Total view width W (sum of scaled page widths). */
  width: number;
  /** Pages in reading order, same order as the input. */
  pages: PageLayout[];
}

function assertPositiveFinite(value: number, what: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${what} must be a positive finite number`);
  }
}

/**
 * Lays out a view's pages (given in reading order) side by side, each scaled
 * to height 1. `ltr` puts the first page on the left; `rtl` puts it on the
 * right.
 */
export function layoutView(
  pageSizes: readonly PageSize[],
  direction: ReadingDirection,
): ViewLayout {
  if (pageSizes.length === 0) {
    throw new RangeError("a view needs at least one page");
  }
  pageSizes.forEach((size, i) => {
    assertPositiveFinite(size.width, `page ${i} width`);
    assertPositiveFinite(size.height, `page ${i} height`);
  });

  const scaled = pageSizes.map((s) => s.width / s.height);
  const total = scaled.reduce((a, b) => a + b, 0);

  // Walk pages in on-screen order (left to right) accumulating offsets.
  const screenOrder = pageSizes.map((_, i) => i);
  if (direction === "rtl") screenOrder.reverse();
  const offsets: number[] = [];
  let acc = 0;
  for (const i of screenOrder) {
    offsets[i] = acc;
    acc += scaled[i]!;
  }

  return {
    width: total,
    pages: pageSizes.map((s, i) => ({
      pageIndex: i,
      offsetX: offsets[i]!,
      scaledWidth: scaled[i]!,
      width: s.width,
      height: s.height,
    })),
  };
}

/** Maps a pixel on a page to view coordinates. Does not clamp. */
export function pageToView(
  layout: ViewLayout,
  pageIndex: number,
  px: number,
  py: number,
): Point {
  const page = layout.pages[pageIndex];
  if (!Number.isInteger(pageIndex) || !page) {
    throw new RangeError(`pageIndex ${pageIndex} is out of range`);
  }
  return [page.offsetX + px / page.height, py / page.height];
}

/**
 * Maps a view point to the page under it, or null if on no page. Page ranges
 * are half-open `[offsetX, offsetX + scaledWidth)` except the rightmost page
 * on screen, which is closed at W; so a gutter point belongs to the right page.
 * y must be within [0, 1].
 */
export function viewToPage(
  layout: ViewLayout,
  x: number,
  y: number,
): { pageIndex: number; px: number; py: number } | null {
  if (!(y >= 0 && y <= 1)) return null;
  const rightmost = layout.pages.reduce((a, b) =>
    b.offsetX > a.offsetX ? b : a,
  );
  for (const page of layout.pages) {
    const end = page.offsetX + page.scaledWidth;
    const inside =
      x >= page.offsetX && (page === rightmost ? x <= end : x < end);
    if (inside) {
      return {
        pageIndex: page.pageIndex,
        px: (x - page.offsetX) * page.height,
        py: y * page.height,
      };
    }
  }
  return null;
}
