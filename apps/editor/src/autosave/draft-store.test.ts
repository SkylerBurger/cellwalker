import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import {
  LEGACY_FORMAT_ID,
  serializeWalkthrough,
  type Walkthrough,
} from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import { createWalkthrough } from "../model/index.js";
import {
  DB_NAME,
  LEGACY_DB_NAME,
  STORE_NAME,
  openDraftStore,
  type Draft,
} from "./draft-store.js";

const draft = (savedAt = 1): Draft => ({
  walkthrough: createWalkthrough([{ file: "1.png", width: 10, height: 20 }]),
  fileName: "a.cbz",
  savedAt,
});

/** Opens the database that the editor used when it was called cellwalker. */
function openLegacy(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(LEGACY_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error!);
  });
}

function putLegacy(db: IDBDatabase, drafts: Record<string, Draft>) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    for (const [key, value] of Object.entries(drafts)) {
      tx.objectStore(STORE_NAME).put(value, key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error!);
  });
}

function legacyKeys(db: IDBDatabase) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_NAME).objectStore(STORE_NAME).getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error!);
  });
}

describe("legacy drafts", () => {
  it("are moved, and stay moved", async () => {
    const factory = new IDBFactory();
    const legacy = await openLegacy(factory);
    await putLegacy(legacy, { a: draft(1), b: draft(2) });
    const store = await openDraftStore(factory);
    expect(await store.get("a")).toEqual(draft(1));
    expect(await store.get("b")).toEqual(draft(2));
    expect(await legacyKeys(legacy)).toEqual([]);

    await store.delete("a");
    expect(await (await openDraftStore(factory)).get("a")).toBeUndefined();
  });

  it("do not replace a newer draft, but do replace an older one", async () => {
    const factory = new IDBFactory();
    const before = await openDraftStore(factory);
    await before.put("newer", draft(9));
    await before.put("older", draft(1));
    await putLegacy(await openLegacy(factory), {
      newer: draft(5),
      older: draft(5),
    });
    const store = await openDraftStore(factory);
    expect(await store.get("newer")).toEqual(draft(9));
    expect(await store.get("older")).toEqual(draft(5));
  });

  it("are moved again if an open tab of the old editor adds one", async () => {
    const factory = new IDBFactory();
    const oldTab = await openLegacy(factory);
    await putLegacy(oldTab, { a: draft(1) });
    await openDraftStore(factory);
    await putLegacy(oldTab, { a: draft(2) });
    expect(await (await openDraftStore(factory)).get("a")).toEqual(draft(2));
  });

  it("are moved even if one of them does not fit, which stays", async () => {
    const factory = new IDBFactory();
    const legacy = await openLegacy(factory);
    const big = { ...draft(2), fileName: "big.cbz" };
    await putLegacy(legacy, { a: draft(1), b: big, c: draft(3) });
    const put = IDBObjectStore.prototype.put;
    const full = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(function (this: IDBObjectStore, value, key) {
        const result = put.call(this, value, key);
        // What a browser does when the storage is full.
        if ((value as Draft).fileName === "big.cbz") this.transaction.abort();
        return result;
      });
    const store = await openDraftStore(factory);
    full.mockRestore();
    expect(await store.get("a")).toEqual(draft(1));
    expect(await store.get("b")).toBeUndefined();
    expect(await store.get("c")).toEqual(draft(3));
    expect(await legacyKeys(legacy)).toEqual(["b"]);

    expect(await (await openDraftStore(factory)).get("b")).toEqual(big);
  });

  it("do not leave a legacy database where there was none", async () => {
    const factory = new IDBFactory();
    await openDraftStore(factory);
    const names = (await factory.databases()).map(({ name }) => name);
    expect(names).toEqual([DB_NAME]);
  });

  it("are left alone if they cannot be read", async () => {
    const factory = new IDBFactory();
    const open = factory.open.bind(factory);
    factory.open = (name, version) => {
      if (name === LEGACY_DB_NAME) throw new Error("denied");
      return open(name, version);
    };
    const store = await openDraftStore(factory);
    await store.put("a", draft());
    expect(await store.get("a")).toEqual(draft());
  });
});

describe("openDraftStore", () => {
  it("returns undefined for an unknown fingerprint", async () => {
    const store = await openDraftStore(new IDBFactory());
    expect(store.available).toBe(true);
    expect(await store.get("nope")).toBeUndefined();
  });

  it("puts, gets, overwrites and deletes by fingerprint", async () => {
    const store = await openDraftStore(new IDBFactory());
    await store.put("a", draft(1));
    await store.put("b", draft(2));
    expect(await store.get("a")).toEqual(draft(1));
    await store.put("a", draft(3));
    expect(await store.get("a")).toEqual(draft(3));
    await store.delete("a");
    expect(await store.get("a")).toBeUndefined();
    expect(await store.get("b")).toEqual(draft(2));
  });

  it("keeps drafts across reopening the same database", async () => {
    const factory = new IDBFactory();
    await (await openDraftStore(factory)).put("a", draft());
    expect(await (await openDraftStore(factory)).get("a")).toEqual(draft());
  });

  it("gives a draft with the legacy format name the current one", async () => {
    const store = await openDraftStore(new IDBFactory());
    const old = draft();
    const format = LEGACY_FORMAT_ID as string as Walkthrough["format"];
    await store.put("a", {
      ...old,
      walkthrough: { ...old.walkthrough, format },
    });
    const found = await store.get("a");
    expect(found).toEqual(old);
    expect(() => serializeWalkthrough(found!.walkthrough)).not.toThrow();
  });

  it("is a no-op store without IndexedDB", async () => {
    const store = await openDraftStore(undefined);
    // `undefined` falls back to the global, which Node lacks.
    expect(store.available).toBe(false);
    await store.put("a", draft());
    expect(await store.get("a")).toBeUndefined();
    await store.delete("a");
  });

  it("is a no-op store when opening fails", async () => {
    const broken = {
      open() {
        throw new Error("denied");
      },
    } as unknown as IDBFactory;
    const store = await openDraftStore(broken);
    expect(store.available).toBe(false);
  });
});
