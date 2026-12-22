import { createStore, type StoreApi } from "zustand/vanilla";

// Choices that belong to the user, not the book, so they stay out of the
// walkthrough, the editor store, undo history and autosave.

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

export interface Preferences {
  badges: BadgePreferences;
}

export const DEFAULT_PREFERENCES: Preferences = {
  badges: {
    visible: true,
    size: "small",
    highContrast: false,
    normalColor: null,
    selectedColor: null,
  },
};

export const PREFERENCES_KEY = "cellwalker-editor:preferences";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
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
  const defaults = DEFAULT_PREFERENCES.badges;
  return {
    badges: {
      visible: asBoolean(badges.visible, defaults.visible),
      size: asSize(badges.size, defaults.size),
      highContrast: asBoolean(badges.highContrast, defaults.highContrast),
      normalColor: asColor(badges.normalColor),
      selectedColor: asColor(badges.selectedColor),
    },
  };
}

export type PreferencesStorage = Pick<Storage, "getItem" | "setItem">;

export interface PreferencesActions {
  /** Merges the given badge preferences and saves. */
  updateBadges(changes: Partial<BadgePreferences>): void;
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

  return createStore<Preferences & PreferencesActions>()((set, get) => ({
    ...parsePreferences(stored),
    updateBadges(changes) {
      set({ badges: { ...get().badges, ...changes } });
      try {
        storage?.setItem(
          PREFERENCES_KEY,
          JSON.stringify({ badges: get().badges }),
        );
      } catch {
        // Blocked or full: the change still applies for this visit.
      }
    },
  }));
}
