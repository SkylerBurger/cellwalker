import type { Draft, DraftStore } from "./draft-store.js";

export const AUTOSAVE_DELAY_MS = 1000;

export interface AutosaveOptions {
  /** The draft store, or a promise of it (opening IndexedDB is async). */
  drafts: DraftStore | Promise<DraftStore>;
  delayMs?: number;
}

/** What to write when the debounce fires; `undefined` skips the write. */
export type DraftSource = () =>
  { fingerprint: string; draft: Draft } | undefined;

export interface Autosave {
  /** The store, once it is open. Rejects only if opening somehow threw. */
  store(): Promise<DraftStore>;
  /**
   * Runs `op` after every earlier operation finished, so a delete can never be
   * overtaken by an older put. Rejects if `op` does.
   */
  run<T>(op: (store: DraftStore) => Promise<T>): Promise<T>;
  /** (Re)starts the debounce; `source` is asked when it fires. */
  schedule(source: DraftSource, onError: (error: unknown) => void): void;
  /** Drops a pending debounce. A write already started still finishes. */
  cancel(): void;
  /**
   * If a debounce is pending, runs its write now, through the same queue and
   * the same source check. Does nothing otherwise.
   */
  flush(): void;
}

export function createAutosave(options: AutosaveOptions): Autosave {
  const delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS;
  let tail: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: (() => void) | undefined;

  const store = () => Promise.resolve(options.drafts);

  function run<T>(op: (store: DraftStore) => Promise<T>): Promise<T> {
    const result = tail.then(async () => op(await store()));
    tail = result.catch(() => undefined);
    return result;
  }

  function cancel() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  }

  function schedule(source: DraftSource, onError: (error: unknown) => void) {
    cancel();
    const fire = () => {
      timer = undefined;
      pending = undefined;
      const target = source();
      if (!target) return;
      run((s) => s.put(target.fingerprint, target.draft)).catch(onError);
    };
    pending = fire;
    timer = setTimeout(fire, delayMs);
  }

  function flush() {
    if (timer === undefined || !pending) return;
    const fire = pending;
    clearTimeout(timer);
    fire();
  }

  return { store, run, schedule, cancel, flush };
}
