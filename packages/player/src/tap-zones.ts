import type { ReadingDirection } from "@panelwalker/format";

/** What a tap in a zone does. */
export type TapAction = "next" | "previous" | "menu";

/**
 * A rectangle of the reading surface and what tapping it does. Plain data, so
 * a settings page can store, edit and restore a layout as JSON.
 *
 * `x`, `y`, `w` and `h` are fractions (0..1) of the element, described for a
 * left-to-right book. A right-to-left book mirrors the tap point, not the
 * zones, so left/right layouts flip and top/bottom layouts do not.
 */
export interface TapZone {
  x: number;
  y: number;
  w: number;
  h: number;
  action: TapAction;
}

/** Three full-height vertical thirds: previous, menu, next. */
export const DEFAULT_TAP_ZONES: readonly TapZone[] = [
  { x: 0, y: 0, w: 1 / 3, h: 1, action: "previous" },
  { x: 1 / 3, y: 0, w: 1 / 3, h: 1, action: "menu" },
  { x: 2 / 3, y: 0, w: 1 / 3, h: 1, action: "next" },
];

/** Slack for zones whose far edge should reach 1 but sums to just under it. */
const EDGE_EPSILON = 1e-9;

/** Zones are half-open, so a shared border belongs to the later zone. */
function spans(start: number, size: number, point: number): boolean {
  const end = start + size;
  if (point < start) return false;
  if (point < end) return true;
  // A zone reaching the far edge also owns the edge itself.
  return point === 1 && end >= 1 - EDGE_EPSILON;
}

/**
 * The action of the first zone containing the point, or null if none does.
 * `x` and `y` are fractions of the element, measured on screen.
 */
export function tapActionAt(
  zones: readonly TapZone[],
  x: number,
  y: number,
  direction: ReadingDirection,
): TapAction | null {
  const px = direction === "rtl" ? 1 - x : x;
  for (const zone of zones) {
    if (spans(zone.x, zone.w, px) && spans(zone.y, zone.h, y)) {
      return zone.action;
    }
  }
  return null;
}
