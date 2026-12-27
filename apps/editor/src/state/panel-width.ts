// How wide the panels beside the canvas can be. No DOM, so it can be tested
// without a browser. Widths are in rem, so they follow the user's text size.

import type { PanelPreferences } from "./preferences.js";

type PanelName = keyof PanelPreferences;

export interface WidthLimits {
  min: number;
  max: number;
}

export const PANEL_WIDTH_LIMITS: Record<PanelName, WidthLimits> = {
  pages: { min: 11, max: 28 },
  side: { min: 14, max: 28 },
};

/** The most of the window one panel can take. The CSS caps must match. */
export const MAX_WINDOW_SHARE = 0.3;

/** How far one arrow key press moves a panel's edge. */
export const WIDTH_KEY_STEP = 1;

/** The limits in a window this wide: a small one lowers the maximum. */
export function widthLimits(
  panel: PanelName,
  windowWidth: number,
): WidthLimits {
  const { min, max } = PANEL_WIDTH_LIMITS[panel];
  return {
    min,
    max: Math.max(min, Math.min(max, windowWidth * MAX_WINDOW_SHARE)),
  };
}

export function clampWidth(width: number, { min, max }: WidthLimits): number {
  return Math.max(min, Math.min(width, max));
}

/** Whether two widths look the same: less than a pixel apart. */
export function sameWidth(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.05;
}

/**
 * The width after the panel's inner edge moves right by `distance` (left if
 * negative). The panels are on opposite sides, so the same move widens one and
 * narrows the other.
 */
export function movedWidth(
  panel: PanelName,
  width: number,
  distance: number,
  limits: WidthLimits,
): number {
  const change = panel === "pages" ? distance : -distance;
  return clampWidth(width + change, limits);
}

/** The width after a key press on the panel's edge, or null for other keys. */
export function widthAfterKey(
  panel: PanelName,
  key: string,
  width: number,
  limits: WidthLimits,
): number | null {
  switch (key) {
    case "ArrowLeft":
      return movedWidth(panel, width, -WIDTH_KEY_STEP, limits);
    case "ArrowRight":
      return movedWidth(panel, width, WIDTH_KEY_STEP, limits);
    case "Home":
      return limits.min;
    case "End":
      return limits.max;
    default:
      return null;
  }
}
