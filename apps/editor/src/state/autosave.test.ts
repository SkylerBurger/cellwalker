import type { WritableCbz } from "@panelwalker/cbz";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openDraftStore,
  unavailableDraftStore,
  type Draft,
  type DraftStore,
} from "../autosave/draft-store.js";
import type { LoadedBook } from "../book/load-book.js";
import { createWalkthrough } from "../model/index.js";
import { createEditorStore } from "./editor-store.js";

function book(name: string, fingerprint: string | Error): LoadedBook {
  return {
    cbz: {
      pages: [],
      close: vi.fn(() => Promise.resolve()),
      fingerprint: () =>
        fingerprint instanceof Error
          ? Promise.reject(fingerprint)
          : Promise.resolve(fingerprint),
      writeWalkthrough: vi.fn(() => Promise.resolve(new Blob())),
    } as unknown as WritableCbz,
    fileName: name,
    file: new Blob(),
    pages: [],
    sizes: new Map(),
    walkthrough: createWalkthrough([
      { file: "1.png", width: 100, height: 200 },
      { file: "2.png", width: 100, height: 200 },
    ]),
    walkthroughSource: "new",
    notices: [],
  };
}

const file = (name: string) => ({ name }) as File;
const realSetTimeout = globalThis.setTimeout;
/** Moves the fake clock, then lets fake-indexeddb (real timers) finish. */
async function tick(ms: number) {
  vi.advanceTimersByTime(ms);
  await new Promise((resolve) => realSetTimeout(resolve, 25));
}
const flush = () => tick(0);

function setup(books: Record<string, LoadedBook>, drafts: DraftStore) {
  const store = createEditorStore({
    loadBook: (f) => Promise.resolve(books[f.name]!),
    download: vi.fn(),
    drafts,
    now: () => 1234,
  });
  return store;
}

async function openBook(
  store: ReturnType<typeof setup>,
  name: string,
): Promise<void> {
  await store.getState().open(file(name));
  await flush();
}

/** Applies a one-view-removing edit so the walkthrough changes. */
function edit(store: ReturnType<typeof setup>, keep: number) {
  const w = store.getState().walkthrough!;
  store.getState().applyEdit({
    walkthrough: { ...w, views: w.views.slice(0, keep) },
  } as never);
}

let drafts: DraftStore;

beforeEach(async () => {
  drafts = await openDraftStore(new IDBFactory());
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => vi.useRealTimers());

describe("autosave", () => {
  it("coalesces several edits into one put after the delay", async () => {
    const put = vi.spyOn(drafts, "put");
    const a = book("a.cbz", "fp-a");
    const store = setup({ "a.cbz": a }, drafts);
    await openBook(store, "a.cbz");
    expect(store.getState().fingerprint).toBe("fp-a");

    edit(store, 2);
    await tick(500);
    edit(store, 1);
    await tick(900);
    expect(put).not.toHaveBeenCalled();
    await tick(200);
    expect(put).toHaveBeenCalledTimes(1);
    const saved = await drafts.get("fp-a");
    expect(saved?.fileName).toBe("a.cbz");
    expect(saved?.savedAt).toBe(1234);
    expect(saved?.walkthrough).toEqual(store.getState().walkthrough);
  });

  it("schedules a write after an undo", async () => {
    const put = vi.spyOn(drafts, "put");
    const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
    await openBook(store, "a.cbz");
    edit(store, 1);
    await tick(1100);
    expect(put).toHaveBeenCalledTimes(1);
    store.getState().undo();
    await tick(500);
    expect(put).toHaveBeenCalledTimes(1);
    await tick(600);
    expect(put).toHaveBeenCalledTimes(2);
    const saved = await drafts.get("fp-a");
    expect(saved?.walkthrough.views).toHaveLength(2);
  });

  it("does not write an unedited book", async () => {
    const put = vi.spyOn(drafts, "put");
    const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
    await openBook(store, "a.cbz");
    await tick(5000);
    expect(put).not.toHaveBeenCalled();
  });

  describe("with a stored draft", () => {
    let draft: Draft;
    beforeEach(async () => {
      const w = book("a.cbz", "x").walkthrough;
      draft = {
        walkthrough: { ...w, views: w.views.slice(0, 1) },
        fileName: "a.cbz",
        savedAt: 99,
      };
      await drafts.put("fp-a", draft);
    });

    it("sets pendingDraft and pauses autosave until a choice", async () => {
      const put = vi.spyOn(drafts, "put");
      const a = book("a.cbz", "fp-a");
      const store = setup({ "a.cbz": a }, drafts);
      await openBook(store, "a.cbz");
      expect(store.getState().pendingDraft).toEqual(draft);
      // The file's own walkthrough is still shown.
      expect(store.getState().walkthrough?.views).toHaveLength(2);

      edit(store, 1);
      await tick(5000);
      expect(put).not.toHaveBeenCalled();
      expect(await drafts.get("fp-a")).toEqual(draft);
    });

    it("restores the draft as an edited working copy", async () => {
      const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
      await openBook(store, "a.cbz");
      store.getState().restoreDraft();
      const s = store.getState();
      expect(s.pendingDraft).toBeNull();
      expect(s.edited).toBe(true);
      expect(s.walkthrough?.views).toHaveLength(1);
      expect(s.selectedView).toBe(0);
    });

    it("resets undo history when restoring", async () => {
      const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
      await openBook(store, "a.cbz");
      edit(store, 1);
      store.getState().undo();
      expect(store.getState().future).toHaveLength(1);
      store.getState().openPreview();
      store.getState().restoreDraft();
      expect(store.getState().previewOpen).toBe(false);
      expect(store.getState().past).toEqual([]);
      expect(store.getState().future).toEqual([]);
    });

    it("discards the draft", async () => {
      const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
      await openBook(store, "a.cbz");
      store.getState().discardDraft();
      await flush();
      expect(store.getState().pendingDraft).toBeNull();
      expect(store.getState().edited).toBe(false);
      expect(await drafts.get("fp-a")).toBeUndefined();
    });

    it("ignores and removes a draft equal to the working copy", async () => {
      const a = book("a.cbz", "fp-a");
      await drafts.put("fp-a", {
        walkthrough: a.walkthrough,
        fileName: "a.cbz",
        savedAt: 1,
      });
      const store = setup({ "a.cbz": a }, drafts);
      await openBook(store, "a.cbz");
      expect(store.getState().pendingDraft).toBeNull();
      expect(await drafts.get("fp-a")).toBeUndefined();
    });
  });

  it("deletes the draft after a successful save", async () => {
    const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
    await openBook(store, "a.cbz");
    edit(store, 1);
    await tick(1100);
    expect(await drafts.get("fp-a")).toBeDefined();

    edit(store, 1);
    await store.getState().save();
    await tick(5000);
    expect(store.getState().edited).toBe(false);
    expect(await drafts.get("fp-a")).toBeUndefined();
  });

  it("never writes under the old fingerprint after switching books", async () => {
    const put = vi.spyOn(drafts, "put");
    const store = setup(
      { "a.cbz": book("a.cbz", "fp-a"), "b.cbz": book("b.cbz", "fp-b") },
      drafts,
    );
    await openBook(store, "a.cbz");
    edit(store, 1);
    await tick(400);
    await openBook(store, "b.cbz");
    await tick(5000);
    expect(put).not.toHaveBeenCalled();
    expect(await drafts.get("fp-a")).toBeUndefined();

    edit(store, 1);
    await tick(1100);
    expect(put.mock.calls.map((c) => c[0])).toEqual(["fp-b"]);
  });

  it("shows one notice and carries on when the store is unavailable", async () => {
    const store = setup(
      { "a.cbz": book("a.cbz", "fp-a") },
      unavailableDraftStore,
    );
    await openBook(store, "a.cbz");
    edit(store, 1);
    await tick(5000);
    const texts = store.getState().notices.map((n) => n.text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Autosave is unavailable: /);
    expect(store.getState().status).toBe("ready");
    expect(store.getState().edited).toBe(true);
  });

  it("shows one notice when the fingerprint fails", async () => {
    const store = setup({ "a.cbz": book("a.cbz", new Error("boom")) }, drafts);
    await openBook(store, "a.cbz");
    edit(store, 1);
    await tick(5000);
    expect(store.getState().notices.map((n) => n.text)).toEqual([
      "Autosave is unavailable: boom",
    ]);
  });

  it("shows one notice when writing fails, however often it fails", async () => {
    const failing: DraftStore = {
      ...drafts,
      put: () => Promise.reject(new Error("quota")),
    };
    const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, failing);
    await openBook(store, "a.cbz");
    edit(store, 1);
    await tick(1100);
    store.getState().importJson("not json");
    const w = store.getState().walkthrough!;
    store.getState().applyEdit({ walkthrough: { ...w, views: [] } } as never);
    await tick(1100);
    expect(
      store.getState().notices.filter((n) => /quota/.test(n.text)),
    ).toHaveLength(1);
  });

  it("does not delete an undecided draft when saving", async () => {
    const stored: Draft = {
      walkthrough: book("a.cbz", "x").walkthrough,
      fileName: "a.cbz",
      savedAt: 99,
    };
    stored.walkthrough = { ...stored.walkthrough, views: [] };
    await drafts.put("fp-a", stored);
    const del = vi.spyOn(drafts, "delete");
    const put = vi.spyOn(drafts, "put");
    const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
    await openBook(store, "a.cbz");
    expect(store.getState().pendingDraft).toEqual(stored);
    await store.getState().save();
    await tick(5000);
    expect(del).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(store.getState().pendingDraft).toEqual(stored);
    expect(await drafts.get("fp-a")).toEqual(stored);
  });

  it("autosaves an import made while the restore banner is up", async () => {
    const w = book("a.cbz", "x").walkthrough;
    await drafts.put("fp-a", {
      walkthrough: { ...w, views: w.views.slice(0, 1) },
      fileName: "a.cbz",
      savedAt: 99,
    });
    const put = vi.spyOn(drafts, "put");
    const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
    await openBook(store, "a.cbz");
    expect(store.getState().pendingDraft).not.toBeNull();

    const imported = JSON.stringify({
      ...store.getState().walkthrough,
      views: store.getState().walkthrough!.views.slice(1),
    });
    store.getState().importJson(imported);
    expect(store.getState().pendingDraft).toBeNull();
    await tick(1100);
    expect(put).toHaveBeenCalledTimes(1);
    const saved = await drafts.get("fp-a");
    expect(saved?.walkthrough).toEqual(store.getState().walkthrough);
  });

  it("drops a draft found after the book was saved, with no banner", async () => {
    const w = book("a.cbz", "x").walkthrough;
    await drafts.put("fp-a", {
      walkthrough: { ...w, views: w.views.slice(0, 1) },
      fileName: "a.cbz",
      savedAt: 99,
    });
    const a = book("a.cbz", "fp-a");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    a.cbz.fingerprint = () => gate.then(() => "fp-a");
    const store = setup({ "a.cbz": a }, drafts);
    await store.getState().open(file("a.cbz"));
    await store.getState().save();
    expect(store.getState().fingerprint).toBeNull();
    release();
    await flush();
    expect(store.getState().fingerprint).toBe("fp-a");
    expect(store.getState().pendingDraft).toBeNull();
    expect(await drafts.get("fp-a")).toBeUndefined();
  });

  describe("flush", () => {
    it("writes a pending draft immediately, once", async () => {
      const put = vi.spyOn(drafts, "put");
      const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
      await openBook(store, "a.cbz");
      edit(store, 1);
      await tick(100);
      expect(put).not.toHaveBeenCalled();
      store.getState().flushDraft();
      await tick(0);
      expect(put).toHaveBeenCalledTimes(1);
      await tick(5000);
      expect(put).toHaveBeenCalledTimes(1);
    });

    it("does nothing when nothing is pending", async () => {
      const put = vi.spyOn(drafts, "put");
      const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
      await openBook(store, "a.cbz");
      store.getState().flushDraft();
      await tick(0);
      expect(put).not.toHaveBeenCalled();
    });

    it("still skips the write while a draft is undecided", async () => {
      const w = book("a.cbz", "x").walkthrough;
      await drafts.put("fp-a", {
        walkthrough: { ...w, views: [] },
        fileName: "a.cbz",
        savedAt: 99,
      });
      const put = vi.spyOn(drafts, "put");
      const store = setup({ "a.cbz": book("a.cbz", "fp-a") }, drafts);
      await openBook(store, "a.cbz");
      edit(store, 1);
      store.getState().flushDraft();
      await tick(0);
      expect(put).not.toHaveBeenCalled();
    });

    it("does not write for a book that is no longer open", async () => {
      const put = vi.spyOn(drafts, "put");
      const store = setup(
        { "a.cbz": book("a.cbz", "fp-a"), "b.cbz": book("b.cbz", "fp-b") },
        drafts,
      );
      await openBook(store, "a.cbz");
      edit(store, 1);
      await openBook(store, "b.cbz");
      store.getState().flushDraft();
      await tick(0);
      expect(put).not.toHaveBeenCalled();
    });
  });
});

describe("the page order in a draft", () => {
  const pages = ["1.png", "2.png"].map((path, index) => ({
    path,
    index,
    mimeType: "image/png",
    uncompressedSize: 1,
  }));
  const reordered = ["2.png", "1.png"];

  it("is saved, found again and restored", async () => {
    const drafts = await openDraftStore(new IDBFactory());
    const books = { "a.cbz": { ...book("a.cbz", "fp-order"), pages } };
    const store = setup(books, drafts);
    await openBook(store, "a.cbz");
    // Only the order changes, not the walkthrough.
    const { applyEdit, walkthrough } = store.getState();
    applyEdit(
      { walkthrough: walkthrough!, removedCells: 0, droppedSettings: 0 },
      { pageOrder: reordered },
    );
    await tick(1000);
    expect((await drafts.get("fp-order"))?.pageOrder).toEqual(reordered);

    const again = setup(books, drafts);
    await openBook(again, "a.cbz");
    expect(again.getState().pendingDraft).not.toBeNull();
    again.getState().restoreDraft();
    expect(again.getState().pageOrder).toEqual(reordered);
  });

  it("is ignored if it does not list the book's pages", async () => {
    const drafts = await openDraftStore(new IDBFactory());
    const opened = { ...book("a.cbz", "fp-bad"), pages };
    await drafts.put("fp-bad", {
      walkthrough: { ...opened.walkthrough, views: [] },
      pageOrder: ["2.png", "9.png"],
      fileName: "a.cbz",
      savedAt: 1,
    });
    const store = setup({ "a.cbz": opened }, drafts);
    await openBook(store, "a.cbz");
    store.getState().restoreDraft();
    expect(store.getState().pageOrder).toBeNull();
  });
});
