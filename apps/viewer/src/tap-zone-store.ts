import {
  DEFAULT_SETTINGS,
  MAX_MENU_SIZE,
  MIN_MENU_SIZE,
  findPreset,
  type TapZoneLayout,
  type TapZoneSettings,
} from "./tap-zone-layouts.js";

export const TAP_ZONES_KEY = "panelwalker-viewer:tap-zones";

/** Only what a reader could have chosen, so there is always a menu zone. */
function isLayout(value: unknown): value is TapZoneLayout {
  const { preset, size } = (value ?? {}) as Partial<TapZoneLayout>;
  return (
    typeof preset === "string" &&
    findPreset(preset).id === preset &&
    typeof size === "number" &&
    size >= MIN_MENU_SIZE &&
    size <= MAX_MENU_SIZE
  );
}

/** The saved tap zones, or the default if there are none or they are damaged. */
export function loadTapZones(storage: Storage | null): TapZoneSettings {
  try {
    const saved = JSON.parse(
      storage?.getItem(TAP_ZONES_KEY) ?? "null",
    ) as Partial<TapZoneSettings> | null;
    const rtl = saved?.rtl ?? null;
    if (isLayout(saved?.ltr) && (rtl === null || isLayout(rtl))) {
      return { ltr: saved.ltr, rtl };
    }
  } catch {
    // Storage is blocked, or this is not JSON.
  }
  return DEFAULT_SETTINGS;
}

export function saveTapZones(
  storage: Storage | null,
  settings: TapZoneSettings,
): void {
  try {
    storage?.setItem(TAP_ZONES_KEY, JSON.stringify(settings));
  } catch {
    // Quota exceeded or storage disabled: the choice lasts until reload.
  }
}
