import type { WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { makeDoc, narrow, view } from "../model/test-helpers.js";
import { createEditorStore } from "./editor-store.js";
import { addUnusedPageAsView } from "./strip-actions.js";
import { applyPlan, planPair } from "./view-actions.js";

// Regression tests for CW-12 review finding 3: no edits while a book loads.

function bookOf(name: string): LoadedBook {
  const files = ["p1", "p2", "p3"];
  return {
    cbz: { close: vi.fn(() => Promise.resolve()) } as unknown as WritableCbz,
    fileName: name,
    file: new Blob(),
    pages: files.map((path, index) => ({
      path,
      index,
      mimeType: "image/png",
      uncompressedSize: 1,
    })),
    sizes: new Map(files.map((f) => [f, { width: 100, height: 200 }])),
    walkthrough: makeDoc(files.map(narrow), [view(["p1"]), view(["p2"])]),
    walkthroughSource: "archive",
    notices: [],
  };
}

async function loadingStore() {
  let finish!: (b: LoadedBook) => void;
  let fail!: (e: unknown) => void;
  let calls = 0;
  const store = createEditorStore({
    loadBook: () => {
      if (calls++ === 0) return Promise.resolve(bookOf("a.cbz"));
      return new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
    },
  });
  await store.getState().open({ name: "a.cbz" } as File);
  return {
    store,
    finish: (b: LoadedBook) => finish(b),
    fail: (e: unknown) => fail(e),
  };
}

describe("edits while a book is loading", () => {
  it("applyEdit does nothing, and editing works again after a failed load", async () => {
    const { store, fail } = await loadingStore();
    const doc = store.getState().walkthrough!;
    const first = planPair(doc, 0)!;
    expect(applyPlan(store, first)).toBe("applied");
    const edited = store.getState().walkthrough!;

    const opening = store.getState().open({ name: "b.cbz" } as File);
    expect(store.getState().status).toBe("loading");
    store.getState().applyEdit({
      walkthrough: { ...edited, readingDirection: "rtl" },
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(store.getState().walkthrough).toBe(edited);

    fail(new Error("boom"));
    await opening;
    expect(store.getState().status).toBe("ready");
    expect(store.getState().walkthrough).toBe(edited);
    expect(store.getState().edited).toBe(true);

    store.getState().applyEdit({
      walkthrough: { ...edited, readingDirection: "rtl" },
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(store.getState().walkthrough!.readingDirection).toBe("rtl");
  });

  it("applyPlan does not report 'applied' while loading", async () => {
    const { store } = await loadingStore();
    const plan = planPair(store.getState().walkthrough!, 0)!;
    void store.getState().open({ name: "b.cbz" } as File);
    expect(applyPlan(store, plan)).toBe("loading");
    expect(store.getState().edited).toBe(false);
  });

  it("addUnusedPageAsView returns null and changes nothing while loading", async () => {
    const { store } = await loadingStore();
    const before = store.getState().walkthrough;
    void store.getState().open({ name: "b.cbz" } as File);
    expect(addUnusedPageAsView(store, "p3")).toBeNull();
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().selectedView).toBe(0);
  });
});
