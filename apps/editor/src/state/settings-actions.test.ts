import type { Cbz } from "@cellwalker/cbz";
import type { Walkthrough } from "@cellwalker/format";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { makeDoc, square, view } from "../model/test-helpers.js";
import { createEditorStore } from "./editor-store.js";
import {
  changeBookSetting,
  changeViewSetting,
  parseTransitionMs,
} from "./settings-actions.js";

function bookOf(walkthrough: Walkthrough): LoadedBook {
  return {
    cbz: { close: vi.fn(() => Promise.resolve()) } as unknown as Cbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: walkthrough.pages.map((p, index) => ({
      path: p.file,
      index,
      mimeType: "image/png",
      uncompressedSize: 1,
    })),
    sizes: new Map(),
    walkthrough,
    walkthroughSource: "archive",
    notices: [],
  };
}

async function opened() {
  const doc = makeDoc([square("a"), square("b")], [view(["a"]), view(["b"])]);
  const store = createEditorStore({
    loadBook: () => Promise.resolve(bookOf({ ...doc })),
  });
  await store.getState().open({ name: "b.cbz" } as File);
  store.getState().selectView(1);
  return store;
}

describe("settings dispatch", () => {
  it("a book setting marks the book edited and keeps the selection", async () => {
    const store = await opened();
    expect(store.getState().edited).toBe(false);
    changeBookSetting(store, "background", "#123456");
    const s = store.getState();
    expect(s.walkthrough!.defaults).toEqual({ background: "#123456" });
    expect(s.edited).toBe(true);
    expect(s.selectedView).toBe(1);
  });

  it("a view setting sets and clears an override", async () => {
    const store = await opened();
    changeViewSetting(store, 1, "transitionMs", 0);
    expect(store.getState().walkthrough!.views[1]!.transitionMs).toBe(0);
    changeViewSetting(store, 1, "transitionMs", undefined);
    expect(store.getState().walkthrough!.views[1]).not.toHaveProperty(
      "transitionMs",
    );
  });

  it("a no-op does not mark the book edited", async () => {
    const store = await opened();
    changeBookSetting(store, "showFullPage", undefined);
    changeViewSetting(store, 0, "background", undefined);
    expect(store.getState().edited).toBe(false);
  });

  it("ignores a view that does not exist", async () => {
    const store = await opened();
    changeViewSetting(store, 9, "background", "#000000");
    expect(store.getState().edited).toBe(false);
  });
});

describe("parseTransitionMs", () => {
  it("accepts whole numbers of 0 or more", () => {
    expect(parseTransitionMs(" 250 ")).toEqual({ ok: true, value: 250 });
    expect(parseTransitionMs("0")).toEqual({ ok: true, value: 0 });
  });
  it("rejects empty, negative, fractional and huge input", () => {
    for (const t of ["", "-1", "1.5", "abc", "1e3", "9".repeat(20)]) {
      expect(parseTransitionMs(t).ok).toBe(false);
    }
  });
});
