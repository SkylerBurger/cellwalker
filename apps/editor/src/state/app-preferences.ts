import { useStore } from "zustand";
import {
  createPreferencesStore,
  installPreferencesSync,
  type Preferences,
  type PreferencesActions,
  type PreferencesStorage,
} from "./preferences.js";
import { applyTheme } from "./theme.js";

/** Even reading `window.localStorage` can throw when storage is blocked. */
function browserStorage(): PreferencesStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const storage = browserStorage();

/** The one preferences store the app uses. */
export const preferencesStore = createPreferencesStore(storage);

installPreferencesSync(preferencesStore, storage, window);

/** Keeps the page in the chosen theme, also when another tab changes it. */
export function installTheme(): void {
  applyTheme(preferencesStore.getState().theme, document);
  preferencesStore.subscribe(({ theme }, previous) => {
    if (theme !== previous.theme) applyTheme(theme, document);
  });
}

export function usePreferences<T>(
  selector: (state: Preferences & PreferencesActions) => T,
): T {
  return useStore(preferencesStore, selector);
}
