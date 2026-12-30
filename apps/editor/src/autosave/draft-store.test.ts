import { IDBFactory } from "fake-indexeddb";
import {
  LEGACY_FORMAT_ID,
  serializeWalkthrough,
  type Walkthrough,
} from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import { createWalkthrough } from "../model/index.js";
import { openDraftStore, type Draft } from "./draft-store.js";

const draft = (savedAt = 1): Draft => ({
  walkthrough: createWalkthrough([{ file: "1.png", width: 10, height: 20 }]),
  fileName: "a.cbz",
  savedAt,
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
