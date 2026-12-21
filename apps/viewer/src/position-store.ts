import type { ReaderMode } from "@cellwalker/player";

export interface SavedPosition {
  mode: ReaderMode;
  index: number;
}

interface Stored extends SavedPosition {
  savedAt: number;
}

export const KEY_PREFIX = "cellwalker-viewer:pos:";
export const MAX_BOOKS = 200;

export interface PositionStore {
  get(fingerprint: string): SavedPosition | undefined;
  put(fingerprint: string, position: SavedPosition): void;
}

function parse(raw: string | null): Stored | undefined {
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return undefined;
    const { mode, index, savedAt } = value as Partial<Stored>;
    if (mode !== "guided" && mode !== "page") return undefined;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
      return undefined;
    }
    if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) {
      return undefined;
    }
    return { mode, index, savedAt };
  } catch {
    return undefined;
  }
}

/**
 * Remembers one reading position per book in `storage` (localStorage). Every
 * failure (no storage, quota, corrupt data) degrades to "nothing saved".
 */
export function createPositionStore(
  storage: Storage | null,
  now: () => number = Date.now,
): PositionStore {
  function prune(): void {
    const keys: string[] = [];
    for (let i = 0; i < storage!.length; i++) {
      const key = storage!.key(i);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    if (keys.length <= MAX_BOOKS) return;
    const aged = keys.map((key) => ({
      key,
      savedAt: parse(storage!.getItem(key))?.savedAt ?? 0,
    }));
    aged.sort((a, b) => a.savedAt - b.savedAt);
    for (const { key } of aged.slice(0, keys.length - MAX_BOOKS)) {
      storage!.removeItem(key);
    }
  }

  return {
    get(fingerprint) {
      if (!storage) return undefined;
      try {
        const saved = parse(storage.getItem(KEY_PREFIX + fingerprint));
        return saved && { mode: saved.mode, index: saved.index };
      } catch {
        return undefined;
      }
    },
    put(fingerprint, { mode, index }) {
      if (!storage) return;
      try {
        const record: Stored = { mode, index, savedAt: now() };
        storage.setItem(KEY_PREFIX + fingerprint, JSON.stringify(record));
        prune();
      } catch {
        // Quota exceeded or storage disabled: losing a position is harmless.
      }
    },
  };
}

/** The browser's localStorage, or null where it is missing or blocked. */
export function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export interface RestoreState {
  mode: ReaderMode | null;
  canGuide: boolean;
  stepCount: number;
}

export interface RestorePlan {
  /** Set this mode first; absent when the reader is already in it. */
  mode?: ReaderMode;
  /** Clamped only when the mode is unchanged; else clamp after the switch. */
  index: number;
}

/** Decides how to put the reader back where `saved` was; null for nothing. */
export function planRestore(
  saved: SavedPosition | undefined,
  state: RestoreState,
): RestorePlan | null {
  if (!saved || state.stepCount <= 0) return null;
  if (saved.mode === "guided" && !state.canGuide) return null;
  if (saved.mode !== state.mode) {
    // The step count is the current mode's; the caller clamps after the switch.
    return { mode: saved.mode, index: saved.index };
  }
  return { index: Math.min(saved.index, state.stepCount - 1) };
}
