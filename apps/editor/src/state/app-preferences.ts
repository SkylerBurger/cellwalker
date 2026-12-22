import { useStore } from "zustand";
import {
  createPreferencesStore,
  installPreferencesSync,
  type Preferences,
  type PreferencesActions,
  type PreferencesStorage,
} from "./preferences.js";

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

export function usePreferences<T>(
  selector: (state: Preferences & PreferencesActions) => T,
): T {
  return useStore(preferencesStore, selector);
}
