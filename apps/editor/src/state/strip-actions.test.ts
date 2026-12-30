import type { WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { makeDoc, narrow, rect, view } from "../model/test-helpers.js";
import { createEditorStore } from "./editor-store.js";
import {
  addUnusedPageAsView,
  beginStripDrag,
  dropStripItem,
} from "./strip-actions.js";

async function openedStore(
  views: string[][],
  pageNames: string[],
  sized: string[] = pageNames,
) {
  const book: LoadedBook = {
    cbz: { close: vi.fn(() => Promise.resolve()) } as unknown as WritableCbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: pageNames.map((path, index) => ({
      path,
      index,
      mimeType: "image/png",
      uncompressedSize: 1,
    })),
    sizes: new Map(sized.map((f) => [f, { width: 100, height: 200 }])),
    walkthrough: makeDoc(
      [...new Set(views.flat())].map(narrow),
      views.map((v) => view(v)),
    ),
    walkthroughSource: "archive",
    notices: [],
  };
  const store = createEditorStore({ loadBook: () => Promise.resolve(book) });
  await store.getState().open({ name: "b.cbz" } as File);
  return store;
}

describe("addUnusedPageAsView", () => {
  it("adds the view and selects it, even when it lands before the selection", async () => {
    const store = await openedStore(
      [["p2"], ["p3"], ["p4"]],
      ["p1", "p2", "p3", "p4"],
    );
    store.getState().selectView(2);
    const at = addUnusedPageAsView(store, "p1");
    expect(at).toBe(0);
    const s = store.getState();
    expect(s.selectedView).toBe(0);
    expect(s.walkthrough!.views.map((v) => v.pages)).toEqual([
      ["p1"],
      ["p2"],
      ["p3"],
      ["p4"],
    ]);
    expect(s.walkthrough!.pages.map((p) => p.file)).toContain("p1");
    expect(s.edited).toBe(true);
  });

  it("adds in the middle and at the end", async () => {
    const store = await openedStore(
      [["p1"], ["p4"]],
      ["p1", "p2", "p3", "p4", "p5"],
    );
    expect(addUnusedPageAsView(store, "p3")).toBe(1);
    expect(addUnusedPageAsView(store, "p5")).toBe(3);
    expect(store.getState().selectedView).toBe(3);
  });

  it("does nothing for an unknown size, a used page or a stranger", async () => {
    const store = await openedStore([["p1"]], ["p1", "p2"], ["p1"]);
    const before = store.getState().walkthrough;
    expect(addUnusedPageAsView(store, "p2")).toBeNull();
    expect(addUnusedPageAsView(store, "p1")).toBeNull();
    expect(addUnusedPageAsView(store, "zzz")).toBeNull();
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().edited).toBe(false);
  });

  it("does nothing without a book", () => {
    const store = createEditorStore({
      loadBook: () => Promise.reject(new Error()),
    });
    expect(addUnusedPageAsView(store, "p1")).toBeNull();
  });
});

describe("dropStripItem", () => {
  const views = (store: Awaited<ReturnType<typeof openedStore>>) =>
    store.getState().walkthrough!.views.map((v) => v.pages.join("+"));
  const drag = (
    store: Awaited<ReturnType<typeof openedStore>>,
    key: string,
    to: number,
  ) => dropStripItem(store, beginStripDrag(store, key)!, to);

  it("moves a view as one undo step", async () => {
    const store = await openedStore(
      [["p1"], ["p2"], ["p3"]],
      ["p1", "p2", "p3"],
    );
    expect(drag(store, "view:0:p3", 0)).toBe(true);
    expect(views(store)).toEqual(["p3", "p1", "p2"]);
    expect(store.getState().pageOrder).toEqual(["p3", "p1", "p2"]);
    expect(store.getState().past).toHaveLength(1);

    store.getState().undo();
    expect(views(store)).toEqual(["p1", "p2", "p3"]);
    expect(store.getState().pageOrder).toBeNull();
    store.getState().redo();
    expect(views(store)).toEqual(["p3", "p1", "p2"]);
    expect(store.getState().pageOrder).toEqual(["p3", "p1", "p2"]);
  });

  it("keeps the selection on the same view and cell", async () => {
    const store = await openedStore(
      [["p1"], ["p2"], ["p3"]],
      ["p1", "p2", "p3"],
    );
    const { walkthrough, applyEdit } = store.getState();
    applyEdit({
      walkthrough: {
        ...walkthrough!,
        views: walkthrough!.views.with(1, view(["p2"], [rect(0, 0, 9, 9)])),
      },
      removedCells: 0,
      droppedSettings: 0,
    });
    store.getState().selectView(1);
    store.getState().selectCell(0);
    drag(store, "view:0:p1", 2);
    expect(store.getState()).toMatchObject({
      selectedView: 0,
      selectedCell: 0,
    });
    drag(store, "view:0:p2", 2);
    expect(store.getState()).toMatchObject({
      selectedView: 2,
      selectedCell: 0,
    });
    expect(store.getState().walkthrough!.views[2]!.cells).toHaveLength(1);
  });

  it("moves an unused page without touching the walkthrough", async () => {
    const store = await openedStore([["p1"], ["p2"]], ["p1", "p2", "p3"]);
    const before = store.getState().walkthrough;
    expect(drag(store, "unused:p3", 1)).toBe(true);
    const s = store.getState();
    expect(s.walkthrough).toBe(before);
    expect(s.pageOrder).toEqual(["p1", "p3", "p2"]);
    expect(s.edited).toBe(true);
    // Adding it as a view uses the new place.
    expect(addUnusedPageAsView(store, "p3")).toBe(1);
  });

  it("stores no order once the pages are back in place", async () => {
    const store = await openedStore([["p1"], ["p2"]], ["p1", "p2"]);
    drag(store, "view:0:p1", 1);
    drag(store, "view:0:p1", 0);
    expect(store.getState().pageOrder).toBeNull();
  });

  it("says so when no page order can show the item there", async () => {
    const store = await openedStore([["p1"], ["p1"]], ["p1", "p2"]);
    expect(drag(store, "unused:p2", 1)).toBe(false);
    expect(store.getState().past).toEqual([]);
    expect(drag(store, "unused:p2", 0)).toBe(true);
  });

  it("adds no undo step for a drop in the same place", async () => {
    const store = await openedStore([["p1"], ["p2"]], ["p1", "p2"]);
    drag(store, "view:0:p1", 0);
    expect(store.getState()).toMatchObject({ past: [], edited: false });
  });

  it("ignores an unknown item and a drag from another book", async () => {
    const store = await openedStore([["p1"], ["p2"]], ["p1", "p2"]);
    expect(beginStripDrag(store, "view:0:p9")).toBeNull();
    const other = await openedStore([["p1"], ["p2"]], ["p1", "p2"]);
    const stale = beginStripDrag(other, "view:0:p1")!;
    expect(dropStripItem(store, stale, 1)).toBe(false);
    expect(store.getState().past).toEqual([]);
  });
});
