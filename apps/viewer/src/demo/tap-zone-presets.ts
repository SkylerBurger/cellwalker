// Tap-zone layouts the demo offers, and how to draw them. Pure: no DOM.
import type { ReadingDirection } from "@cellwalker/format";
import { DEFAULT_TAP_ZONES, type TapZone } from "@cellwalker/player";

export interface TapZonePreset {
  id: string;
  label: string;
  zones: readonly TapZone[];
}

/** Zones are matched in order, so an earlier zone wins where two overlap. */
export const TAP_ZONE_PRESETS: readonly TapZonePreset[] = [
  { id: "thirds", label: "Thirds (default)", zones: DEFAULT_TAP_ZONES },
  {
    id: "two-ls",
    label: "Two Ls",
    // Two L shapes around a small centre: previous on the top and left, next
    // on the bottom and right.
    zones: [
      { x: 0, y: 0, w: 0.3, h: 1, action: "previous" },
      { x: 0, y: 0, w: 0.7, h: 0.3, action: "previous" },
      { x: 0.7, y: 0, w: 0.3, h: 1, action: "next" },
      { x: 0.3, y: 0.7, w: 0.7, h: 0.3, action: "next" },
      { x: 0.3, y: 0.3, w: 0.4, h: 0.4, action: "menu" },
    ],
  },
  {
    id: "narrow-centre",
    label: "Narrow centre",
    zones: [
      { x: 0, y: 0, w: 0.4, h: 1, action: "previous" },
      { x: 0.4, y: 0, w: 0.2, h: 1, action: "menu" },
      { x: 0.6, y: 0, w: 0.4, h: 1, action: "next" },
    ],
  },
  {
    id: "top-bottom",
    label: "Top and bottom",
    zones: [
      { x: 0, y: 0, w: 1, h: 1 / 3, action: "previous" },
      { x: 0, y: 1 / 3, w: 1, h: 1 / 3, action: "menu" },
      { x: 0, y: 2 / 3, w: 1, h: 1 / 3, action: "next" },
    ],
  },
];

export const DEFAULT_PRESET_ID = "thirds";

/** The preset with this id, or the default one. */
export function findPreset(id: string): TapZonePreset {
  return (
    TAP_ZONE_PRESETS.find((preset) => preset.id === id) ?? TAP_ZONE_PRESETS[0]!
  );
}

/**
 * Where to draw the zones on screen. A right-to-left book mirrors the tap
 * point, so a left/right layout shows flipped; top/bottom layouts do not.
 */
export function zonesOnScreen(
  zones: readonly TapZone[],
  direction: ReadingDirection,
): TapZone[] {
  return zones.map((zone) =>
    direction === "rtl" ? { ...zone, x: 1 - zone.x - zone.w } : { ...zone },
  );
}
