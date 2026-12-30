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

export const DB_NAME = "panelwalker-editor";
/** The database from when the project was called cellwalker. */
export const LEGACY_DB_NAME = "cellwalker-editor";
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

/** The legacy database, or undefined if this browser has none. */
function openLegacyDb(factory: IDBFactory): Promise<IDBDatabase | undefined> {
  return new Promise((resolve, reject) => {
    const req = factory.open(LEGACY_DB_NAME);
    let missing = false;
    req.onupgradeneeded = () => {
      // Only a database that does not exist yet is upgraded here: do not create it.
      missing = true;
      req.transaction!.abort();
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      if (missing) resolve(undefined);
      else reject(req.error ?? new Error("IndexedDB error"));
    };
  });
}

/**
 * Moves one draft from `legacy` to `db`. If both have one, the newer one stays.
 * The legacy draft is only removed once its copy is committed.
 */
async function moveDraft(
  legacy: IDBDatabase,
  db: IDBDatabase,
  key: IDBValidKey,
): Promise<void> {
  const draft = await request<Draft | undefined>(
    legacy.transaction(STORE_NAME).objectStore(STORE_NAME).get(key),
  );
  if (!draft) return;

  const copy = db.transaction(STORE_NAME, "readwrite");
  const to = copy.objectStore(STORE_NAME);
  const existing: IDBRequest<Draft | undefined> = to.get(key);
  existing.onsuccess = () => {
    if (!existing.result || existing.result.savedAt < draft.savedAt) {
      to.put(draft, key);
    }
  };
  await committed(copy);

  const removal = legacy.transaction(STORE_NAME, "readwrite");
  const from = removal.objectStore(STORE_NAME);
  const current: IDBRequest<Draft | undefined> = from.get(key);
  current.onsuccess = () => {
    // An old tab may have saved a newer draft since: that one moves next time.
    if (current.result?.savedAt === draft.savedAt) from.delete(key);
  };
  await committed(removal);
}

/**
 * Moves the drafts of the legacy database into `db`, one at a time: they can
 * hold page images, so there may be no room for a second copy of them all, and
 * one that fails must not keep the others back. The empty database is left
 * behind: if a tab with the old editor is open, deleting it would wait for that
 * tab and then take its new drafts along.
 */
async function moveLegacyDrafts(
  factory: IDBFactory,
  db: IDBDatabase,
): Promise<void> {
  const legacy = await openLegacyDb(factory);
  if (!legacy) return;
  try {
    if (!legacy.objectStoreNames.contains(STORE_NAME)) return;
    const keys = await request(
      legacy.transaction(STORE_NAME).objectStore(STORE_NAME).getAllKeys(),
    );
    for (const key of keys) {
      try {
        await moveDraft(legacy, db, key);
      } catch {
        // This draft is still in the legacy database, and is tried again next time.
      }
    }
  } finally {
    legacy.close();
  }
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
  try {
    await moveLegacyDrafts(factory, db);
  } catch {
    // The legacy drafts are still there, and are tried again next time.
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
