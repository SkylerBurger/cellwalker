// The tap-zone layouts a reader can choose, and how to draw them. Pure: no DOM.
import type { ReadingDirection } from "@cellwalker/format";
import type { TapZone } from "@cellwalker/player";

/** Menu sizes on offer, in percent. The least is still easy to hit on a phone. */
export const MIN_MENU_SIZE = 15;
export const MAX_MENU_SIZE = 70;

export interface TapZonePreset {
  id: string;
  label: string;
  /** The menu zone's size (percent of the surface) unless resized. */
  size: number;
  /**
   * The zones around a menu running from `a` to `b` (fractions, centred).
   * Matched in order, so an earlier zone wins where two overlap.
   */
  shape: (a: number, b: number) => TapZone[];
}

const columns: TapZonePreset["shape"] = (a, b) => [
  { x: 0, y: 0, w: a, h: 1, action: "previous" },
  { x: a, y: 0, w: b - a, h: 1, action: "menu" },
  { x: b, y: 0, w: a, h: 1, action: "next" },
];

export const TAP_ZONE_PRESETS: readonly TapZonePreset[] = [
  { id: "thirds", label: "Thirds (default)", size: 33, shape: columns },
  {
    id: "two-ls",
    label: "Two Ls",
    size: 40,
    // Two L shapes around a small centre: previous on the top and left, next
    // on the bottom and right.
    shape: (a, b) => [
      { x: 0, y: 0, w: a, h: 1, action: "previous" },
      { x: 0, y: 0, w: b, h: a, action: "previous" },
      { x: b, y: 0, w: a, h: 1, action: "next" },
      { x: a, y: b, w: b, h: a, action: "next" },
      { x: a, y: a, w: b - a, h: b - a, action: "menu" },
    ],
  },
  { id: "narrow-centre", label: "Narrow centre", size: 20, shape: columns },
  {
    id: "top-bottom",
    label: "Top and bottom",
    size: 33,
    shape: (a, b) => [
      { x: 0, y: 0, w: 1, h: a, action: "previous" },
      { x: 0, y: a, w: 1, h: b - a, action: "menu" },
      { x: 0, y: b, w: 1, h: a, action: "next" },
    ],
  },
];

/** A preset and how big its menu zone is, in percent. Plain data, to save. */
export interface TapZoneLayout {
  preset: string;
  size: number;
}

export interface TapZoneSettings {
  ltr: TapZoneLayout;
  /** Null: right-to-left books use the `ltr` layout, mirrored. */
  rtl: TapZoneLayout | null;
}

/** The preset with this id, or the default one. */
export function findPreset(id: string): TapZonePreset {
  return (
    TAP_ZONE_PRESETS.find((preset) => preset.id === id) ?? TAP_ZONE_PRESETS[0]!
  );
}

/** The preset's layout at its own size; the default preset for an unknown id. */
export function presetLayout(id: string): TapZoneLayout {
  const preset = findPreset(id);
  return { preset: preset.id, size: preset.size };
}

export const DEFAULT_PRESET_ID = "thirds";

export const DEFAULT_SETTINGS: TapZoneSettings = {
  ltr: presetLayout(DEFAULT_PRESET_ID),
  rtl: null,
};

/** The zones of a layout, described for a left-to-right book. */
export function layoutZones({ preset, size }: TapZoneLayout): TapZone[] {
  const a = (100 - size) / 200;
  return findPreset(preset).shape(a, 1 - a);
}

/** The layout books in `direction` use. The player mirrors it for "rtl". */
export function layoutFor(
  settings: TapZoneSettings,
  direction: ReadingDirection,
): TapZoneLayout {
  return (direction === "rtl" && settings.rtl) || settings.ltr;
}

/** The settings with the layout for one direction changed. */
export function withLayout(
  settings: TapZoneSettings,
  direction: ReadingDirection,
  layout: TapZoneLayout,
): TapZoneSettings {
  return { ...settings, [direction]: layout };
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
