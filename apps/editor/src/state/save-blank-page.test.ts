import { openWritableCbz, type WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { Draft } from "../autosave/draft-store.js";
import { loadBook } from "../book/load-book.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { rect } from "../model/test-helpers.js";
import { insertBlankPage, type BlankPageChoice } from "./blank-page-actions.js";
import { createEditorStore } from "./editor-store.js";
import { beginStripDrag, dropStripItem } from "./strip-actions.js";
import { draftStored } from "./test-drafts.js";

const AFTER = { color: "white", side: "after", size: "single" } as const;

/** Pages 1, 2 and 3 are 101, 102 and 103 wide, so a page is known by its width. */
const comic = (names = ["1.png", "2.png", "3.png"]) =>
  makeZip(names.map((path, i) => ({ path, data: pngHeader(101 + i, 200) })));

async function setup(
  options: {
    file?: Blob;
    drafts?: Map<string, Draft>;
    openCbz?: (blob: Blob) => Promise<WritableCbz>;
  } = {},
) {
  const written: Blob[] = [];
  const drafts = options.drafts ?? new Map<string, Draft>();
  const store = createEditorStore({
    loadBook: (file) => loadBook(file, "book.cbz"),
    download: (blob) => void written.push(blob),
    drafts: {
      available: true,
      get: (key) => Promise.resolve(drafts.get(key)),
      put: (key, draft) => Promise.resolve(void drafts.set(key, draft)),
      delete: (key) => Promise.resolve(void drafts.delete(key)),
    },
    autosaveDelayMs: 0,
    ...(options.openCbz && { openCbz: options.openCbz }),
  });
  await store.getState().open((options.file ?? comic()) as File);
  // The draft lookup is done once the fingerprint is known.
  await vi.waitFor(() => expect(store.getState().fingerprint).not.toBeNull());
  const get = store.getState;
  return {
    store,
    get,
    written,
    drafts,
    insert: (choice: Partial<BlankPageChoice> = {}) =>
      insertBlankPage(store, { ...AFTER, ...choice }),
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

describe("saving a blank page", () => {
  it("adds it in place and keeps the pages, their names and cells", async () => {
    const original = await contents(comic());
    const t = await setup();
    t.get().selectView(1);
    t.addCell();
    t.insert();
    await t.get().save();
    const saved = await contents(t.written[0]!);
    expect(saved).toMatchObject({
      names: ["1.png", "2.png", "2a.png", "3.png"],
      views: [[101], [102], [102], [103]],
      cells: [0, 1, 0, 0],
      notices: [],
    });
    expect(saved.images.toSpliced(2, 1)).toEqual(original.images);
  });

  it("goes on with the saved copy, which has the page", async () => {
    const t = await setup();
    t.insert({ color: "black" });
    await draftStored(t.store, t.drafts);
    await t.get().save();
    await vi.waitFor(() => expect(t.drafts.size).toBe(0));
    const s = t.get();
    expect(s).toMatchObject({ edited: false, pageOrder: null, error: null });
    expect(s.book!.pages.map((p) => p.path)).toContain("1a.png");
    expect(s.book!.sizes.get("1a.png")).toEqual({ width: 101, height: 200 });
    expect(s.fingerprint).toBe(
      await (await openWritableCbz(t.written[0]!)).fingerprint(),
    );
    expect(t.drafts.size).toBe(0);
    await s.save();
    expect(t.get().book).toBe(s.book);
    expect((await contents(t.written[1]!)).names).toHaveLength(4);
  });

  it("leaves it out again when it is undone after saving, and redo adds it", async () => {
    const original = await contents(comic());
    const t = await setup();
    t.insert();
    await t.get().save();
    t.get().undo();
    expect(t.files()).toEqual(["1.png", "2.png", "3.png"]);
    await t.get().save();
    expect(await contents(t.written[1]!)).toEqual(original);

    t.get().redo();
    await t.get().save();
    expect(await contents(t.written[2]!)).toEqual(
      await contents(t.written[0]!),
    );
  });

  it("recovers a draft in which a saved page was undone", async () => {
    const t = await setup();
    t.insert();
    await t.get().save();
    t.get().undo();
    await draftStored(t.store, t.drafts);
    expect(t.drafts.size).toBe(1);

    const later = await setup({ file: t.written[0], drafts: t.drafts });
    expect(later.get().pendingDraft).not.toBeNull();
    later.get().restoreDraft();
    await later.get().save();
    expect((await contents(later.written[0]!)).names).toEqual([
      "1.png",
      "2.png",
      "3.png",
    ]);
  });

  it("renames pages if no name fits, and history follows", async () => {
    const t = await setup({ file: comic(["cover.png", "x1.png", "x2.png"]) });
    t.insert({ side: "before" });
    t.get().selectView(1);
    t.addCell();
    await t.get().save();
    expect(await contents(t.written[0]!)).toMatchObject({
      views: [[101], [101], [102], [103]],
      cells: [0, 1, 0, 0],
    });
    expect(t.files()).toEqual(t.get().book!.pages.map((p) => p.path));

    t.get().undo();
    t.get().undo();
    await t.get().save();
    expect(await contents(t.written[1]!)).toMatchObject({
      views: [[101], [102], [103]],
      cells: [0, 0, 0],
    });
  });

  it("works together with moving pages", async () => {
    const t = await setup();
    t.move("view:0:3.png", 0);
    t.get().selectView(0);
    t.insert({ size: "wide" });
    await t.get().save();
    expect((await contents(t.written[0]!)).views).toEqual([
      [103],
      [206],
      [101],
      [102],
    ]);
    t.get().undo();
    t.get().undo();
    await t.get().save();
    expect((await contents(t.written[1]!)).views).toEqual([
      [101],
      [102],
      [103],
    ]);
  });

  it("keeps a blank page inserted while the saved copy opens", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const t = await setup({
      openCbz: async (blob) => {
        await held;
        return openWritableCbz(blob);
      },
    });
    t.insert();
    const saving = t.get().save();
    await vi.waitFor(() => expect(t.get().edited).toBe(false));
    t.insert();
    release();
    await saving;
    expect(t.get().edited).toBe(true);
    await t.get().save();
    expect((await contents(t.written[1]!)).views).toEqual([
      [101],
      [101],
      [101],
      [102],
      [103],
    ]);
  });

  it("leaves the page out of an undecided draft from before", async () => {
    const first = await setup();
    first.addCell();
    await draftStored(first.store, first.drafts);
    const t = await setup({ drafts: first.drafts });
    expect(t.get().pendingDraft).not.toBeNull();
    t.insert();
    await t.get().save();
    await vi.waitFor(() =>
      expect([...t.drafts.keys()]).toEqual([t.get().fingerprint]),
    );
    t.get().restoreDraft();
    await t.get().save();
    expect(await contents(t.written[1]!)).toMatchObject({
      names: ["1.png", "2.png", "3.png"],
      cells: [1, 0, 0],
    });
  });

  it("keeps the draft's order when it is restored during a save", async () => {
    const first = await setup();
    first.move("view:0:3.png", 0);
    first.insert({ color: "black" });
    await draftStored(first.store, first.drafts);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const t = await setup({
      drafts: first.drafts,
      openCbz: async (blob) => {
        await held;
        return openWritableCbz(blob);
      },
    });
    t.insert({ side: "before" });
    const saving = t.get().save();
    await vi.waitFor(() => expect(t.get().edited).toBe(false));
    t.get().restoreDraft();
    release();
    await saving;
    expect(t.get().book!.pages).toHaveLength(4);
    expect(t.get().pageOrder).toEqual(first.get().pageOrder);
    await t.get().save();
    // The page of the draft is saved, the one from before it is left out.
    expect((await contents(t.written[1]!)).views).toEqual([
      [103],
      [101],
      [101],
      [102],
    ]);
  });

  it("does not use a name again after a draft is restored", async () => {
    const first = await setup();
    first.addCell();
    await draftStored(first.store, first.drafts);
    const t = await setup({ drafts: first.drafts });
    t.insert();
    t.get().restoreDraft();
    t.insert({ color: "black" });
    expect([...t.get().blankPages.keys()]).toEqual(["1a.png", "1b.png"]);
    expect(t.files()).toContain("1b.png");
  });

  it("drops an unsaved page when an import does not list it", async () => {
    const t = await setup();
    const json = JSON.stringify(t.get().walkthrough);
    t.insert();
    t.get().importJson(json);
    expect(t.get().pageOrder).toBeNull();
    await t.get().save();
    expect((await contents(t.written[0]!)).names).toEqual([
      "1.png",
      "2.png",
      "3.png",
    ]);
  });

  it.each([
    ["saved", true],
    ["unsaved", false],
  ])("brings back an undone %s page that an import shows", async (_, save) => {
    const t = await setup();
    t.insert();
    const json = JSON.stringify(t.get().walkthrough);
    if (save) await t.get().save();
    t.get().undo();
    t.get().importJson(json);
    expect(t.get().notices).toEqual([]);
    await t.get().save();
    expect(await contents(t.written.at(-1)!)).toMatchObject({
      names: ["1.png", "1a.png", "2.png", "3.png"],
      views: [[101], [101], [102], [103]],
      notices: [],
    });
  });
});
