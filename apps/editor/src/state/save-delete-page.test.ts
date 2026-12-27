import { openWritableCbz, type WritableCbz } from "@cellwalker/cbz";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import {
  openDraftStore,
  type Draft,
  type DraftStore,
} from "../autosave/draft-store.js";
import { loadBook } from "../book/load-book.js";
import { pageReader } from "../book/page-source.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { rect } from "../model/test-helpers.js";
import { insertBlankPage } from "./blank-page-actions.js";
import { deletePageFromBook } from "./delete-page-actions.js";
import { createEditorStore } from "./editor-store.js";
import { beginStripDrag, dropStripItem } from "./strip-actions.js";

const settle = () => new Promise((r) => setTimeout(r, 5));

/** Pages 1, 2 and 3 are 101, 102 and 103 wide, so a page is known by its width. */
const comic = (names = ["1.png", "2.png", "3.png"]) =>
  makeZip([
    ...names.map((path, i) => ({ path, data: pngHeader(101 + i, 200) })),
    { path: "ComicInfo.xml", data: "<ComicInfo/>" },
  ]);

function memoryDrafts(drafts: Map<string, Draft>): DraftStore {
  return {
    available: true,
    get: (key) => Promise.resolve(drafts.get(key)),
    put: (key, draft) => Promise.resolve(void drafts.set(key, draft)),
    delete: (key) => Promise.resolve(void drafts.delete(key)),
  };
}

async function setup(
  options: {
    file?: Blob;
    drafts?: DraftStore;
    openCbz?: (blob: Blob) => Promise<WritableCbz>;
  } = {},
) {
  const written: Blob[] = [];
  const store = createEditorStore({
    loadBook: (file) => loadBook(file, "book.cbz"),
    download: (blob) => void written.push(blob),
    drafts: options.drafts ?? memoryDrafts(new Map()),
    autosaveDelayMs: 0,
    ...(options.openCbz && { openCbz: options.openCbz }),
  });
  await store.getState().open((options.file ?? comic()) as File);
  await vi.waitFor(() => expect(store.getState().fingerprint).not.toBeNull());
  const get = store.getState;
  return {
    store,
    get,
    written,
    remove: (path: string) => deletePageFromBook(store, path),
    move: (key: string, to: number) =>
      dropStripItem(store, beginStripDrag(store, key)!, to),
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
    /** Saves and reads the file that was written. */
    save: async () => {
      await get().save();
      expect(get().error).toBeNull();
      return contents(written.at(-1)!);
    },
  };
}

/** What a saved file holds, opened anew. */
async function contents(blob: Blob) {
  const book = await loadBook(blob, "saved.cbz");
  const result = {
    names: book.pages.map((p) => p.path),
    views: book.walkthrough.views.map((v) =>
      v.pages.map((p) => book.sizes.get(p)?.width),
    ),
    cells: book.walkthrough.views.map((v) => v.cells.length),
    images: await Promise.all(book.pages.map((p) => book.cbz.hashPage(p.path))),
    notices: book.notices,
  };
  await book.cbz.close();
  return result;
}

describe("saving after a page was deleted", () => {
  it("leaves out that page and nothing else", async () => {
    const original = await contents(comic());
    const t = await setup();
    t.get().selectView(2);
    t.addCell();
    t.remove("2.png");
    const saved = await t.save();
    expect(saved).toEqual({
      names: ["1.png", "3.png"],
      views: [[101], [103]],
      cells: [0, 1],
      images: original.images.toSpliced(1, 1),
      notices: [],
    });
    expect(await t.written[0]!.text()).toContain("ComicInfo.xml");
    expect(t.get()).toMatchObject({ edited: false, pageOrder: null });
    expect(t.get().book!.pages).toHaveLength(2);
  });

  it("puts the same image and cells back when it is undone after saving", async () => {
    const t = await setup();
    t.get().selectView(1);
    t.addCell();
    const before = await t.save();
    t.remove("2.png");
    const after = await t.save();

    t.get().undo();
    expect(t.get().pageOrder).toEqual(["1.png", "2.png", "3.png"]);
    const { book } = t.get();
    const reader = pageReader(book!.cbz, () => t.get());
    expect(
      new Uint8Array(await (await reader.readPage("2.png")).arrayBuffer()),
    ).toEqual(new Uint8Array(pngHeader(102, 200)));
    expect(await t.save()).toEqual(before);

    t.get().redo();
    expect(await t.save()).toEqual(after);
    t.get().undo();
    expect(await t.save()).toEqual(before);
  });

  it("brings back pages deleted in several saves", async () => {
    const original = await contents(comic());
    const t = await setup();
    t.remove("1.png");
    await t.save();
    t.remove("3.png");
    await t.save();
    t.get().undo();
    t.get().undo();
    expect(await t.save()).toEqual(original);
  });

  it("follows renamed pages", async () => {
    const t = await setup();
    t.move("view:0:3.png", 0);
    t.remove("1.png");
    expect((await t.save()).views).toEqual([[103], [102]]);
    t.get().undo();
    expect((await t.save()).views).toEqual([[103], [101], [102]]);
    t.get().undo();
    expect((await t.save()).views).toEqual([[101], [102], [103]]);
  });

  it("deletes a blank page that an earlier session saved", async () => {
    const first = await setup();
    insertBlankPage(first.store, {
      color: "black",
      side: "after",
      size: "single",
    });
    const withBlank = await first.save();
    const t = await setup({ file: first.written[0]! });
    t.remove("1a.png");
    expect((await t.save()).names).toEqual(["1.png", "2.png", "3.png"]);
    t.get().undo();
    expect(await t.save()).toEqual(withBlank);
  });

  it("keeps the old book open if the image can't be read", async () => {
    const original = await contents(comic());
    const t = await setup();
    const { book } = t.get();
    vi.spyOn(book!.cbz, "readPage").mockRejectedValue(new Error("damaged"));
    t.remove("2.png");
    expect((await t.save()).names).toEqual(["1.png", "3.png"]);
    expect(t.get().book).toBe(book);
    t.get().undo();
    expect(await t.save()).toEqual(original);
  });

  it("can undo while the saved copy opens", async () => {
    const original = await contents(comic());
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const t = await setup({
      openCbz: async (blob) => {
        await held;
        return openWritableCbz(blob);
      },
    });
    t.remove("2.png");
    const saving = t.get().save();
    await vi.waitFor(() => expect(t.get().edited).toBe(false));
    t.get().undo();
    t.remove("3.png");
    release();
    await saving;
    expect(t.get().edited).toBe(true);
    expect((await t.save()).views).toEqual([[101], [102]]);
    t.get().undo();
    expect(await t.save()).toEqual(original);
  });

  it("does not lose an undone page when an import does not list it", async () => {
    const t = await setup();
    t.remove("2.png");
    await t.save();
    const without = JSON.stringify(t.get().walkthrough);
    t.get().undo();
    t.get().importJson(without);
    expect(await t.save()).toMatchObject({
      names: ["1.png", "2.png", "3.png"],
      views: [[101], [103]],
    });
  });

  it("brings the page back when an import uses it", async () => {
    const original = await contents(comic());
    const t = await setup();
    const full = JSON.stringify(t.get().walkthrough);
    t.remove("2.png");
    await t.save();
    t.get().importJson(full);
    expect(t.get().notices).toEqual([]);
    expect(await t.save()).toEqual(original);
  });
});

describe("drafts of a book with a deleted page", () => {
  it("has the image of a page that came back after a save", async () => {
    const original = await contents(comic());
    const drafts = await openDraftStore(new IDBFactory());
    const t = await setup({ drafts });
    t.remove("2.png");
    await t.save();
    t.get().undo();
    t.get().flushDraft();
    const fingerprint = t.get().fingerprint!;
    await vi.waitFor(async () =>
      expect(await drafts.get(fingerprint)).toBeDefined(),
    );

    const later = await setup({ file: t.written[0]!, drafts });
    await vi.waitFor(() => expect(later.get().pendingDraft).not.toBeNull());
    later.get().restoreDraft();
    expect(await later.save()).toEqual(original);
  });

  it("does not store an image that can't come back", async () => {
    const stored = new Map<string, Draft>();
    const t = await setup({ drafts: memoryDrafts(stored) });
    t.remove("2.png");
    await t.save();
    t.addCell();
    await settle();
    expect(stored.size).toBe(1);
    expect([...stored.values()][0]!.deletedPages).toBeUndefined();
  });

  it("keeps the page for an undecided draft from before", async () => {
    const stored = new Map<string, Draft>();
    const first = await setup({ drafts: memoryDrafts(stored) });
    first.addCell();
    await settle();
    const t = await setup({ drafts: memoryDrafts(stored) });
    expect(t.get().pendingDraft).not.toBeNull();
    t.remove("2.png");
    await t.save();
    await settle();

    // Decided only after the saved file is opened again.
    const later = await setup({
      file: t.written[0]!,
      drafts: memoryDrafts(stored),
    });
    for (const s of [t, later]) {
      s.get().restoreDraft();
      expect(await s.save()).toMatchObject({
        names: ["1.png", "2.png", "3.png"],
        views: [[101], [102], [103]],
        cells: [1, 0, 0],
      });
    }
  });
});
