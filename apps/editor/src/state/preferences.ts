import { createStore, type StoreApi } from "zustand/vanilla";
import { LENS_ZOOM_RATIO } from "../canvas/lens.js";
import { clampWidth, PANEL_WIDTH_LIMITS } from "./panel-width.js";

// Choices that belong to the user, not the book, so they stay out of the
// walkthrough, the editor store, undo history and autosave.

/** "system" follows the device's light or dark setting. */
export type Theme = "system" | "light" | "sepia" | "dark";

export type BadgeSize = "small" | "medium" | "large";

export interface BadgePreferences {
  visible: boolean;
  size: BadgeSize;
  highContrast: boolean;
  /** `#rrggbb` in lowercase, or null for the default color. */
  normalColor: string | null;
  /** As `normalColor`, for the selected cell's badge. */
  selectedColor: string | null;
}

/** The magnifier shown while a polygon vertex or a box is placed or changed. */
export interface MagnifierPreferences {
  visible: boolean;
  /** How much it magnifies what the canvas shows. */
  zoom: number;
}

/** Whether each panel beside the canvas is open. */
export interface PanelPreferences {
  pages: boolean;
  side: boolean;
}

/** Each panel's width in rem, or null if the user never resized it. */
export type PanelWidths = Record<keyof PanelPreferences, number | null>;

export interface Preferences {
  theme: Theme;
  badges: BadgePreferences;
  panels: PanelPreferences;
  panelWidths: PanelWidths;
  /**
   * Opacity of the mask around the cell while editing a shape in Preview, from
   * 0 (see-through) to 1 (solid).
   */
  previewMaskOpacity: number;
  magnifier: MagnifierPreferences;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  badges: {
    visible: true,
    size: "small",
    highContrast: false,
    normalColor: null,
    selectedColor: null,
  },
  panels: { pages: true, side: true },
  panelWidths: { pages: null, side: null },
  previewMaskOpacity: 1,
  magnifier: { visible: true, zoom: LENS_ZOOM_RATIO.default },
};

export const PREFERENCES_KEY = "panelwalker-editor:preferences";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asTheme(value: unknown): Theme {
  return value === "light" || value === "sepia" || value === "dark"
    ? value
    : "system";
}

function asSize(value: unknown, fallback: BadgeSize): BadgeSize {
  return value === "small" || value === "medium" || value === "large"
    ? value
    : fallback;
}

function asColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

function asWidth(value: unknown, panel: keyof PanelWidths): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? clampWidth(value, PANEL_WIDTH_LIMITS[panel])
    : null;
}

function asOpacity(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

function asLensZoom(value: unknown): number {
  const { min, max, default: fallback } = LENS_ZOOM_RATIO;
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

/**
 * Reads the stored string. Never throws: each field is checked on its own, so
 * one bad value does not lose the others.
 */
export function parsePreferences(text: string | null): Preferences {
  let json: unknown = null;
  if (text !== null) {
    try {
      json = JSON.parse(text);
    } catch {
      // Unreadable text is treated as nothing stored.
    }
  }
  const badges = asRecord(asRecord(json).badges);
  const panels = asRecord(asRecord(json).panels);
  const widths = asRecord(asRecord(json).panelWidths);
  const magnifier = asRecord(asRecord(json).magnifier);
  const defaults = DEFAULT_PREFERENCES.badges;
  return {
    theme: asTheme(asRecord(json).theme),
    badges: {
      visible: asBoolean(badges.visible, defaults.visible),
      size: asSize(badges.size, defaults.size),
      highContrast: asBoolean(badges.highContrast, defaults.highContrast),
      normalColor: asColor(badges.normalColor),
      selectedColor: asColor(badges.selectedColor),
    },
    panels: {
      pages: asBoolean(panels.pages, DEFAULT_PREFERENCES.panels.pages),
      side: asBoolean(panels.side, DEFAULT_PREFERENCES.panels.side),
    },
    panelWidths: {
      pages: asWidth(widths.pages, "pages"),
      side: asWidth(widths.side, "side"),
    },
    previewMaskOpacity: asOpacity(
      asRecord(json).previewMaskOpacity,
      DEFAULT_PREFERENCES.previewMaskOpacity,
    ),
    magnifier: {
      visible: asBoolean(
        magnifier.visible,
        DEFAULT_PREFERENCES.magnifier.visible,
      ),
      zoom: asLensZoom(magnifier.zoom),
    },
  };
}

export type PreferencesStorage = Pick<Storage, "getItem" | "setItem">;

export interface PreferencesActions {
  /** Changes the theme and saves. */
  updateTheme(theme: Theme): void;
  /** Merges the given badge preferences and saves. */
  updateBadges(changes: Partial<BadgePreferences>): void;
  /** Merges the given panel states and saves. */
  updatePanels(changes: Partial<PanelPreferences>): void;
  /** Merges the given panel widths and saves. Null goes back to the default. */
  updatePanelWidths(changes: Partial<PanelWidths>): void;
  /** Changes the mask opacity used while editing in Preview and saves. */
  updatePreviewMaskOpacity(opacity: number): void;
  /** Merges the given magnifier preferences and saves. */
  updateMagnifier(changes: Partial<MagnifierPreferences>): void;
}

export type PreferencesStore = StoreApi<Preferences & PreferencesActions>;

/** `storage` is null when the browser offers none; choices then last one visit. */
export function createPreferencesStore(
  storage: PreferencesStorage | null,
): PreferencesStore {
  let stored: string | null = null;
  try {
    stored = storage?.getItem(PREFERENCES_KEY) ?? null;
  } catch {
    // Blocked storage: start from the defaults.
  }

  return createStore<Preferences & PreferencesActions>()((set, get) => {
    /** Writes every preference: they share one key. */
    function save() {
      const {
        theme,
        badges,
        panels,
        panelWidths,
        previewMaskOpacity,
        magnifier,
      } = get();
      const all: Preferences = {
        theme,
        badges,
        panels,
        panelWidths,
        previewMaskOpacity,
        magnifier,
      };
      try {
        storage?.setItem(PREFERENCES_KEY, JSON.stringify(all));
      } catch {
        // Blocked or full: the change still applies for this visit.
      }
    }

    return {
      ...parsePreferences(stored),
      updateTheme(theme) {
        set({ theme });
        save();
      },
      updateBadges(changes) {
        set({ badges: { ...get().badges, ...changes } });
        save();
      },
      updatePanels(changes) {
        set({ panels: { ...get().panels, ...changes } });
        save();
      },
      updatePanelWidths(changes) {
        set({ panelWidths: { ...get().panelWidths, ...changes } });
        save();
      },
      updatePreviewMaskOpacity(previewMaskOpacity) {
        set({ previewMaskOpacity });
        save();
      },
      updateMagnifier(changes) {
        set({ magnifier: { ...get().magnifier, ...changes } });
        save();
      },
    };
  });
}

/** The parts of a `StorageEvent` that matter here. */
export interface StorageChange {
  key: string | null;
  newValue: string | null;
  storageArea: unknown;
}

interface StorageChangeTarget {
  addEventListener(
    type: "storage",
    listener: (event: StorageChange) => void,
  ): void;
}

/**
 * Follows changes made in other tabs. Without this, a tab saves the copy it
 * loaded at startup and silently undoes what another tab changed.
 */
export function installPreferencesSync(
  store: PreferencesStore,
  storage: PreferencesStorage | null,
  win: StorageChangeTarget,
): void {
  win.addEventListener("storage", ({ key, newValue, storageArea }) => {
    // `sessionStorage` fires the same event.
    if (storage === null || storageArea !== storage) return;
    // A null key means the whole storage was cleared.
    if (key !== null && key !== PREFERENCES_KEY) return;
    // Not `updateBadges`: saving here could make tabs echo each other.
    store.setState(parsePreferences(key === null ? null : newValue));
  });
}
