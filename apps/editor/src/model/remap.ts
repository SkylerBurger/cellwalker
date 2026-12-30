import type {
  Bounds,
  Cell,
  Page,
  ReadingDirection,
  Shape,
  ShowFullPage,
  View,
  Walkthrough,
} from "@panelwalker/format";
import {
  layoutView,
  shapeBounds,
  type ViewLayout,
} from "@panelwalker/geometry";

// Low-level cell remapping. A cell must stay on the same artwork when its
// pages move within a view, so every coordinate is translated by the change in
// its page's x offset (spec 5.2). Nothing here mutates its input.

/**
 * A box touching the gutter within this distance is not "crossing" it. Stored
 * coordinates are often rounded to 3 or 4 decimals, so a box that ends at the
 * gutter can overshoot it by that much; 0.002 view units is about 2 px on a
 * 1200 px tall page.
 */
export const GUTTER_EPSILON = 0.002;

// Spec defaults (docs/walkthrough-format.md, section 8). The player keeps its
// own copies private, so they are repeated here.
export const DEFAULT_BACKGROUND = "#000000";
export const DEFAULT_TRANSITION_MS = 400;
export const DEFAULT_SHOW_FULL_PAGE: ShowFullPage = "none";

/** A view's settings after the view, book and spec defaults are applied. */
export interface EffectiveSettings {
  background: string;
  transitionMs: number;
  showFullPage: ShowFullPage;
}

export function effectiveSettings(
  doc: Walkthrough,
  view: View,
): EffectiveSettings {
  const d = doc.defaults;
  return {
    background: view.background ?? d?.background ?? DEFAULT_BACKGROUND,
    transitionMs: view.transitionMs ?? d?.transitionMs ?? DEFAULT_TRANSITION_MS,
    showFullPage:
      view.showFullPage ?? d?.showFullPage ?? DEFAULT_SHOW_FULL_PAGE,
  };
}

const KNOWN_VIEW_FIELDS = new Set([
  "id",
  "pages",
  "cells",
  "background",
  "transitionMs",
  "showFullPage",
]);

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
  const fitsLeft = b.x + b.w <= gutter + GUTTER_EPSILON;
  const fitsRight = b.x >= gutter - GUTTER_EPSILON;
  // A tiny shape can satisfy both; its centre decides.
  if (fitsLeft && fitsRight) {
    return b.x + b.w / 2 < gutter ? leftIndex : 1 - leftIndex;
  }
  if (fitsLeft) return leftIndex;
  if (fitsRight) return 1 - leftIndex;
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
 * - A cell from another view with no own `background` or `transitionMs` gets
 *   its source view's effective value if that differs from the new view's.
 * - Settings that cannot be carried over (a differing `showFullPage` of a view
 *   with cells, custom fields the new view lacks) add the source view's index
 *   to `dropped`.
 * - In a two-page result, a page from a view without cells gets a `rect` cell
 *   over it if the other page has cells, so it is not skipped in playback.
 */
export function composeView(
  doc: Walkthrough,
  direction: ReadingDirection,
  slots: readonly Slot[],
  removed: Set<string>,
  dropped: Set<number>,
): View {
  const files = slots.map((s) => doc.views[s.view]!.pages[s.page]!);
  const target = layoutOfPages(doc, files, direction);
  const base = doc.views[slots[0]!.view]!;
  const merged = effectiveSettings(doc, base);
  const perSlot: Cell[][] = [];

  slots.forEach((slot, k) => {
    const cells: Cell[] = [];
    perSlot.push(cells);
    const source = doc.views[slot.view]!;
    const sourceLayout = layoutOfPages(doc, source.pages, direction);
    const placement = target.pages[k]!;
    const dx = placement.offsetX - sourceLayout.pages[slot.page]!.offsetX;

    const own = effectiveSettings(doc, source);
    const carry = (cell: Cell): Cell => {
      const extra: Record<string, unknown> = {};
      if (
        cell.background === undefined &&
        own.background !== merged.background
      ) {
        extra["background"] = own.background;
      }
      if (
        cell.transitionMs === undefined &&
        own.transitionMs !== merged.transitionMs
      ) {
        extra["transitionMs"] = own.transitionMs;
      }
      return Object.keys(extra).length > 0
        ? ({ ...cell, ...extra } as Cell)
        : cell;
    };

    if (source !== base && cannotCarry(source, own, base, merged)) {
      dropped.add(slot.view);
    }

    source.cells.forEach((cell, ci) => {
      const key = `${slot.view}:${ci}`;
      const type = cell.shape.type;
      if (type === "full") {
        // Split copies: only the one on the view's first page keeps the id.
        const copy: Record<string, unknown> = { ...cell };
        if (slot.page !== 0) delete copy["id"];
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
        cells.push(carry({ ...copy, shape } as Cell));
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
      cells.push(carry(withShape(cell, translateShape(cell.shape, dx))));
    });
  });

  // A page without cells would be skipped once its partner has cells.
  if (slots.length === 2 && perSlot.some((c) => c.length > 0)) {
    slots.forEach((slot, k) => {
      const source = doc.views[slot.view]!;
      if (source.cells.length > 0) return;
      const own = effectiveSettings(doc, source);
      const placement = target.pages[k]!;
      const cell: Record<string, unknown> = {
        shape: {
          type: "rect",
          x: placement.offsetX,
          y: 0,
          w: placement.scaledWidth,
          h: 1,
        },
      };
      if (own.background !== merged.background)
        cell["background"] = own.background;
      if (own.transitionMs !== merged.transitionMs) {
        cell["transitionMs"] = own.transitionMs;
      }
      perSlot[k]!.push(cell as unknown as Cell);
    });
  }

  const view: Record<string, unknown> = {
    ...base,
    pages: files,
    cells: perSlot.flat(),
  };
  if (slots[0]!.page !== 0) delete view["id"];
  return view as View;
}

/** Whether `source` has view-level settings that `merged` cannot take over. */
function cannotCarry(
  source: View,
  own: EffectiveSettings,
  base: View,
  merged: EffectiveSettings,
): boolean {
  if (source.cells.length > 0 && own.showFullPage !== merged.showFullPage) {
    return true;
  }
  const src = source as unknown as Record<string, unknown>;
  const dst = base as unknown as Record<string, unknown>;
  return Object.keys(src).some(
    (key) =>
      !KNOWN_VIEW_FIELDS.has(key) &&
      JSON.stringify(src[key]) !== JSON.stringify(dst[key]),
  );
}
