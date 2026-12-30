// What the canvas draws for one view: page boxes and cell outlines.

import type { PageSize } from "@panelwalker/cbz";
import type { Walkthrough } from "@panelwalker/format";
import { layoutView } from "@panelwalker/geometry";
import { effectiveDirection } from "../model/remap.js";
import { shapeOutline, type Outline } from "./outline.js";

/** Aspect used for a page whose size is not known anywhere (2:3). */
export const FALLBACK_PAGE_SIZE: PageSize = { width: 2, height: 3 };

export interface ScenePage {
  file: string;
  /** Left edge in view units. */
  x: number;
  /** Width in view units (height is 1). */
  width: number;
  /** False if the archive has no such page. */
  exists: boolean;
}

/** An outline with the index of its cell in the view (shapes that cannot be drawn leave gaps). */
export type SceneOutline = Outline & { cell: number };

export interface Scene {
  viewIndex: number;
  /** Total view width W. */
  width: number;
  /** In reading order, as in the view. */
  pages: ScenePage[];
  outlines: SceneOutline[];
  /** Same for scenes whose pages, sizes and direction match. */
  layoutKey: string;
}

export interface SceneInput {
  walkthrough: Walkthrough;
  viewIndex: number;
  /** Paths of the archive's pages. */
  archivePaths: ReadonlySet<string>;
  /** Actual sizes, used only when the walkthrough does not list a page. */
  sizes: ReadonlyMap<string, PageSize>;
}

const validSize = (s: PageSize | undefined): s is PageSize =>
  s !== undefined &&
  Number.isFinite(s.width) &&
  Number.isFinite(s.height) &&
  s.width > 0 &&
  s.height > 0;

/**
 * The scene for a view, or null if there is no such view. Pages are laid out
 * with the sizes the walkthrough lists, since its cells were authored against
 * them (the player does the same, and draws a differing image into that box).
 * A page the walkthrough does not list uses its actual size, else 2:3.
 */
export function buildScene(input: SceneInput): Scene | null {
  const { walkthrough, viewIndex, archivePaths, sizes } = input;
  const view = walkthrough.views[viewIndex];
  if (!view) return null;

  const pageSizes = view.pages.map((file) => {
    const listed = walkthrough.pages.find((p) => p.file === file);
    if (validSize(listed))
      return { width: listed.width, height: listed.height };
    const actual = sizes.get(file);
    if (validSize(actual))
      return { width: actual.width, height: actual.height };
    return FALLBACK_PAGE_SIZE;
  });
  const direction = effectiveDirection(walkthrough);
  const layout =
    pageSizes.length > 0
      ? layoutView(pageSizes, direction)
      : {
          width: FALLBACK_PAGE_SIZE.width / FALLBACK_PAGE_SIZE.height,
          pages: [],
        };

  const outlines: SceneOutline[] = [];
  view.cells.forEach((cell, index) => {
    const outline = shapeOutline(cell.shape, layout.width);
    if (outline) outlines.push({ ...outline, cell: index });
  });

  return {
    viewIndex,
    width: layout.width,
    pages: layout.pages.map((p, i) => ({
      file: view.pages[i]!,
      x: p.offsetX,
      width: p.scaledWidth,
      exists: archivePaths.has(view.pages[i]!),
    })),
    outlines,
    layoutKey: `${direction}|${view.pages
      .map(
        (file, i) => `${file}:${pageSizes[i]!.width}x${pageSizes[i]!.height}`,
      )
      .join("|")}`,
  };
}

/**
 * The page files to keep loaded around a view: the view's own pages, then
 * those of the next and previous views, only those the archive has.
 */
export function imageWindow(
  walkthrough: Walkthrough,
  viewIndex: number,
  archivePaths: ReadonlySet<string>,
): { current: string[]; near: string[] } {
  const files = (index: number) =>
    (walkthrough.views[index]?.pages ?? []).filter((f) => archivePaths.has(f));
  return {
    current: files(viewIndex),
    near: [...files(viewIndex + 1), ...files(viewIndex - 1)],
  };
}
