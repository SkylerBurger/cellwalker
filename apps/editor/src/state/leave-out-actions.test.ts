import { describe, expect, it } from "vitest";
import { loadBook } from "../book/load-book.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { pairWithNext } from "../model/index.js";
import { rect } from "../model/test-helpers.js";
import { insertBlankPage } from "./blank-page-actions.js";
import { createEditorStore } from "./editor-store.js";
import {
  checkLeavePageOut,
  leavePageOutOfWalkthrough,
} from "./leave-out-actions.js";
import { addUnusedPageAsView } from "./strip-actions.js";

const comic = (names = ["1.png", "2.png", "3.png"]) =>
  makeZip(
    names.map((path, i) => ({ path, data: pngHeader(101 + i, 200) })),
  ) as File;

async function setup(file = comic()) {
  const store = createEditorStore({
    loadBook: (f) => loadBook(f, "book.cbz"),
  });
  await store.getState().open(file);
  const get = store.getState;
  return {
    store,
    get,
    leaveOut: (path: string) => leavePageOutOfWalkthrough(store, path),
    files: () => get().walkthrough!.views.map((v) => v.pages.join("+")),
    /** Gives the selected view cells and a setting of its own. */
    addCells: (count: number) => {
      const { walkthrough, selectedView } = get();
      const views = walkthrough!.views.with(selectedView, {
        ...walkthrough!.views[selectedView]!,
        showFullPage: "both",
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

describe("leavePageOutOfWalkthrough", () => {
  it("is one undo step that restores the view, its cells and settings", async () => {
    const t = await setup();
    t.get().selectView(1);
    t.addCells(2);
    const before = t.get();
    expect(checkLeavePageOut(before, "2.png")).toEqual({
      ok: true,
      removedCells: 2,
    });
    expect(t.leaveOut("2.png")).toBe(true);
    const after = t.get();
    expect(t.files()).toEqual(["1.png", "3.png"]);
    expect(after).toMatchObject({
      selectedView: 1,
      selectedCell: null,
      edited: true,
    });
    expect(after.past).toHaveLength(before.past.length + 1);

    after.undo();
    expect(t.get().walkthrough).toBe(before.walkthrough);
    expect(t.get()).toMatchObject({ selectedView: 1, selectedCell: 1 });
    t.get().redo();
    expect(t.get().walkthrough).toBe(after.walkthrough);
  });

  it("keeps the page in the comic, to be added back without cells", async () => {
    const t = await setup();
    t.get().selectView(1);
    t.addCells(1);
    t.leaveOut("2.png");
    expect(t.get().pageOrder).toBeNull();
    expect(t.get().deletedPages.size).toBe(0);
    expect(addUnusedPageAsView(t.store, "2.png")).toBe(1);
    expect(t.files()).toEqual(["1.png", "2.png", "3.png"]);
    expect(t.get().walkthrough!.views[1]!.cells).toEqual([]);
  });

  it("keeps the selected view and cell when another page goes", async () => {
    const t = await setup();
    t.get().selectView(2);
    t.addCells(1);
    t.leaveOut("1.png");
    expect(t.get()).toMatchObject({ selectedView: 1, selectedCell: 0 });
  });

  it("wants a spread split first, and keeps the last view", async () => {
    const t = await setup();
    t.get().applyEdit(pairWithNext(t.get().walkthrough!, 1));
    expect(checkLeavePageOut(t.get(), "3.png")).toEqual({
      ok: false,
      reason: "spread",
    });
    expect(t.leaveOut("3.png")).toBe(false);
    expect(t.get().past).toHaveLength(1);

    const one = await setup(comic(["1.png"]));
    expect(one.leaveOut("1.png")).toBe(false);
    expect(one.get().edited).toBe(false);
  });

  it("does nothing while a book is loading", async () => {
    const t = await setup();
    void t.get().open(comic());
    expect(t.leaveOut("1.png")).toBe(false);
  });

  it("keeps an unsaved blank page when its walkthrough is imported again", async () => {
    const t = await setup();
    insertBlankPage(t.store, { color: "white", side: "after", size: "single" });
    expect(t.leaveOut("1a.png")).toBe(true);
    const order = ["1.png", "1a.png", "2.png", "3.png"];
    t.get().importJson(JSON.stringify(t.get().walkthrough));
    expect(t.files()).toEqual(["1.png", "2.png", "3.png"]);
    expect(t.get().pageOrder).toEqual(order);
  });
});
