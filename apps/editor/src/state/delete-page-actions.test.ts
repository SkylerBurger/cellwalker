import { describe, expect, it, vi } from "vitest";
import type { Draft } from "../autosave/draft-store.js";
import { loadBook } from "../book/load-book.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { pairWithNext } from "../model/index.js";
import { rect } from "../model/test-helpers.js";
import { insertBlankPage } from "./blank-page-actions.js";
import { checkDeletePage, deletePageFromBook } from "./delete-page-actions.js";
import { createEditorStore } from "./editor-store.js";

const comic = (names = ["1.png", "2.png", "3.png"]) =>
  makeZip(names.map((path, i) => ({ path, data: pngHeader(101 + i, 200) })));

async function setup(drafts = new Map<string, Draft>(), file = comic()) {
  const store = createEditorStore({
    loadBook: (f) => loadBook(f, "book.cbz"),
    drafts: {
      available: true,
      get: (key) => Promise.resolve(drafts.get(key)),
      put: (key, draft) => Promise.resolve(void drafts.set(key, draft)),
      delete: (key) => Promise.resolve(void drafts.delete(key)),
    },
    autosaveDelayMs: 0,
  });
  await store.getState().open(file as File);
  await vi.waitFor(() => expect(store.getState().fingerprint).not.toBeNull());
  const get = store.getState;
  return {
    store,
    get,
    drafts,
    remove: (path: string) => deletePageFromBook(store, path),
    files: () => get().walkthrough!.views.map((v) => v.pages.join("+")),
    addCells: (count: number) => {
      const { walkthrough, selectedView } = get();
      const views = walkthrough!.views.with(selectedView, {
        ...walkthrough!.views[selectedView]!,
        cells: Array.from({ length: count }, () => rect(0, 0, 0.1, 0.1)),
      });
      get().applyEdit(
        {
          walkthrough: { ...walkthrough!, views },
          removedCells: 0,
          droppedSettings: 0,
        },
        { selectCell: count - 1 },
      );
    },
  };
}

describe("deletePageFromBook", () => {
  it("deletes a page in one undo step", async () => {
    const t = await setup();
    t.get().selectView(1);
    t.addCells(2);
    const before = t.get();
    expect(checkDeletePage(t.get(), "2.png")).toEqual({
      ok: true,
      removedCells: 2,
    });
    expect(t.remove("2.png")).toBe(true);
    const after = t.get();
    expect(t.files()).toEqual(["1.png", "3.png"]);
    expect(after).toMatchObject({
      pageOrder: ["1.png", "3.png"],
      selectedView: 1,
      selectedCell: null,
      edited: true,
    });

    after.undo();
    expect(t.get()).toMatchObject({
      walkthrough: before.walkthrough,
      pageOrder: null,
      selectedView: 1,
      selectedCell: 1,
    });
    t.get().redo();
    expect(t.get().walkthrough).toBe(after.walkthrough);
    expect(t.get().pageOrder).toBe(after.pageOrder);
  });

  it("keeps the selected view and cell when another page goes", async () => {
    const t = await setup();
    t.get().selectView(2);
    t.addCells(1);
    t.remove("1.png");
    expect(t.get()).toMatchObject({ selectedView: 1, selectedCell: 0 });
  });

  it("selects the last view when the last one goes", async () => {
    const t = await setup();
    t.get().selectView(2);
    t.remove("3.png");
    expect(t.get().selectedView).toBe(1);
  });

  it("wants a spread split first, and keeps the last page", async () => {
    const t = await setup();
    t.get().applyEdit(pairWithNext(t.get().walkthrough!, 1));
    expect(checkDeletePage(t.get(), "3.png")).toEqual({
      ok: false,
      reason: "spread",
    });
    expect(t.remove("3.png")).toBe(false);
    expect(t.get().past).toHaveLength(1);

    const one = await setup(undefined, comic(["1.png"]));
    expect(one.remove("1.png")).toBe(false);
    expect(one.get().edited).toBe(false);
  });

  it("does nothing while a book is loading", async () => {
    const t = await setup();
    void t.get().open(comic() as File);
    expect(t.remove("1.png")).toBe(false);
  });

  it("deletes an inserted blank page", async () => {
    const t = await setup();
    insertBlankPage(t.store, { color: "white", side: "after", size: "single" });
    expect(t.remove("1a.png")).toBe(true);
    expect(t.get().pageOrder).toBeNull();
    t.get().undo();
    expect(t.files()).toEqual(["1.png", "1a.png", "2.png", "3.png"]);
  });
});

describe("deleted pages and the rest of the editor", () => {
  it("still refuses an order that leaves out any other page", async () => {
    const t = await setup();
    t.remove("1.png");
    const { walkthrough, applyEdit } = t.get();
    applyEdit(
      { walkthrough: walkthrough!, removedCells: 0, droppedSettings: 0 },
      { pageOrder: ["2.png"] },
    );
    expect(t.get().pageOrder).toBeNull();
  });

  it("does not give a deleted page's name to a blank page", async () => {
    const t = await setup(undefined, comic(["1.png", "1a.png", "2.png"]));
    t.remove("1a.png");
    t.get().selectView(0);
    insertBlankPage(t.store, { color: "white", side: "after", size: "single" });
    expect(t.files()).not.toContain("1a.png");
    expect(t.files()).toHaveLength(3);
  });

  it("keeps the delete in a restored draft", async () => {
    const first = await setup();
    first.remove("2.png");
    await vi.waitFor(() => expect(first.drafts.size).toBe(1));
    const later = await setup(first.drafts);
    expect(later.get().pendingDraft).not.toBeNull();
    later.get().restoreDraft();
    expect(later.files()).toEqual(["1.png", "3.png"]);
    expect(later.get().pageOrder).toEqual(["1.png", "3.png"]);
  });

  it("brings the page back when an import uses it, else leaves it out", async () => {
    const t = await setup();
    const full = JSON.stringify(t.get().walkthrough);
    t.remove("2.png");
    const without = JSON.stringify(t.get().walkthrough);
    t.get().importJson(without);
    expect(t.get().pageOrder).toEqual(["1.png", "3.png"]);
    t.get().importJson(full);
    expect(t.get()).toMatchObject({ pageOrder: null, notices: [] });
    expect(t.files()).toEqual(["1.png", "2.png", "3.png"]);
  });
});
