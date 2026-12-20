import type {
  Bounds,
  Cell,
  Page,
  ReadingDirection,
  Shape,
  View,
  Walkthrough,
} from "@cellwalker/format";
import { layoutView, shapeBounds, type ViewLayout } from "@cellwalker/geometry";

// Low-level cell remapping. A cell must stay on the same artwork when its
// pages move within a view, so every coordinate is translated by the change in
// its page's x offset (spec 5.2). Nothing here mutates its input.

/** A box touching the gutter within this distance is not "crossing" it. */
export const GUTTER_EPSILON = 1e-6;

export function effectiveDirection(doc: Walkthrough): ReadingDirection {
  return doc.readingDirection ?? "ltr";
}

export function pageOf(doc: Walkthrough, file: string): Page {
  const page = doc.pages.find((p) => p.file === file);
  if (!page) throw new RangeError(`page "${file}" is not listed in pages`);
  return page;
}

export function layoutOfPages(
  doc: Walkthrough,
  files: readonly string[],
  direction: ReadingDirection,
): ViewLayout {
  return layoutView(
    files.map((f) => pageOf(doc, f)),
    direction,
  );
}

export function isKnownShapeType(type: string): boolean {
  return type === "rect" || type === "polygon" || type === "full";
}

function translateBounds(bounds: Bounds, dx: number): Bounds {
  return { ...bounds, x: bounds.x + dx };
}

/** Moves every coordinate of a rect/polygon shape (and its `bounds`) by dx. */
export function translateShape(shape: Shape, dx: number): Shape {
  if (dx === 0) return shape;
  const out: Record<string, unknown> = { ...shape };
  if (shape.type === "rect") {
    out["x"] = (shape as { x: number }).x + dx;
  } else if (shape.type === "polygon") {
    out["points"] = (shape as { points: [number, number][] }).points.map(
      (p) => [p[0] + dx, p[1]] as [number, number],
    );
  }
  const bounds = (shape as { bounds?: Bounds }).bounds;
  if (bounds) out["bounds"] = translateBounds(bounds, dx);
  return out as Shape;
}

/**
 * Which page of a spread a rect/polygon shape sits on, as an index into the
 * view's `pages` (reading order), or -1 if it crosses the gutter. Only the
 * gutter matters: overshooting the outer edges is fine.
 */
export function pageIndexOfShape(
  shape: Shape,
  layout: ViewLayout,
  direction: ReadingDirection,
): number {
  const leftIndex = direction === "ltr" ? 0 : 1;
  const gutter = layout.pages[leftIndex]!.scaledWidth;
  const b = shapeBounds(shape, layout.width);
  if (b.x + b.w <= gutter + GUTTER_EPSILON) return leftIndex;
  if (b.x >= gutter - GUTTER_EPSILON) return 1 - leftIndex;
  return -1;
}

function withShape(cell: Cell, shape: Shape): Cell {
  return shape === cell.shape ? cell : { ...cell, shape };
}

/** One page of an existing view: `page` indexes that view's `pages`. */
export interface Slot {
  view: number;
  page: number;
}

/**
 * Builds one new view out of 1 or 2 pages taken from existing views (the
 * building block of pairing, splitting and auto-pairing). Cells follow their
 * page to its new offset; each original cell that cannot be kept is added to
 * `removed` (keyed by source view and cell index, so it is counted once).
 *
 * - `full` cells become a `rect` over their page in a two-page result and
 *   stay `full` in a one-page result.
 * - Gutter-crossing cells of a spread and unknown shape types are removed.
 * - The new view takes its fields from the first slot's view; its `id` only
 *   if that slot is that view's first page.
 */
export function composeView(
  doc: Walkthrough,
  direction: ReadingDirection,
  slots: readonly Slot[],
  removed: Set<string>,
): View {
  const files = slots.map((s) => doc.views[s.view]!.pages[s.page]!);
  const target = layoutOfPages(doc, files, direction);
  const cells: Cell[] = [];

  slots.forEach((slot, k) => {
    const source = doc.views[slot.view]!;
    const sourceLayout = layoutOfPages(doc, source.pages, direction);
    const placement = target.pages[k]!;
    const dx = placement.offsetX - sourceLayout.pages[slot.page]!.offsetX;

    source.cells.forEach((cell, ci) => {
      const key = `${slot.view}:${ci}`;
      const type = cell.shape.type;
      if (type === "full") {
        // Split copies: only the one on the view's first page keeps the id.
        const base: Record<string, unknown> = { ...cell };
        if (slot.page !== 0) delete base["id"];
        const shape: Record<string, unknown> = { ...cell.shape };
        const oldBounds = (cell.shape as { bounds?: Bounds }).bounds;
        const box: Bounds = {
          x: placement.offsetX,
          y: 0,
          w: placement.scaledWidth,
          h: 1,
        };
        if (slots.length === 1) {
          if (oldBounds) shape["bounds"] = { ...oldBounds, ...box };
        } else {
          shape["type"] = "rect";
          Object.assign(shape, box);
          if (oldBounds) shape["bounds"] = { ...oldBounds, ...box };
        }
        cells.push({ ...base, shape } as Cell);
        return;
      }
      if (!isKnownShapeType(type)) {
        removed.add(key);
        return;
      }
      if (source.pages.length === 2) {
        const owner = pageIndexOfShape(cell.shape, sourceLayout, direction);
        if (owner === -1) {
          removed.add(key);
          return;
        }
        if (owner !== slot.page) return;
      }
      cells.push(withShape(cell, translateShape(cell.shape, dx)));
    });
  });

  const base = doc.views[slots[0]!.view]!;
  const view: Record<string, unknown> = { ...base, pages: files, cells };
  if (slots[0]!.page !== 0) delete view["id"];
  return view as View;
}
