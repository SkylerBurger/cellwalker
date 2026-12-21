import type { ReaderMode } from "@cellwalker/player";
import type { PositionSaver } from "./position-saver.js";
import {
  planRestore,
  type PositionStore,
  type RestoreState,
} from "./position-store.js";

export interface RestoreReader extends RestoreState {
  index: number | null;
  setMode(mode: ReaderMode): Promise<void>;
  goTo(index: number): void;
}

export interface RestoreDeps {
  book: { fingerprint(): Promise<string> };
  reader: RestoreReader;
  store: PositionStore;
  saver: PositionSaver;
  /** False once another book has been opened. */
  isCurrent(): boolean;
}

/**
 * Puts the reader back at the book's saved position, then starts saving. The
 * restore is skipped if the reader has moved since it began (the user acted),
 * and saving starts for the current book whatever happens. Never rejects.
 */
export async function restorePosition(deps: RestoreDeps): Promise<void> {
  const { book, reader, store, saver, isCurrent } = deps;
  const startMode = reader.mode;
  const startIndex = reader.index;
  let fingerprint: string;
  try {
    fingerprint = await book.fingerprint();
  } catch {
    return;
  }
  try {
    if (!isCurrent()) return;
    const moved = (): boolean =>
      reader.mode !== startMode || reader.index !== startIndex;
    const plan = moved() ? null : planRestore(store.get(fingerprint), reader);
    if (plan) {
      if (plan.mode) {
        await reader.setMode(plan.mode);
        // setMode can be a no-op (e.g. no usable page sizes).
        if (!isCurrent() || reader.mode !== plan.mode) return;
      }
      if (reader.stepCount > 0) {
        reader.goTo(Math.min(plan.index, reader.stepCount - 1));
      }
    }
  } catch (error) {
    console.error(error);
  } finally {
    if (isCurrent()) saver.begin(fingerprint);
  }
}
