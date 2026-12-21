import type { SavedPosition } from "./position-store.js";

export interface PositionSaver {
  /** Starts saving for this book. Call once its restore has finished. */
  begin(fingerprint: string): void;
  /** Writes out anything pending and ignores positions until `begin`. */
  suspend(): void;
  /** Notes the latest position; written after a quiet period. */
  record(position: SavedPosition): void;
  /** Writes any pending position now. */
  flush(): void;
}

/** Debounces position writes for the current book. */
export function createPositionSaver(
  write: (fingerprint: string, position: SavedPosition) => void,
  delayMs = 500,
): PositionSaver {
  let fingerprint: string | null = null;
  let pending: SavedPosition | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    if (fingerprint !== null && pending) write(fingerprint, pending);
    pending = null;
  }

  return {
    begin(fp) {
      flush();
      fingerprint = fp;
    },
    suspend() {
      flush();
      fingerprint = null;
    },
    record(position) {
      if (fingerprint === null) return;
      pending = position;
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
