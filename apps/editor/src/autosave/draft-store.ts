import { FORMAT_ID, type Walkthrough } from "@panelwalker/format";
import type { BlankPage, DeletedPage } from "../model/index.js";

/** Unsaved work for one book. */
export interface Draft {
  walkthrough: Walkthrough;
  /** The page order, if the author changed it (see `EditorState`). */
  pageOrder?: readonly string[];
  /** The blank pages the author inserted, if any (see `EditorState`). */
  blankPages?: ReadonlyMap<string, BlankPage>;
  /** What is needed of the pages the author deleted (see `draftDeletedPages`). */
  deletedPages?: ReadonlyMap<string, DeletedPage>;
  fileName: string;
  /** Milliseconds since the epoch. */
  savedAt: number;
}

export interface DraftStore {
  /** False when IndexedDB could not be used; every method then does nothing. */
  readonly available: boolean;
  get(fingerprint: string): Promise<Draft | undefined>;
  put(fingerprint: string, draft: Draft): Promise<void>;
  delete(fingerprint: string): Promise<void>;
}

export const DB_NAME = "cellwalker-editor";
export const DB_VERSION = 1;
export const STORE_NAME = "drafts";

export const unavailableDraftStore: DraftStore = {
  available: false,
  get: () => Promise.resolve(undefined),
  put: () => Promise.resolve(),
  delete: () => Promise.resolve(),
};

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB error"));
  });
}

/** Resolves once the transaction has committed. */
function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB error"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB aborted"));
  });
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB error"));
    req.onblocked = () => reject(new Error("IndexedDB is blocked"));
  });
}

/**
 * Opens the draft database. Never rejects: if IndexedDB is missing or fails to
 * open, resolves a store with `available: false` that does nothing.
 */
export async function openDraftStore(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): Promise<DraftStore> {
  if (!factory) return unavailableDraftStore;
  let db: IDBDatabase;
  try {
    db = await openDb(factory);
  } catch {
    return unavailableDraftStore;
  }

  return {
    available: true,
    async get(fingerprint) {
      const tx = db.transaction(STORE_NAME, "readonly");
      const found = await request<Draft | undefined>(
        tx.objectStore(STORE_NAME).get(fingerprint),
      );
      if (!found) return undefined;
      // Drafts skip the parser, so one from before the format was renamed still
      // has the legacy name, which cannot be saved.
      const walkthrough: Walkthrough = {
        ...found.walkthrough,
        format: FORMAT_ID,
      };
      return { ...found, walkthrough };
    },
    async put(fingerprint, draft) {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(draft, fingerprint);
      await committed(tx);
    },
    async delete(fingerprint) {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(fingerprint);
      await committed(tx);
    },
  };
}
