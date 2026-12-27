import { createStore, type StoreApi } from "zustand/vanilla";

/** The parts of a `ServiceWorker` used here. */
export interface UpdateWorker {
  readonly state: string;
  postMessage(message: unknown): void;
  addEventListener(type: "statechange", listener: () => void): void;
}

/** The parts of a `ServiceWorkerRegistration` used here. */
export interface UpdateRegistration {
  readonly active: UpdateWorker | null;
  readonly waiting: UpdateWorker | null;
  readonly installing: UpdateWorker | null;
  addEventListener(type: "updatefound", listener: () => void): void;
}

export interface AppUpdateState {
  /** True once this window runs an older version than the one downloaded. */
  ready: boolean;
  /** Hides the banner in this window. The next launch updates anyway. */
  later(): void;
  /** Switches to the new version and reloads. Does nothing if work is unsaved. */
  update(): void;
}

export interface AppUpdate {
  store: StoreApi<AppUpdateState>;
  watch(registration: UpdateRegistration): void;
}

/**
 * Tracks new versions of the app. All windows share one service worker, so
 * updating in one window switches the worker for all of them. Only the window
 * that asked reloads; the others keep running and offer the update themselves.
 *
 * It follows the workers' states instead of `controllerchange`, which never
 * fires in a window opened on the very first visit.
 */
export function createAppUpdate(deps: {
  hasUnsavedWork(): boolean;
  reload(): void;
}): AppUpdate {
  let registration: UpdateRegistration | undefined;

  const reloadIfSafe = () => {
    // Asked again here, since an edit can happen while the worker activates.
    if (!deps.hasUnsavedWork()) deps.reload();
  };

  const store = createStore<AppUpdateState>()((set) => ({
    ready: false,
    later: () => set({ ready: false }),
    update() {
      if (deps.hasUnsavedWork()) return;
      const waiting = registration?.waiting;
      if (!waiting) {
        // Another window already switched to the new version.
        reloadIfSafe();
        return;
      }
      waiting.addEventListener("statechange", () => {
        if (waiting.state === "activated") reloadIfSafe();
      });
      // Workbox's generated worker calls skipWaiting() on this message.
      waiting.postMessage({ type: "SKIP_WAITING" });
    },
  }));

  const follow = (worker: UpdateWorker | null) => {
    // With no active worker this is the first install, not an update.
    if (!worker || !registration?.active) return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") store.setState({ ready: true });
    });
  };

  return {
    store,
    watch(found) {
      registration = found;
      if (found.waiting && found.active) store.setState({ ready: true });
      follow(found.installing);
      found.addEventListener("updatefound", () => follow(found.installing));
    },
  };
}
