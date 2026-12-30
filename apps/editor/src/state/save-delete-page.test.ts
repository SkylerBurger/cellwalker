import { CbzError, openWritableCbz, type WritableCbz } from "@panelwalker/cbz";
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
import { draftStored } from "./test-drafts.js";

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

  it("keeps the old book open if reading the image fails for now", async () => {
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

  it("goes on without undo of a page whose image is damaged", async () => {
    const stored = new Map<string, Draft>();
    const t = await setup({ drafts: memoryDrafts(stored) });
    const { book } = t.get();
    vi.spyOn(book!.cbz, "readPage").mockRejectedValue(
      new CbzError("corrupt-page", "damaged"),
    );
    t.addCell();
    t.remove("2.png");
    t.addCell();
    t.addCell();
    t.get().undo();
    await t.save();
    expect(t.get().book).not.toBe(book);
    expect(t.get().notices.map((n) => n.text)).toEqual([
      "The image of “2.png” could not be read, so deleting that page can’t be undone.",
    ]);
    // Only the edits after the delete are left, in both directions.
    expect(t.get().past).toHaveLength(1);
    expect(t.get().future).toHaveLength(1);
    t.get().redo();
    await draftStored(t.store, stored);

    // Work done since is found when the saved file is opened again.
    const later = await setup({
      file: t.written[0]!,
      drafts: memoryDrafts(stored),
    });
    await vi.waitFor(() => expect(later.get().pendingDraft).not.toBeNull());
    later.get().restoreDraft();
    expect(await later.save()).toMatchObject({
      names: ["1.png", "3.png"],
      cells: [3, 0],
    });
  });

  it("keeps the old book if a damaged page is back before the save ends", async () => {
    const original = await contents(comic());
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const t = await setup({
      openCbz: async (blob) => {
        await held;
        return openWritableCbz(blob);
      },
    });
    const { book } = t.get();
    vi.spyOn(book!.cbz, "readPage").mockRejectedValue(
      new CbzError("corrupt-page", "damaged"),
    );
    t.remove("2.png");
    const saving = t.get().save();
    await vi.waitFor(() => expect(t.get().edited).toBe(false));
    t.get().undo();
    release();
    await saving;
    expect(t.get().book).toBe(book);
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

describe("the ComicInfo.xml entry of a deleted page", () => {
  const info = (...keys: string[]) =>
    `<ComicInfo><PageCount>${keys.length}</PageCount><Pages>` +
    keys.map((key, i) => `<Page Image="${i}" Bookmark="${key}"/>`).join("") +
    "</Pages></ComicInfo>";
  const file = () =>
    makeZip([
      ...["1.png", "2.png", "3.png"].map((path, i) => ({
        path,
        data: pngHeader(101 + i, 200),
      })),
      { path: "ComicInfo.xml", data: info("one", "two", "three") },
    ]);
  /** The bookmarks in a saved file, in page order. */
  async function bookmarks(blob: Blob) {
    const cbz = await openWritableCbz(blob);
    const entries = await cbz.comicInfoEntries();
    const found = cbz.pages.map(
      ({ path }) => /Bookmark="(.*?)"/.exec(entries.get(path) ?? "")?.[1],
    );
    await cbz.close();
    return found;
  }

  it("comes back when the delete is undone after a save", async () => {
    const t = await setup({ file: await file() });
    t.remove("2.png");
    await t.save();
    expect(await bookmarks(t.written.at(-1)!)).toEqual(["one", "three"]);
    t.get().undo();
    await t.save();
    expect(await bookmarks(t.written.at(-1)!)).toEqual(["one", "two", "three"]);
  });

  it("follows a page that was also moved", async () => {
    const t = await setup({ file: await file() });
    t.move("view:0:3.png", 0);
    t.remove("1.png");
    await t.save();
    expect(await bookmarks(t.written.at(-1)!)).toEqual(["three", "two"]);
    t.get().undo();
    await t.save();
    expect(await bookmarks(t.written.at(-1)!)).toEqual(["three", "one", "two"]);
  });

  it("is kept in a draft", async () => {
    const drafts = await openDraftStore(new IDBFactory());
    const t = await setup({ file: await file(), drafts });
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
    await later.save();
    expect(await bookmarks(later.written.at(-1)!)).toEqual([
      "one",
      "two",
      "three",
    ]);
  });
});

describe("an import after a page was deleted and saved", () => {
  it("brings back a page that it lists but shows in no view", async () => {
    const t = await setup();
    const { walkthrough } = t.get();
    t.get().applyEdit({
      walkthrough: {
        ...walkthrough!,
        views: walkthrough!.views.filter((v) => v.pages[0] !== "2.png"),
      },
      removedCells: 0,
      droppedSettings: 0,
    });
    const json = JSON.stringify(t.get().walkthrough);
    const before = await t.save();
    t.remove("2.png");
    await t.save();
    t.get().importJson(json);
    expect(t.get().notices).toEqual([]);
    expect(await t.save()).toEqual(before);
  });
});

describe("drafts of a book with a deleted page", () => {
  it("keeps its name from a blank page inserted before the draft is restored", async () => {
    const stored = new Map<string, Draft>();
    const file = comic(["1.png", "1a.png", "2.png"]);
    const original = await contents(file);
    const t = await setup({ file, drafts: memoryDrafts(stored) });
    const { walkthrough } = t.get();
    // Neither listed nor shown, so only the draft's deleted pages name it.
    t.get().applyEdit({
      walkthrough: {
        ...walkthrough!,
        pages: walkthrough!.pages.filter((p) => p.file !== "1a.png"),
        views: walkthrough!.views.filter((v) => v.pages[0] !== "1a.png"),
      },
      removedCells: 0,
      droppedSettings: 0,
    });
    await t.save();
    t.remove("1a.png");
    await t.save();
    t.get().undo();
    await draftStored(t.store, stored);

    const later = await setup({
      file: t.written.at(-1)!,
      drafts: memoryDrafts(stored),
    });
    expect(later.get().pendingDraft).not.toBeNull();
    insertBlankPage(later.store, {
      color: "white",
      side: "after",
      size: "single",
    });
    expect([...later.get().blankPages.keys()]).not.toContain("1a.png");
    later.get().restoreDraft();
    expect((await later.save()).images).toEqual(original.images);
  });

  it("keeps an undecided draft's cells if a page it has is damaged", async () => {
    const stored = new Map<string, Draft>();
    const first = await setup({ drafts: memoryDrafts(stored) });
    first.addCell();
    await draftStored(first.store, stored);
    const t = await setup({ drafts: memoryDrafts(stored) });
    vi.spyOn(t.get().book!.cbz, "readPage").mockRejectedValue(
      new CbzError("corrupt-page", "damaged"),
    );
    t.remove("2.png");
    await t.save();
    t.get().restoreDraft();
    expect(await t.save()).toMatchObject({
      names: ["1.png", "3.png"],
      cells: [1, 0, 0],
    });
  });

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
    await draftStored(t.store, stored);
    expect(stored.size).toBe(1);
    expect([...stored.values()][0]!.deletedPages).toBeUndefined();
  });

  it("keeps the page for an undecided draft from before", async () => {
    const stored = new Map<string, Draft>();
    const first = await setup({ drafts: memoryDrafts(stored) });
    first.addCell();
    await draftStored(first.store, stored);
    const t = await setup({ drafts: memoryDrafts(stored) });
    expect(t.get().pendingDraft).not.toBeNull();
    t.remove("2.png");
    await t.save();
    await vi.waitFor(() =>
      expect([...stored.keys()]).toEqual([t.get().fingerprint]),
    );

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
