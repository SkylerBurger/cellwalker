import type {
  Bounds,
  Cell,
  PolygonShape,
  ShowFullPage,
  View,
  Walkthrough,
} from "@panelwalker/format";
import {
  layoutView,
  rectToPolygon,
  shapeBounds,
  type Point,
  type ViewLayout,
} from "@panelwalker/geometry";

// Spec defaults (docs/walkthrough-format.md, section 8).
const DEFAULT_BACKGROUND = "#000000";
const DEFAULT_TRANSITION_MS = 400;
const DEFAULT_SHOW_FULL_PAGE: ShowFullPage = "none";

/**
 * A view that can be played: its pages are known and present. All steps of one
 * view share the same object, so a view change is detected by identity.
 */
export interface PlaybackView {
  /** Index in `walkthrough.views`. */
  viewIndex: number;
  view: View;
  /** Page files in reading order. */
  files: readonly string[];
  layout: ViewLayout;
}

/** One stop of the playback: what the camera fits and what the clip shows. */
export interface Step {
  kind: "full" | "cell";
  view: PlaybackView;
  /** Index in `view.cells`; null for a full-view step not made from a cell. */
  cellIndex: number | null;
  /** View-space box the camera fits. */
  bounds: Bounds;
  /** Clip polygon in view space. */
  mask: readonly Point[];
  /** Effective background color, `#RRGGBB`. */
  background: string;
  /** Effective duration of the transition into this step. */
  transitionMs: number;
}

export interface BuildStepsOptions {
  /** Page files absent from the archive; views using them are skipped. */
  missingFiles?: ReadonlySet<string>;
}

/** The view-level settings, resolved through view, defaults and spec default. */
interface ViewSettings {
  background: string;
  transitionMs: number;
  showFullPage: ShowFullPage;
}

function viewSettings(walkthrough: Walkthrough, view: View): ViewSettings {
  const defaults = walkthrough.defaults;
  return {
    background: view.background ?? defaults?.background ?? DEFAULT_BACKGROUND,
    transitionMs:
      view.transitionMs ?? defaults?.transitionMs ?? DEFAULT_TRANSITION_MS,
    showFullPage:
      view.showFullPage ?? defaults?.showFullPage ?? DEFAULT_SHOW_FULL_PAGE,
  };
}

/** A full-view step: fits the whole view and clips to a rectangle covering it. */
function fullStep(
  view: PlaybackView,
  cellIndex: number | null,
  background: string,
  transitionMs: number,
): Step {
  const bounds = { x: 0, y: 0, w: view.layout.width, h: 1 };
  return {
    kind: "full",
    view,
    cellIndex,
    bounds,
    mask: rectToPolygon(bounds),
    background,
    transitionMs,
  };
}

/**
 * The full-page step `step`, of a view of one page, with the page's size set to
 * `size`: for a step built before the size was known.
 */
export function resizePageStep(
  step: Step,
  size: { width: number; height: number },
): Step {
  const layout = layoutView([size], "ltr");
  const { cellIndex, background, transitionMs } = step;
  return fullStep(
    { ...step.view, layout },
    cellIndex,
    background,
    transitionMs,
  );
}

/**
 * `alignPolygons`' relative tolerance for points that count as one. It is
 * private there, so keep the two equal: `alignPolygons` throws on an outline
 * with fewer than 3 distinct points.
 */
const SAME_POINT_TOLERANCE = 1e-9;

/**
 * Whether an outline has at least 3 distinct points by the rule
 * `alignPolygons` uses: neighbours (and the last and first) closer than
 * `SAME_POINT_TOLERANCE` times the larger side of the box are one point.
 * Coordinates must be finite.
 */
function hasThreeDistinctPoints(points: readonly Point[]): boolean {
  if (points.length < 3) return false;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const tol = SAME_POINT_TOLERANCE * Math.max(maxX - minX, maxY - minY);
  const near = (p: Point, q: Point): boolean =>
    Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;
  const distinct: Point[] = [];
  for (const point of points) {
    const last = distinct[distinct.length - 1];
    if (!last || !near(last, point)) distinct.push(point);
  }
  while (
    distinct.length > 1 &&
    near(distinct[distinct.length - 1]!, distinct[0]!)
  ) {
    distinct.pop();
  }
  return distinct.length >= 3;
}

/**
 * The step for a cell, or null if the cell cannot be played (spec sections
 * 6.2 and 9.2): its box has no width and no height (or a negative or
 * non-finite size), or its clip outline has fewer than 3 distinct points.
 * Either would make the camera or the mask morph throw.
 */
function cellStep(
  view: PlaybackView,
  cellIndex: number,
  cell: Cell,
  settings: ViewSettings,
): Step | null {
  const background = cell.background ?? settings.background;
  const transitionMs = cell.transitionMs ?? settings.transitionMs;
  const { shape } = cell;
  if (shape.type === "full") {
    return fullStep(view, cellIndex, background, transitionMs);
  }
  const bounds = shapeBounds(shape, view.layout.width);
  const { x, y, w, h } = bounds;
  if (
    ![x, y, w, h].every(Number.isFinite) ||
    w < 0 ||
    h < 0 ||
    (w === 0 && h === 0)
  ) {
    return null;
  }
  // Rects and unknown shapes clip to their box (spec section 6.4); only
  // polygons use their own outline.
  const mask =
    shape.type === "polygon"
      ? (shape as PolygonShape).points
      : rectToPolygon(bounds);
  if (!hasThreeDistinctPoints(mask)) return null;
  return {
    kind: "cell",
    view,
    cellIndex,
    bounds,
    mask,
    background,
    transitionMs,
  };
}

/**
 * Turns a parsed walkthrough into the flat list of playback steps (spec
 * section 7). Views using a page that is in `missingFiles` or not listed in
 * `walkthrough.pages` are skipped. The input is not modified and is assumed to
 * come from `parseWalkthrough`, so it is not validated again.
 */
export function buildSteps(
  walkthrough: Walkthrough,
  options: BuildStepsOptions = {},
): Step[] {
  const { missingFiles } = options;
  const direction = walkthrough.readingDirection ?? "ltr";
  const sizes = new Map<string, { width: number; height: number }>();
  for (const { file, width, height } of walkthrough.pages) {
    if (!sizes.has(file)) sizes.set(file, { width, height });
  }

  const steps: Step[] = [];
  walkthrough.views.forEach((view, viewIndex) => {
    const pageSizes = [];
    for (const file of view.pages) {
      const size = sizes.get(file);
      if (!size || missingFiles?.has(file)) return;
      pageSizes.push(size);
    }

    const playback: PlaybackView = {
      viewIndex,
      view,
      files: view.pages,
      layout: layoutView(pageSizes, direction),
    };
    const settings = viewSettings(walkthrough, view);
    const { showFullPage } = settings;
    const addFull = () =>
      steps.push(
        fullStep(playback, null, settings.background, settings.transitionMs),
      );

    // Cells that cannot be played are skipped; the rest keep their index in
    // `view.cells`. `full` cells are always playable.
    const playable: Step[] = [];
    view.cells.forEach((cell, cellIndex) => {
      const step = cellStep(playback, cellIndex, cell, settings);
      if (step) playable.push(step);
    });

    if (playable.length === 0) {
      addFull();
      return;
    }
    const firstIsFull = playable[0]!.kind === "full";
    const lastIsFull = playable[playable.length - 1]!.kind === "full";

    if (
      (showFullPage === "before" || showFullPage === "both") &&
      !firstIsFull
    ) {
      addFull();
    }
    steps.push(...playable);
    if ((showFullPage === "after" || showFullPage === "both") && !lastIsFull) {
      addFull();
    }
  });
  return steps;
}
