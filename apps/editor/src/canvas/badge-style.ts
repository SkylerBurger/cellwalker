// How a cell's number badge is drawn under the user's preferences. All lengths
// are screen pixels.

import type { BadgePreferences, BadgeSize } from "../state/preferences.js";
import { BADGE_GAP_PX } from "./badges.js";

export interface BadgeStyle {
  radius: number;
  textSize: number;
  fill: string;
  textColor: string;
  /** The ring is stroked centred on `radius`. */
  ringColor: string;
  ringWidth: number;
  /** A line just outside the ring, or null for none. */
  edge: { color: string; width: number } | null;
}

const SIZES: Record<BadgeSize, { radius: number; textSize: number }> = {
  small: { radius: 9, textSize: 11 },
  medium: { radius: 12, textSize: 15 },
  large: { radius: 16, textSize: 20 },
};

const BLACK = "#000000";
const WHITE = "#ffffff";

/**
 * The default fills as `#rrggbb`, for color inputs, which take nothing else.
 * `selected` repeats `--accent` from index.css.
 */
export const DEFAULT_COLOR_SWATCHES = { normal: BLACK, selected: "#2563eb" };

/** WCAG relative luminance of a `#rrggbb` color. */
function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

/** Black or white, whichever reads better on `fill`; always at least 4.5:1. */
export function badgeTextColor(fill: string): string {
  return contrastRatio(fill, BLACK) >= contrastRatio(fill, WHITE)
    ? BLACK
    : WHITE;
}

export function badgeStyle(
  preferences: BadgePreferences,
  selected: boolean,
): BadgeStyle {
  const size = SIZES[preferences.size];
  if (preferences.highContrast) {
    // Selected is the inverse, so it does not rely on hue.
    const [fill, other] = selected ? [WHITE, BLACK] : [BLACK, WHITE];
    return {
      ...size,
      fill,
      textColor: other,
      ringColor: other,
      ringWidth: 3,
      edge: null,
    };
  }
  const custom = selected ? preferences.selectedColor : preferences.normalColor;
  const ring = { ringColor: "rgb(255 255 255 / 0.9)", ringWidth: 1.5 };
  if (custom !== null) {
    return {
      ...size,
      ...ring,
      fill: custom,
      textColor: badgeTextColor(custom),
      // Sets a pale badge off from pale art.
      edge: { color: "rgb(0 0 0 / 0.8)", width: 1 },
    };
  }
  return {
    ...size,
    ...ring,
    fill: selected ? "var(--accent)" : "rgb(0 0 0 / 0.8)",
    textColor: WHITE,
    edge: null,
  };
}

/** How far from its centre a badge paints. */
export function badgeOuterRadius(style: BadgeStyle): number {
  return style.radius + style.ringWidth / 2 + (style.edge?.width ?? 0);
}

/**
 * The square each badge is given in the layout. It is the same for selected
 * and other badges, so selecting a cell does not move any.
 */
export function badgeFootprint(preferences: BadgePreferences): number {
  const outer = Math.max(
    badgeOuterRadius(badgeStyle(preferences, false)),
    badgeOuterRadius(badgeStyle(preferences, true)),
  );
  return 2 * outer + BADGE_GAP_PX;
}
