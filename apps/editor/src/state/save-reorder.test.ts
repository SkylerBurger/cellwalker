import { openWritableCbz, type WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { Draft, DraftStore } from "../autosave/draft-store.js";
import { loadBook } from "../book/load-book.js";
import type { PickSaveResult, SaveTarget } from "../book/save-file.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { viewIdentity } from "../model/index.js";
import { rect } from "../model/test-helpers.js";
import { createEditorStore } from "./editor-store.js";
import { beginStripDrag, dropStripItem } from "./strip-actions.js";
import { draftStored } from "./test-drafts.js";

/** Pages 1, 2 and 3 are 101, 102 and 103 wide, so a page is known by its width. */
const comic = () =>
  makeZip(
    [1, 2, 3].map((n) => ({
      path: `${n}.png`,
      data: pngHeader(100 + n, 200),
    })),
  );

async function setup(
  options: {
    openCbz?: (blob: Blob) => Promise<WritableCbz>;
    drafts?: Map<string, Draft>;
  } = {},
) {
  const written: Blob[] = [];
  const drafts = options.drafts ?? new Map<string, Draft>();
  const draftStore: DraftStore = {
    available: true,
    get: (key) => Promise.resolve(drafts.get(key)),
    put: (key, draft) => Promise.resolve(void drafts.set(key, draft)),
    delete: (key) => Promise.resolve(void drafts.delete(key)),
  };
  const target = { name: "saved.cbz" } as SaveTarget;
  const pick = vi.fn<() => Promise<PickSaveResult>>(() =>
    Promise.resolve({ kind: "picked", target }),
  );
  const store = createEditorStore({
    loadBook: async (file) => ({
      ...(await loadBook(file, "book.cbz")),
      privateCopy: true,
    }),
    saveWindow: {
      pick,
      write: (_, blob) => Promise.resolve(void written.push(blob)),
    },
    drafts: draftStore,
    autosaveDelayMs: 0,
    ...(options.openCbz && { openCbz: options.openCbz }),
  });
  await store.getState().open(comic() as File);
  // The draft lookup is done once the fingerprint is known.
  await vi.waitFor(() => expect(store.getState().fingerprint).not.toBeNull());
  const get = store.getState;
  return {
    store,
    get,
    pick,
    written,
    drafts,
    move: (key: string, to: number) =>
      dropStripItem(store, beginStripDrag(store, key)!, to),
    files: () => get().walkthrough!.views.map((v) => v.pages.join("+")),
    addCell: () => {
      const { walkthrough, selectedView } = get();
      const old = walkthrough!.views[selectedView]!;
      const views = walkthrough!.views.with(selectedView, {
        ...old,
        cells: [...old.cells, rect(0, 0, 9, 9)],
      });
      get().applyEdit({
        walkthrough: { ...walkthrough!, views },
        removedCells: 0,
        droppedSettings: 0,
      });
    },
  };
}

/** What a saved file holds: page widths in file order, and in view order. */
async function contents(blob: Blob) {
  const book = await loadBook(blob, "saved.cbz");
  const width = (path: string) => book.sizes.get(path)!.width;
  const result = {
    source: book.walkthroughSource,
    names: book.pages.map((p) => p.path),
    pages: book.pages.map((p) => width(p.path)),
    views: book.walkthrough.views.map((v) => v.pages.map(width)),
    cells: book.walkthrough.views.map((v) => v.cells.length),
  };
  await book.cbz.close();
  return result;
}

/** Moving its second page first gives the pages the names 1.png and 2.jpg. */
const twoPages = () =>
  makeZip([
    { path: "1.jpg", data: pngHeader(101, 200) },
    { path: "2.png", data: pngHeader(102, 200) },
  ]);

/** A stored draft with a page, 2.jpg, that no archive has. */
async function draftWithMissingFile(): Promise<Draft> {
  const t = await setup();
  const doc = t.get().walkthrough!;
  t.get().applyEdit({
    walkthrough: {
      ...doc,
      pages: [...doc.pages, { file: "2.jpg", width: 1, height: 1 }],
      views: [...doc.views, { pages: ["2.jpg"], cells: [rect(0, 0, 9, 9)] }],
    },
    removedCells: 0,
    droppedSettings: 0,
  });
  await draftStored(t.store, t.drafts);
  return t.drafts.get(t.get().fingerprint!)!;
}

describe("saving a new page order", () => {
  it("saves the pages, views and cells in the new order", async () => {
    const t = await setup();
    t.get().selectView(2);
    t.addCell();
    t.move("view:0:3.png", 0);
    await t.get().save();
    expect(await contents(t.written[0]!)).toEqual({
      source: "archive",
      names: ["1.png", "2.png", "3.png"],
      pages: [103, 101, 102],
      views: [[103], [101], [102]],
      cells: [1, 0, 0],
    });
  });

  it("goes on with the saved copy", async () => {
    const t = await setup();
    const before = t.get().book!;
    const close = vi.spyOn(before.cbz, "close");
    t.move("view:0:3.png", 0);
    await t.get().save();
    const s = t.get();
    expect(s.book).not.toBe(before);
    expect(close).toHaveBeenCalled();
    expect(s).toMatchObject({
      edited: false,
      saving: false,
      error: null,
      pageOrder: null,
      fileName: "saved.cbz",
    });
    expect(t.files()).toEqual(["1.png", "2.png", "3.png"]);
    expect(s.book!.sizes.get("1.png")!.width).toBe(103);
    expect(s.fingerprint).toBe(
      await (await openWritableCbz(t.written[0]!)).fingerprint(),
    );

    // Saving again writes to the same file without asking, renaming nothing.
    t.addCell();
    await t.get().save();
    expect(t.pick).toHaveBeenCalledTimes(1);
    expect(t.get().book).toBe(s.book);
    expect((await contents(t.written[1]!)).pages).toEqual([103, 101, 102]);
  });

  it("can undo the move after saving, and save that", async () => {
    const t = await setup();
    t.move("view:0:3.png", 0);
    await t.get().save();
    t.get().undo();
    expect(t.files()).toEqual(["2.png", "3.png", "1.png"]);
    expect(t.get().edited).toBe(true);
    await t.get().save();
    expect(await contents(t.written[1]!)).toMatchObject({
      pages: [101, 102, 103],
      views: [[101], [102], [103]],
    });
    t.get().redo();
    await t.get().save();
    expect(await contents(t.written[2]!)).toMatchObject({
      pages: [103, 101, 102],
      views: [[103], [101], [102]],
    });
  });

  it("keeps an edit made while the saved copy opens, with its draft", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const t = await setup({
      openCbz: async (blob) => {
        await held;
        return openWritableCbz(blob);
      },
    });
    t.move("view:0:3.png", 0);
    const saving = t.get().save();
    await vi.waitFor(() => expect(t.get().edited).toBe(false));
    t.addCell();
    release();
    await saving;
    await draftStored(t.store, t.drafts);
    expect(t.get().edited).toBe(true);
    // The selection followed the first page, which is now second.
    expect(t.files()).toEqual(["1.png", "2.png", "3.png"]);
    expect(t.get().walkthrough!.views[1]!.cells).toHaveLength(1);
    expect([...t.drafts.keys()]).toEqual([t.get().fingerprint]);
    expect([...t.drafts.values()][0]!.walkthrough).toBe(t.get().walkthrough);
  });

  it("leaves no draft behind", async () => {
    const t = await setup();
    t.move("view:0:3.png", 0);
    await draftStored(t.store, t.drafts);
    await t.get().save();
    await vi.waitFor(() => expect(t.drafts.size).toBe(0));
  });

  it("moves an undecided draft to the saved copy", async () => {
    const first = await setup();
    first.addCell();
    await draftStored(first.store, first.drafts);
    const t = await setup({ drafts: first.drafts });
    expect(t.get().pendingDraft).not.toBeNull();
    t.move("view:0:3.png", 0);
    await t.get().save();
    await vi.waitFor(() =>
      expect([...t.drafts.keys()]).toEqual([t.get().fingerprint]),
    );

    // The draft still has the pages in their first order.
    t.get().restoreDraft();
    await t.get().save();
    expect(await contents(t.written[1]!)).toMatchObject({
      pages: [101, 102, 103],
      views: [[101], [102], [103]],
      cells: [1, 0, 0],
    });
  });

  it("keeps the old book if the saved copy can't be opened", async () => {
    const t = await setup({ openCbz: () => Promise.reject(new Error("no")) });
    const book = t.get().book;
    t.move("view:0:3.png", 0);
    await t.get().save();
    expect(t.get()).toMatchObject({
      edited: false,
      saving: false,
      error: null,
    });
    expect(t.get().book).toBe(book);
    t.addCell();
    await t.get().save();
    expect((await contents(t.written[1]!)).pages).toEqual([103, 101, 102]);
  });

  it("changes nothing when the save window is cancelled", async () => {
    const t = await setup();
    const book = t.get().book;
    t.move("view:0:3.png", 0);
    t.pick.mockResolvedValueOnce({ kind: "cancelled" });
    await t.get().save();
    expect(t.get().book).toBe(book);
    expect(t.get()).toMatchObject({ edited: true, saving: false });
    expect(t.get().pageOrder).toEqual(["3.png", "1.png", "2.png"]);
  });

  it("keeps the identity of each view", async () => {
    const t = await setup();
    t.move("view:0:3.png", 0);
    const before = t.get().walkthrough!.views;
    await t.get().save();
    const after = t.get().walkthrough!.views;
    expect(after[0]).not.toBe(before[0]);
    expect(after.map(viewIdentity)).toEqual(before.map(viewIdentity));
    expect(viewIdentity(after[0])).toBe(viewIdentity(before[0]));
    expect(viewIdentity(after[0])).not.toBe(viewIdentity(after[1]));
  });

  it("gives no page the name of a missing file in an undecided draft", async () => {
    const draft = await draftWithMissingFile();
    const store = createEditorStore({
      loadBook: (file) => loadBook(file, "book.cbz"),
      download: () => {},
      drafts: {
        available: true,
        get: () => Promise.resolve(draft),
        put: () => Promise.resolve(),
        delete: () => Promise.resolve(),
      },
    });
    await store.getState().open(twoPages() as File);
    await vi.waitFor(() =>
      expect(store.getState().pendingDraft).not.toBeNull(),
    );
    dropStripItem(store, beginStripDrag(store, "view:0:2.png")!, 0);
    await store.getState().save();
    const s = store.getState();
    expect(s.book!.pages.map((p) => p.path)).toEqual(["001.png", "002.jpg"]);
    expect(s.pendingDraft!.walkthrough.pages.map((p) => p.file)).toContain(
      "2.jpg",
    );
  });

  it("keeps the old book if a draft found during the save has a new name", async () => {
    const draft = await draftWithMissingFile();
    let find = () => {};
    const found = new Promise<void>((r) => (find = r));
    const written: Blob[] = [];
    const store = createEditorStore({
      loadBook: async (file) => ({
        ...(await loadBook(file, "book.cbz")),
        privateCopy: true,
      }),
      saveWindow: {
        // The pages have their new names by now, chosen without the draft.
        pick: async () => {
          find();
          await vi.waitFor(() =>
            expect(store.getState().pendingDraft).not.toBeNull(),
          );
          return {
            kind: "picked",
            target: { name: "saved.cbz" } as SaveTarget,
          };
        },
        write: (_, blob) => Promise.resolve(void written.push(blob)),
      },
      drafts: {
        available: true,
        get: () => found.then(() => draft),
        put: () => Promise.resolve(),
        delete: () => Promise.resolve(),
      },
    });
    await store.getState().open(twoPages() as File);
    const { book } = store.getState();
    dropStripItem(store, beginStripDrag(store, "view:0:2.png")!, 0);
    await store.getState().save();
    expect(await contents(written[0]!)).toMatchObject({
      names: ["1.png", "2.jpg"],
      pages: [102, 101],
    });
    const s = store.getState();
    expect(s).toMatchObject({ edited: false, saving: false, error: null });
    expect(s.book).toBe(book);
    expect(s.pendingDraft).toBe(draft);
  });

  it("warns when an import was exported before the pages moved", async () => {
    const t = await setup();
    t.pick.mockResolvedValueOnce({
      kind: "picked",
      target: { name: "walkthrough.json" } as SaveTarget,
    });
    await t.get().exportJson();
    const old = await t.written[0]!.text();
    const hashPage = vi.spyOn(t.get().book!.cbz, "hashPage");
    t.get().importJson(old);
    // The warning would come once every page is compared.
    await vi.waitFor(() => expect(hashPage).toHaveResolvedTimes(3));
    expect(t.get().notices).toEqual([]);

    t.move("view:0:3.png", 0);
    await t.get().save();
    t.get().importJson(old);
    await vi.waitFor(() =>
      expect(t.get().notices.map((n) => n.text)).toContainEqual(
        expect.stringMatching(/^3 pages are not the same/),
      ),
    );
  });
});
