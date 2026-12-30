import { FORMAT_ID, FORMAT_VERSION } from "@panelwalker/format/constants";
import type {
  Defaults,
  Page,
  ReadingDirection,
  Walkthrough,
} from "@panelwalker/format";

export interface PageWalkthroughOptions {
  readingDirection?: ReadingDirection;
  background?: Defaults["background"];
  transitionMs?: Defaults["transitionMs"];
}

/**
 * Builds an in-memory walkthrough that plays each page whole, so page mode
 * runs through the same `Player` as guided mode: a view without cells becomes
 * one full-page step. Pages keep the given order; a right-to-left book changes
 * the spread layout, not the order. Options left out stay out of the result so
 * the spec defaults apply.
 */
export function buildPageWalkthrough(
  pages: readonly Pick<Page, "file" | "width" | "height">[],
  options: PageWalkthroughOptions = {},
): Walkthrough {
  const { readingDirection, background, transitionMs } = options;
  const defaults: Defaults = {};
  if (background !== undefined) defaults.background = background;
  if (transitionMs !== undefined) defaults.transitionMs = transitionMs;

  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    ...(readingDirection !== undefined && { readingDirection }),
    ...(Object.keys(defaults).length > 0 && { defaults }),
    pages: pages.map(({ file, width, height }) => ({ file, width, height })),
    views: pages.map(({ file }) => ({ pages: [file], cells: [] })),
  };
}
