import type { Cell, Walkthrough } from "@cellwalker/format";
import { FORMAT_ID, FORMAT_VERSION } from "@cellwalker/format";

export interface GridPage {
  file: string;
  width: number;
  height: number;
}

export interface GridOptions {
  columns?: number;
  rows?: number;
  /** Gap between cells and to the page edge, as a share of the page height. */
  gutter?: number;
}

/** The cells of a `columns` x `rows` grid, in reading order, in view space. */
export function gridCells(
  page: GridPage,
  { columns = 2, rows = 3, gutter = 0.012 }: GridOptions = {},
): Cell[] {
  const width = page.width / page.height;
  const w = (width - gutter * (columns + 1)) / columns;
  const h = (1 - gutter * (rows + 1)) / rows;
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      cells.push({
        shape: {
          type: "rect",
          x: gutter + column * (w + gutter),
          y: gutter + row * (h + gutter),
          w,
          h,
        },
      });
    }
  }
  return cells;
}

/**
 * A walkthrough for a book that has none: one view per page, each with a grid
 * of cells, preceded by the whole page.
 */
export function gridWalkthrough(
  pages: readonly GridPage[],
  options: GridOptions = {},
): Walkthrough {
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    defaults: { showFullPage: "before" },
    pages: pages.map(({ file, width, height }) => ({ file, width, height })),
    views: pages.map((page) => ({
      pages: [page.file],
      cells: gridCells(page, options),
    })),
  };
}
