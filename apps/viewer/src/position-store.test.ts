import { describe, expect, it } from "vitest";
import {
  KEY_PREFIX,
  MAX_BOOKS,
  createPositionStore,
  planRestore,
} from "./position-store.js";

function fakeStorage(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
  };
}

describe("createPositionStore", () => {
  it("round-trips a position", () => {
    const store = createPositionStore(fakeStorage());
    store.put("fp", { mode: "guided", index: 4 });
    expect(store.get("fp")).toEqual({ mode: "guided", index: 4 });
    expect(store.get("other")).toBeUndefined();
  });

  it("does nothing without storage", () => {
    const store = createPositionStore(null);
    store.put("fp", { mode: "page", index: 1 });
    expect(store.get("fp")).toBeUndefined();
  });

  it("swallows storage errors", () => {
    const storage = fakeStorage();
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    storage.getItem = () => {
      throw new Error("blocked");
    };
    const store = createPositionStore(storage);
    expect(() => store.put("fp", { mode: "page", index: 1 })).not.toThrow();
    expect(store.get("fp")).toBeUndefined();
  });

  it.each([
    "not json",
    "null",
    "5",
    "{}",
    '{"mode":"x","index":1,"savedAt":1}',
    '{"mode":"page","index":-1,"savedAt":1}',
    '{"mode":"page","index":1.5,"savedAt":1}',
    '{"mode":"page","index":"1","savedAt":1}',
    '{"mode":"page","index":1}',
  ])("ignores corrupt record %s", (raw) => {
    const storage = fakeStorage();
    storage.setItem(KEY_PREFIX + "fp", raw);
    expect(createPositionStore(storage).get("fp")).toBeUndefined();
  });

  it("keeps only the most recent books", () => {
    const storage = fakeStorage();
    storage.setItem("unrelated", "x");
    let t = 0;
    const store = createPositionStore(storage, () => ++t);
    for (let i = 0; i < MAX_BOOKS + 3; i++) {
      store.put(`b${i}`, { mode: "page", index: i });
    }
    expect(storage.data.size).toBe(MAX_BOOKS + 1);
    expect(store.get("b0")).toBeUndefined();
    expect(store.get("b2")).toBeUndefined();
    expect(store.get("b3")).toBeDefined();
    expect(store.get(`b${MAX_BOOKS + 2}`)).toBeDefined();
    expect(storage.getItem("unrelated")).toBe("x");
  });
});

describe("planRestore", () => {
  const state = { mode: "guided" as const, canGuide: true, stepCount: 10 };

  it("returns null when nothing is saved or the book is empty", () => {
    expect(planRestore(undefined, state)).toBeNull();
    expect(
      planRestore({ mode: "guided", index: 1 }, { ...state, stepCount: 0 }),
    ).toBeNull();
  });

  it("keeps the mode when it matches", () => {
    expect(planRestore({ mode: "guided", index: 3 }, state)).toEqual({
      index: 3,
    });
  });

  it("switches mode first when it differs", () => {
    expect(planRestore({ mode: "page", index: 3 }, state)).toEqual({
      mode: "page",
      index: 3,
    });
    expect(
      planRestore(
        { mode: "guided", index: 2 },
        { mode: "page", canGuide: true, stepCount: 5 },
      ),
    ).toEqual({ mode: "guided", index: 2 });
  });

  it("skips a guided position when the book cannot guide", () => {
    expect(
      planRestore(
        { mode: "guided", index: 2 },
        { mode: "page", canGuide: false, stepCount: 5 },
      ),
    ).toBeNull();
  });

  it("leaves the index unclamped when the mode switches", () => {
    expect(
      planRestore(
        { mode: "page", index: 30 },
        { mode: "guided", canGuide: true, stepCount: 12 },
      ),
    ).toEqual({ mode: "page", index: 30 });
  });

  it("clamps the index", () => {
    expect(planRestore({ mode: "guided", index: 99 }, state)).toEqual({
      index: 9,
    });
  });
});
