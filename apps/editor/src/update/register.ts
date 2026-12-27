import { editorStore } from "../state/app-store.js";
import { createAppUpdate } from "./app-update.js";
import { hasUnsavedWork } from "./unsaved-work.js";

export const appUpdate = createAppUpdate({
  hasUnsavedWork: () => hasUnsavedWork(editorStore.getState()),
  reload: () => window.location.reload(),
});

/** Makes the editor work offline. Only builds have a service worker. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  // After loading, so that filling the offline cache doesn't slow the start.
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((registration) => appUpdate.watch(registration))
      .catch((error: unknown) => {
        // The editor works without it, just not offline.
        console.warn("Could not register the service worker", error);
      });
  });
}
