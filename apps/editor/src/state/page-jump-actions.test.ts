import type { WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import { makeDoc, narrow, rect, view } from "../model/test-helpers.js";
import { createEditorStore } from "./editor-store.js";
import { jumpToPage } from "./page-jump-actions.js";

/** Views of p1, p2 + p3 and p4. The archive also has p5, which is in no view. */
async function opened() {
  const paths = ["p1", "p2", "p3", "p4", "p5"];
  const store = createEditorStore({
    loadBook: () =>
      Promise.resolve({
        cbz: {
          close: vi.fn(() => Promise.resolve()),
        } as unknown as WritableCbz,
        fileName: "b.cbz",
        file: new Blob(),
        pages: paths.map((path, index) => ({
          path,
          index,
          mimeType: "image/png",
          uncompressedSize: 1,
        })),
        sizes: new Map(),
        walkthrough: makeDoc(paths.map(narrow), [
          view(["p1"], [rect(0, 0, 1, 1)]),
          view(["p2", "p3"]),
          view(["p4"]),
        ]),
        walkthroughSource: "archive",
        notices: [],
      }),
  });
  await store.getState().open({ name: "b.cbz" } as File);
  return store;
}

describe("jumpToPage", () => {
  it("selects the view with the page", async () => {
    const store = await opened();
    expect(jumpToPage(store, "3")).toEqual({ kind: "view", viewIndex: 1 });
    expect(store.getState().selectedView).toBe(1);
  });

  it("uses the current page order", async () => {
    const store = await opened();
    store.setState({ pageOrder: ["p4", "p1", "p2", "p3", "p5"] });
    jumpToPage(store, "1");
    expect(store.getState().selectedView).toBe(2);
  });

  it.each(["5", "6", "0", "x"])(
    "%j keeps the view, the cell and the walkthrough",
    async (text) => {
      const store = await opened();
      store.setState({ selectedCell: 0 });
      const before = store.getState();
      expect(jumpToPage(store, text).kind).not.toBe("view");
      expect(store.getState()).toBe(before);
    },
  );

  it("does nothing with no book open", () => {
    const store = createEditorStore({ loadBook: vi.fn() });
    expect(jumpToPage(store, "1")).toEqual({ kind: "out-of-range" });
    expect(store.getState().selectedView).toBe(0);
  });
});
