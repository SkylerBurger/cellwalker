import { CbzError } from "@panelwalker/cbz";
import {
  FORMAT_ID,
  FORMAT_VERSION,
  WritableWalkthroughSchema,
} from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import { loadBook, type LoadedBook } from "../book/load-book.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { createEditorStore } from "./editor-store.js";

const noDecode = () => Promise.reject(new Error("no decoder"));

const png = (path: string) => ({ path, data: pngHeader(100, 200) });

/** A CBZ whose walkthrough repeats a view id, a cell id and a page file. */
function duplicateBlob(): Blob {
  const page = (file: string) => ({ file, width: 100, height: 200 });
  const cell = (id: string) => ({
    id,
    shape: { type: "rect", x: 0, y: 0, w: 0.5, h: 0.5 },
  });
  return makeZip([
    png("1.png"),
    png("2.png"),
    {
      path: "walkthrough.json",
      data: JSON.stringify({
        format: FORMAT_ID,
        version: FORMAT_VERSION,
        pages: [page("1.png"), page("2.png"), page("1.png")],
        views: [
          { id: "a", pages: ["1.png"], cells: [cell("a"), cell("c")] },
          { id: "a", pages: ["2.png"], cells: [cell("c")] },
        ],
      }),
    },
  ]);
}

function storeFor(book: LoadedBook, download = vi.fn()) {
  const store = createEditorStore({
    loadBook: () => Promise.resolve(book),
    download,
  });
  return { store, download };
}

const open = (store: ReturnType<typeof storeFor>["store"]) =>
  store.getState().open({ name: "x.cbz" } as File);

describe("open, repair, save", () => {
  it("repairs duplicates on open, saves, and the result re-opens cleanly", async () => {
    const book = await loadBook(duplicateBlob(), "book.cbz", {
      decodeSize: noDecode,
    });
    expect(book.file).toBeInstanceOf(Blob);
    const { store, download } = storeFor(book);
    await open(store);

    const working = store.getState().walkthrough!;
    expect(WritableWalkthroughSchema.safeParse(working).success).toBe(true);
    // The as-loaded document is untouched.
    expect(book.walkthrough.pages).toHaveLength(3);
    expect(store.getState().edited).toBe(false);

    await store.getState().save();
    expect(store.getState().error).toBeNull();
    expect(store.getState().saving).toBe(false);
    expect(download).toHaveBeenCalledTimes(1);
    const [blob, name] = download.mock.calls[0]!;
    expect(name).toBe("book.cbz");

    const reopened = await loadBook(blob as Blob, "book.cbz", {
      decodeSize: noDecode,
    });
    expect(reopened.notices).toEqual([]);
    expect(reopened.walkthrough.pages.map((p) => p.file)).toEqual([
      "1.png",
      "2.png",
    ]);
    expect(reopened.walkthrough.views).toHaveLength(2);
    await reopened.cbz.close();
    await book.cbz.close();
  });
});

describe("save with a missing page", () => {
  it("keeps a listed page the CBZ lacks and round-trips", async () => {
    const page = (file: string) => ({ file, width: 100, height: 200 });
    const blob = makeZip([
      png("1.png"),
      {
        path: "walkthrough.json",
        data: JSON.stringify({
          format: FORMAT_ID,
          version: FORMAT_VERSION,
          pages: [page("1.png"), page("gone.png")],
          views: [{ id: "a", pages: ["1.png"], cells: [] }],
        }),
      },
    ]);
    const book = await loadBook(blob, "book.cbz", { decodeSize: noDecode });
    const { store, download } = storeFor(book);
    await open(store);
    await store.getState().save();
    expect(store.getState().error).toBeNull();
    expect(download).toHaveBeenCalledTimes(1);
    const [saved] = download.mock.calls[0]!;
    const reopened = await loadBook(saved as Blob, "book.cbz", {
      decodeSize: noDecode,
    });
    expect(reopened.walkthrough.pages.map((p) => p.file)).toEqual([
      "1.png",
      "gone.png",
    ]);
    expect(reopened.walkthrough.pages[0]!.sha256).toBeDefined();
    expect(reopened.walkthrough.pages[1]!.sha256).toBeUndefined();
    await reopened.cbz.close();
    await book.cbz.close();
  });
});

describe("save", () => {
  const fake = (write: () => Promise<Blob>) =>
    ({
      cbz: { close: () => Promise.resolve(), writeWalkthrough: write },
      file: new Blob(),
      fileName: "b.cbz",
      pages: [],
      sizes: new Map(),
      walkthrough: {
        format: FORMAT_ID,
        version: FORMAT_VERSION,
        pages: [{ file: "1.png", width: 1, height: 1 }],
        views: [{ pages: ["1.png"], cells: [] }],
      },
      walkthroughSource: "new",
      notices: [],
    }) as unknown as LoadedBook;

  it("does nothing without a book", async () => {
    const { store, download } = storeFor(
      fake(() => Promise.resolve(new Blob())),
    );
    await store.getState().save();
    expect(download).not.toHaveBeenCalled();
    expect(store.getState().saving).toBe(false);
  });

  it("is saving while it writes, and clears edited afterwards", async () => {
    let finish!: (b: Blob) => void;
    const { store, download } = storeFor(
      fake(() => new Promise<Blob>((r) => (finish = r))),
    );
    await open(store);
    store.setState({ edited: true });
    const saving = store.getState().save();
    expect(store.getState().saving).toBe(true);
    void store.getState().save(); // ignored while saving
    finish(new Blob(["x"]));
    await saving;
    expect(store.getState().saving).toBe(false);
    expect(store.getState().edited).toBe(false);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it("keeps edited and shows an error when writing fails", async () => {
    const { store, download } = storeFor(
      fake(() =>
        Promise.reject(new CbzError("invalid-walkthrough", "bad walkthrough")),
      ),
    );
    await open(store);
    store.setState({ edited: true });
    await store.getState().save();
    expect(download).not.toHaveBeenCalled();
    expect(store.getState().edited).toBe(true);
    expect(store.getState().saving).toBe(false);
    expect(store.getState().error).toMatch(/not valid/);
  });

  it("keeps edited when the walkthrough changed during the write", async () => {
    let finish!: (b: Blob) => void;
    const { store } = storeFor(
      fake(() => new Promise<Blob>((r) => (finish = r))),
    );
    await open(store);
    store.setState({ edited: true });
    const saving = store.getState().save();
    store.setState((s) => ({ walkthrough: { ...s.walkthrough!, views: [] } }));
    finish(new Blob());
    await saving;
    expect(store.getState().edited).toBe(true);
  });

  it("keeps the old CBZ open until its save settles when another book opens", async () => {
    let finish!: (b: Blob) => void;
    const a = fake(() => new Promise<Blob>((r) => (finish = r)));
    const b = fake(() => Promise.resolve(new Blob()));
    const close = vi.fn(() => Promise.resolve());
    (a.cbz as unknown as { close: () => Promise<void> }).close = close;
    const books: Record<string, LoadedBook> = { a, b };
    const download = vi.fn();
    const store = createEditorStore({
      loadBook: (f) => Promise.resolve(books[f.name]!),
      download,
    });
    await store.getState().open({ name: "a" } as File);
    const saving = store.getState().save();
    expect(store.getState().saving).toBe(true);

    await store.getState().open({ name: "b" } as File);
    expect(store.getState().book).toBe(b);
    expect(store.getState().saving).toBe(false);
    expect(close).not.toHaveBeenCalled();

    finish(new Blob(["x"]));
    await saving;
    await new Promise((r) => setTimeout(r, 0));
    expect(download).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(store.getState().error).toBeNull();
    expect(store.getState().saving).toBe(false);
  });

  it("does not show the old book's save error on the new book", async () => {
    let fail!: (e: Error) => void;
    const a = fake(() => new Promise<Blob>((_, r) => (fail = r)));
    const b = fake(() => Promise.resolve(new Blob()));
    const books: Record<string, LoadedBook> = { a, b };
    const store = createEditorStore({
      loadBook: (f) => Promise.resolve(books[f.name]!),
      download: vi.fn(),
    });
    await store.getState().open({ name: "a" } as File);
    const saving = store.getState().save();
    await store.getState().open({ name: "b" } as File);
    fail(new Error("boom"));
    await saving;
    expect(store.getState().error).toBeNull();
    expect(store.getState().saving).toBe(false);
  });
});
