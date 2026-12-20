import type {
  Bounds,
  Cell,
  PolygonShape,
  ShowFullPage,
  View,
  Walkthrough,
} from "@cellwalker/format";
import {
  layoutView,
  rectToPolygon,
  shapeBounds,
  type Point,
  type ViewLayout,
} from "@cellwalker/geometry";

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

function cellStep(
  view: PlaybackView,
  cellIndex: number,
  cell: Cell,
  settings: ViewSettings,
): Step {
  const background = cell.background ?? settings.background;
  const transitionMs = cell.transitionMs ?? settings.transitionMs;
  const { shape } = cell;
  if (shape.type === "full") {
    return fullStep(view, cellIndex, background, transitionMs);
  }
  const bounds = shapeBounds(shape, view.layout.width);
  // Rects and unknown shapes clip to their box (spec section 6.4); only
  // polygons use their own outline.
  const mask =
    shape.type === "polygon"
      ? (shape as PolygonShape).points
      : rectToPolygon(bounds);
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
    const { cells } = view;
    const { showFullPage } = settings;
    const addFull = () =>
      steps.push(
        fullStep(playback, null, settings.background, settings.transitionMs),
      );

    if (cells.length === 0) {
      addFull();
      return;
    }
    const firstIsFull = cells[0]!.shape.type === "full";
    const lastIsFull = cells[cells.length - 1]!.shape.type === "full";

    if (
      (showFullPage === "before" || showFullPage === "both") &&
      !firstIsFull
    ) {
      addFull();
    }
    cells.forEach((cell, cellIndex) => {
      steps.push(cellStep(playback, cellIndex, cell, settings));
    });
    if ((showFullPage === "after" || showFullPage === "both") && !lastIsFull) {
      addFull();
    }
  });
  return steps;
}
