import type { WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { Draft, DraftStore } from "../autosave/draft-store.js";
import type { LoadedBook } from "../book/load-book.js";
import type { PickSaveResult, SaveTarget } from "../book/save-file.js";
import { createWalkthrough } from "../model/index.js";
import { createEditorStore } from "./editor-store.js";

const target = (name: string) => ({ name }) as SaveTarget;
const picked = (name: string): PickSaveResult => ({
  kind: "picked",
  target: target(name),
});
const settle = () => new Promise((r) => setTimeout(r, 0));

function fakeBook(name: string, overrides: Partial<LoadedBook> = {}) {
  const writeWalkthrough = vi.fn(() => Promise.resolve(new Blob([name])));
  const book: LoadedBook = {
    cbz: {
      close: () => Promise.resolve(),
      fingerprint: () => Promise.resolve(`fp-${name}`),
      writeWalkthrough,
    } as unknown as WritableCbz,
    file: new Blob(),
    privateCopy: true,
    fileName: name,
    pages: [],
    sizes: new Map(),
    walkthrough: createWalkthrough([{ file: "1.png", width: 1, height: 1 }]),
    walkthroughSource: "new",
    notices: [],
    ...overrides,
  };
  return { book, writeWalkthrough };
}

async function setup(overrides: Partial<LoadedBook> = {}) {
  const { book, writeWalkthrough } = fakeBook("book.cbz", overrides);
  const other = fakeBook("other.cbz").book;
  const pick = vi.fn<() => Promise<PickSaveResult>>(() =>
    Promise.resolve(picked("new.cbz")),
  );
  const write = vi.fn<(target: SaveTarget, blob: Blob) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const download = vi.fn();
  const saved = new Map<string, Draft>();
  const drafts = {
    available: true,
    get: (key: string) => Promise.resolve(saved.get(key)),
    put: (key: string, draft: Draft) => {
      saved.set(key, draft);
      return Promise.resolve();
    },
    delete: (key: string) => {
      saved.delete(key);
      return Promise.resolve();
    },
  } as unknown as DraftStore;
  const load = vi.fn((f: File) =>
    Promise.resolve(f.name === "other.cbz" ? other : book),
  );
  const store = createEditorStore({
    loadBook: load,
    saveWindow: { pick, write },
    download,
    drafts,
    autosaveDelayMs: 0,
  });
  await store.getState().open({ name: "book.cbz" } as File);
  await settle();
  /** Makes an edit and waits until its draft is stored. */
  const edit = async () => {
    const walkthrough = { ...store.getState().walkthrough! };
    store
      .getState()
      .applyEdit({ walkthrough, removedCells: 0, droppedSettings: 0 });
    await settle();
    await settle();
  };
  const names = () => write.mock.calls.map(([t]) => t.name);
  return {
    store,
    book,
    other,
    load,
    writeWalkthrough,
    pick,
    write,
    names,
    download,
    saved,
    edit,
  };
}

describe("save through the save window", () => {
  it("asks on the first save, then writes to the same file", async () => {
    const t = await setup();
    await t.edit();
    expect(t.saved.size).toBe(1);
    await t.store.getState().save();
    expect(t.pick).toHaveBeenCalledWith("book.cbz", expect.anything());
    expect(t.store.getState().fileName).toBe("new.cbz");
    expect(t.store.getState().edited).toBe(false);
    // The same comic is still open, so the canvas and thumbnails don't reset.
    expect(t.store.getState().book).toBe(t.book);
    await settle();
    expect(t.saved.size).toBe(0);

    await t.edit();
    expect([...t.saved.values()][0]!.fileName).toBe("new.cbz");
    await t.store.getState().save();
    expect(t.pick).toHaveBeenCalledTimes(1);
    expect(t.names()).toEqual(["new.cbz", "new.cbz"]);
    expect(t.download).not.toHaveBeenCalled();
  });

  it("builds the CBZ before the window opens", async () => {
    const t = await setup();
    let finish!: (blob: Blob) => void;
    t.writeWalkthrough.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const saving = t.store.getState().save();
    await settle();
    expect(t.pick).not.toHaveBeenCalled();
    finish(new Blob());
    await saving;
    expect(t.pick).toHaveBeenCalledTimes(1);
  });

  it("never opens the window when the CBZ cannot be built", async () => {
    const t = await setup();
    t.writeWalkthrough.mockRejectedValueOnce(new Error("no"));
    await t.store.getState().save();
    expect(t.pick).not.toHaveBeenCalled();
    expect(t.store.getState().error).toMatch(/could not be saved/);
  });

  it("Save as asks again, suggesting the current name", async () => {
    const t = await setup();
    await t.store.getState().save();
    t.pick.mockResolvedValueOnce(picked("third.cbz"));
    await t.store.getState().saveAs();
    expect(t.pick).toHaveBeenLastCalledWith("new.cbz", expect.anything());
    await t.store.getState().save();
    expect(t.names()).toEqual(["new.cbz", "third.cbz", "third.cbz"]);
    expect(t.store.getState().fileName).toBe("third.cbz");
  });

  it("changes nothing when the window is cancelled", async () => {
    const t = await setup();
    await t.edit();
    t.pick.mockResolvedValueOnce({ kind: "cancelled" });
    await t.store.getState().save();
    await settle();
    expect(t.write).not.toHaveBeenCalled();
    expect(t.store.getState()).toMatchObject({
      edited: true,
      saving: false,
      error: null,
      fileName: "book.cbz",
      notices: [],
    });
    expect(t.saved.size).toBe(1);
  });

  it("stays unsaved until the file is fully written", async () => {
    const t = await setup();
    await t.edit();
    let finish!: () => void;
    t.write.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const saving = t.store.getState().save();
    await settle();
    expect(t.write).toHaveBeenCalled();
    expect(t.store.getState()).toMatchObject({ edited: true, saving: true });
    expect(t.saved.size).toBe(1);
    finish();
    await saving;
    expect(t.store.getState()).toMatchObject({ edited: false, saving: false });
  });

  it("warns after a failed write, keeps the draft, and retries in place", async () => {
    const t = await setup();
    await t.edit();
    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().save();
    await settle();
    expect(t.store.getState()).toMatchObject({
      edited: true,
      fileName: "book.cbz",
    });
    expect(t.store.getState().error).toMatch(/"new.cbz".*may now be empty/);
    expect(t.saved.size).toBe(1);

    await t.store.getState().save();
    expect(t.pick).toHaveBeenCalledTimes(1);
    expect(t.names()).toEqual(["new.cbz", "new.cbz"]);
    expect(t.store.getState()).toMatchObject({
      edited: false,
      error: null,
      fileName: "new.cbz",
    });
  });

  it("counts as unsaved after a failed write, even without edits", async () => {
    const t = await setup();
    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().save();
    expect(t.store.getState().edited).toBe(true);
  });

  it("asks again after the chosen file was moved", async () => {
    const t = await setup();
    await t.store.getState().save();
    t.write.mockRejectedValueOnce(new DOMException("gone", "NotFoundError"));
    await t.store.getState().save();
    expect(t.store.getState().error).toMatch(/could not be saved/);
    await t.store.getState().save();
    expect(t.pick).toHaveBeenCalledTimes(2);
  });

  it("keeps the built CBZ when the browser wants another click", async () => {
    const t = await setup();
    t.pick.mockResolvedValueOnce({ kind: "needs-click" });
    await t.store.getState().save();
    expect(t.store.getState().notices.map((n) => n.text)).toEqual([
      expect.stringMatching(/Click Save again/),
    ]);
    expect(t.store.getState()).toMatchObject({ saving: false, error: null });

    await t.store.getState().save();
    expect(t.writeWalkthrough).toHaveBeenCalledTimes(1);
    expect(t.store.getState().notices).toEqual([]);
    expect(t.names()).toEqual(["new.cbz"]);
  });

  it("rebuilds the CBZ if it was edited before that click", async () => {
    const t = await setup();
    t.pick.mockResolvedValueOnce({ kind: "needs-click" });
    await t.store.getState().save();
    await t.edit();
    await t.store.getState().save();
    expect(t.writeWalkthrough).toHaveBeenCalledTimes(2);
    expect(t.store.getState().edited).toBe(false);
  });

  it("asks on the click after an expired Save as, despite a known file", async () => {
    const t = await setup();
    await t.store.getState().save();
    t.pick.mockResolvedValueOnce({ kind: "needs-click" });
    await t.store.getState().saveAs();
    t.pick.mockResolvedValueOnce(picked("third.cbz"));
    await t.store.getState().save();
    expect(t.names()).toEqual(["new.cbz", "third.cbz"]);
  });

  it("does not ask about a book that was replaced while building", async () => {
    const t = await setup();
    let finish!: (blob: Blob) => void;
    t.writeWalkthrough.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const saving = t.store.getState().save();
    await t.store.getState().open({ name: "other.cbz" } as File);
    finish(new Blob());
    await saving;
    expect(t.pick).not.toHaveBeenCalled();
    expect(t.store.getState().fileName).toBe("other.cbz");
  });

  it("reports a failed write even if another book is open by then", async () => {
    const t = await setup();
    let fail!: (error: Error) => void;
    t.write.mockReturnValueOnce(new Promise((_, r) => (fail = r)));
    const saving = t.store.getState().save();
    await settle();
    await t.store.getState().open({ name: "other.cbz" } as File);
    fail(new Error("disk full"));
    await saving;
    expect(t.store.getState().error).toMatch(/"new.cbz".*may now be empty\.$/);
    expect(t.store.getState().edited).toBe(false);
  });

  it("downloads a book that was not read from a private copy", async () => {
    const t = await setup({ privateCopy: undefined });
    await t.store.getState().save();
    await t.store.getState().exportJson();
    expect(t.pick).not.toHaveBeenCalled();
    expect(t.download.mock.calls.map((c) => c[1])).toEqual([
      "book.cbz",
      "walkthrough.json",
    ]);
  });
});

describe("when a save goes wrong", () => {
  const openOther = (t: Awaited<ReturnType<typeof setup>>) =>
    t.store.getState().open({ name: "other.cbz" } as File);

  it("counts files being written, also after another book opened", async () => {
    const t = await setup();
    let finish!: () => void;
    t.write.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const saving = t.store.getState().save();
    await settle();
    await openOther(t);
    expect(t.store.getState()).toMatchObject({
      edited: false,
      saving: false,
      writingFiles: 1,
    });
    finish();
    await saving;
    expect(t.store.getState().writingFiles).toBe(0);

    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().save();
    expect(t.store.getState().writingFiles).toBe(0);
  });

  it("downloads when the browser refuses to open the window", async () => {
    const t = await setup();
    await t.edit();
    t.pick.mockRejectedValue(new DOMException("no", "SecurityError"));
    await t.store.getState().save();
    await t.store.getState().exportJson();
    expect(t.download.mock.calls.map((c) => c[1])).toEqual([
      "book.cbz",
      "walkthrough.json",
    ]);
    expect(t.write).not.toHaveBeenCalled();
    expect(t.store.getState()).toMatchObject({ edited: false, error: null });
  });

  it("keeps the warning when a book that was loading opens", async () => {
    const t = await setup();
    let fail!: (error: Error) => void;
    t.write.mockReturnValueOnce(new Promise((_, r) => (fail = r)));
    const saving = t.store.getState().save();
    await settle();
    let load!: () => void;
    t.load.mockImplementationOnce(
      () => new Promise((r) => (load = () => r(t.other))),
    );
    const opening = openOther(t);
    fail(new Error("disk full"));
    await saving;
    expect(t.store.getState().status).toBe("loading");
    load();
    await opening;
    expect(t.store.getState().book).toBe(t.other);
    expect(t.store.getState().error).toMatch(/"new.cbz".*may now be empty\.$/);

    t.store.getState().dismissError();
    await t.store.getState().open({ name: "book.cbz" } as File);
    expect(t.store.getState().error).toBeNull();
  });

  it("stores a draft again when the earlier save had deleted it", async () => {
    const t = await setup();
    await t.edit();
    await t.store.getState().save();
    await settle();
    expect(t.saved.size).toBe(0);
    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().saveAs();
    await settle();
    expect(t.saved.has("fp-book.cbz")).toBe(true);
  });

  it("stores that draft even if another book is open by then", async () => {
    const t = await setup();
    let fail!: (error: Error) => void;
    t.write.mockReturnValueOnce(new Promise((_, r) => (fail = r)));
    const saving = t.store.getState().save();
    await settle();
    await openOther(t);
    fail(new Error("disk full"));
    await saving;
    await settle();
    expect([...t.saved.keys()]).toEqual(["fp-book.cbz"]);
    expect(t.store.getState().edited).toBe(false);
  });

  it("keeps warning until a write to the emptied file completes", async () => {
    const t = await setup();
    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().save();
    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().save();
    expect(t.pick).toHaveBeenCalledTimes(1);
    expect(t.store.getState().error).toMatch(/may now be empty/);

    await t.store.getState().save();
    expect(t.store.getState().error).toBeNull();
    // The file is whole now, so a later failure leaves it as it was.
    t.write.mockRejectedValueOnce(new Error("disk full"));
    await t.store.getState().save();
    expect(t.store.getState().error).toMatch(/could not be saved/);
  });
});

describe("exportJson through the save window", () => {
  it("asks every time and leaves the open file and edits alone", async () => {
    const t = await setup();
    await t.edit();
    t.pick.mockResolvedValue(picked("mine.json"));
    await t.store.getState().exportJson();
    await t.store.getState().exportJson();
    expect(t.pick).toHaveBeenCalledTimes(2);
    expect(t.pick).toHaveBeenCalledWith("walkthrough.json", expect.anything());
    expect(t.names()).toEqual(["mine.json", "mine.json"]);
    expect(t.store.getState()).toMatchObject({
      edited: true,
      fileName: "book.cbz",
      error: null,
    });
  });

  it("is quiet when cancelled and says so when writing fails", async () => {
    const t = await setup();
    t.pick.mockResolvedValueOnce({ kind: "cancelled" });
    await t.store.getState().exportJson();
    expect(t.store.getState().error).toBeNull();
    t.write.mockRejectedValueOnce(new TypeError("bad"));
    await t.store.getState().exportJson();
    expect(t.store.getState().error).toMatch(/"new.cbz".*may now be empty/);
  });
});
