import type { WritableCbz } from "@panelwalker/cbz";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { openDraftStore, type DraftStore } from "../autosave/draft-store.js";
import type { LoadedBook } from "../book/load-book.js";
import { makeDoc, page, view, wide } from "../model/test-helpers.js";
import { blankPageSizeOptions, insertBlankPage } from "./blank-page-actions.js";
import { createEditorStore } from "./editor-store.js";

const SIZES = [
  page("1.jpg", 100, 200),
  page("2.jpg", 110, 210),
  page("3.jpg", 120, 220),
  wide("4.jpg"),
];

async function openedStore(
  views: string[][] = [["1.jpg"], ["2.jpg", "3.jpg"], ["4.jpg"]],
  drafts?: DraftStore,
) {
  const book = {
    cbz: {
      close: vi.fn(() => Promise.resolve()),
      fingerprint: () => Promise.resolve("fp"),
    } as unknown as WritableCbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: SIZES.map(({ file }, index) => ({
      path: file,
      index,
      mimeType: "image/jpeg",
      uncompressedSize: 1,
    })),
    sizes: new Map(
      SIZES.map(({ file, width, height }) => [file, { width, height }]),
    ),
    walkthrough: makeDoc(
      SIZES,
      views.map((v) => view(v)),
    ),
    walkthroughSource: "archive",
    notices: [],
  } satisfies LoadedBook;
  const store = createEditorStore({
    loadBook: () => Promise.resolve(book),
    drafts,
    autosaveDelayMs: 0,
  });
  await store.getState().open({ name: "b.cbz" } as File);
  return store;
}

const views = (store: Awaited<ReturnType<typeof openedStore>>) =>
  store.getState().walkthrough!.views.map((v) => v.pages.join("+"));

describe("insertBlankPage", () => {
  it("inserts and selects a view after the selected spread, in one undo step", async () => {
    const store = await openedStore();
    store.getState().selectView(1);
    const before = store.getState().walkthrough;
    expect(
      insertBlankPage(store, { color: "black", side: "after", size: "single" }),
    ).toBe(2);

    const s = store.getState();
    expect(views(store)).toEqual(["1.jpg", "2.jpg+3.jpg", "3a.png", "4.jpg"]);
    expect(s.pageOrder).toEqual(["1.jpg", "2.jpg", "3.jpg", "3a.png", "4.jpg"]);
    expect(s.blankPages.get("3a.png")).toEqual({
      width: 120,
      height: 220,
      color: "black",
    });
    expect(s.selectedView).toBe(2);
    expect(s.edited).toBe(true);
    expect(s.past).toHaveLength(1);

    s.undo();
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().pageOrder).toBeNull();
    expect(store.getState().selectedView).toBe(1);
    store.getState().redo();
    expect(store.getState().walkthrough).toBe(s.walkthrough);
    expect(store.getState().pageOrder).toBe(s.pageOrder);
  });

  it("inserts before the first page, in the wide size", async () => {
    const store = await openedStore();
    insertBlankPage(store, { color: "white", side: "before", size: "wide" });
    expect(views(store)[0]).toBe("0.png");
    expect(store.getState().walkthrough!.pages.at(-1)).toEqual({
      file: "0.png",
      width: 300,
      height: 200,
    });
  });

  it("does not reuse the name of an undone blank page", async () => {
    const store = await openedStore();
    const choice = { color: "white", side: "after", size: "single" } as const;
    insertBlankPage(store, choice);
    store.getState().undo();
    insertBlankPage(store, { ...choice, color: "black" });
    expect(store.getState().blankPages.size).toBe(2);
    expect(views(store)[1]).toBe("1b.png");
  });

  it("does nothing without a view, a book or a known size", async () => {
    const store = await openedStore([]);
    const choice = { color: "white", side: "after", size: "single" } as const;
    expect(blankPageSizeOptions(store.getState(), "after")).toBeNull();
    expect(insertBlankPage(store, choice)).toBeNull();
    expect(store.getState().edited).toBe(false);
    const empty = createEditorStore({ loadBook: () => Promise.reject() });
    expect(insertBlankPage(empty, choice)).toBeNull();
  });
});

describe("a page order without a page of the comic", () => {
  it("is not accepted, even next to a blank page", async () => {
    const store = await openedStore();
    insertBlankPage(store, { color: "white", side: "after", size: "single" });
    const s = store.getState();
    s.applyEdit(
      { walkthrough: s.walkthrough!, removedCells: 0, droppedSettings: 0 },
      { pageOrder: s.pageOrder!.filter((file) => file !== "2.jpg") },
    );
    // Falls back to the archive's own order, which has every page.
    expect(store.getState().pageOrder).toBeNull();
  });
});

describe("a draft with a blank page", () => {
  it("brings the page back, with its place, color and size", async () => {
    const drafts = await openDraftStore(new IDBFactory());
    const first = await openedStore(undefined, drafts);
    await vi.waitFor(() => expect(first.getState().fingerprint).toBe("fp"));
    insertBlankPage(first, { color: "black", side: "after", size: "single" });
    first.getState().flushDraft();
    await vi.waitFor(async () => expect(await drafts.get("fp")).toBeDefined());

    const second = await openedStore(undefined, drafts);
    await vi.waitFor(() =>
      expect(second.getState().pendingDraft).not.toBeNull(),
    );
    second.getState().restoreDraft();
    const [was, now] = [first.getState(), second.getState()];
    expect(now.pageOrder).toEqual(was.pageOrder);
    expect(now.walkthrough).toEqual(was.walkthrough);
    expect([...now.blankPages]).toEqual([...was.blankPages]);
    expect(now.blankPages.get("1a.png")?.color).toBe("black");
  });
});
