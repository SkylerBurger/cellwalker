import { FORMAT_ID, FORMAT_VERSION } from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import { loadBook, walkthroughFromJson } from "../book/load-book.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import { createEditorStore } from "./editor-store.js";

const noDecode = () => Promise.reject(new Error("no decoder"));
const png = (path: string) => ({ path, data: pngHeader(100, 200) });
const page = (file: string, width = 100, height = 200) => ({
  file,
  width,
  height,
});
const cell = (id: string) => ({
  id,
  shape: { type: "rect", x: 0, y: 0, w: 0.5, h: 0.5 },
});
const json = (doc: object) =>
  JSON.stringify({ format: FORMAT_ID, version: FORMAT_VERSION, ...doc });

const IMPORTED = json({
  pages: [page("1.png"), page("2.png")],
  views: [{ id: "x", pages: ["2.png"], cells: [cell("c1")] }],
});

async function book() {
  return loadBook(makeZip([png("1.png"), png("2.png")]), "book.cbz", {
    decodeSize: noDecode,
  });
}

async function opened() {
  const loaded = await book();
  const download = vi.fn();
  const store = createEditorStore({
    loadBook: () => Promise.resolve(loaded),
    download,
  });
  await store.getState().open({ name: "x.cbz" } as File);
  return { store, download, loaded };
}

describe("walkthroughFromJson", () => {
  it("reads clean JSON with no notices", async () => {
    const { pages, sizes, cbz } = await book();
    const read = walkthroughFromJson(IMPORTED, pages, sizes);
    expect(read).toMatchObject({ ok: true, notices: [] });
    await cbz.close();
  });

  it("notices pages the book does not have", async () => {
    const { pages, sizes, cbz } = await book();
    const text = json({
      pages: [page("1.png"), page("9.png")],
      views: [{ id: "x", pages: ["9.png"], cells: [] }],
    });
    const read = walkthroughFromJson(text, pages, sizes);
    expect(read.ok && read.notices).toEqual([
      "1 page listed in the walkthrough is missing from this file. Views that use it cannot be shown correctly.",
    ]);
    await cbz.close();
  });

  it("reports repeated ids as repaired", async () => {
    const { pages, sizes, cbz } = await book();
    const text = json({
      pages: [page("1.png"), page("2.png")],
      views: [
        { id: "a", pages: ["1.png"], cells: [] },
        { id: "a", pages: ["2.png"], cells: [] },
      ],
    });
    const read = walkthroughFromJson(text, pages, sizes);
    expect(read.ok && read.notices[0]).toMatch(/repeated 1 id or page/);
    await cbz.close();
  });

  it("gives a reason for text that cannot be used", async () => {
    const { pages, sizes, cbz } = await book();
    expect(walkthroughFromJson("nope", pages, sizes)).toEqual({
      ok: false,
      reason: "it is not a valid walkthrough",
    });
    await cbz.close();
  });
});

describe("importJson", () => {
  it("replaces the walkthrough, resets selection, replaces notices, marks edited", async () => {
    const { store, loaded } = await opened();
    store.getState().selectView(0);
    store.getState().selectCell(null);
    const before = store.getState().walkthrough;
    store.getState().importJson(IMPORTED);
    const s = store.getState();
    expect(s.walkthrough).not.toBe(before);
    expect(s.walkthrough?.views.map((v) => v.id)).toEqual(["x"]);
    expect(s.selectedView).toBe(0);
    expect(s.selectedCell).toBeNull();
    expect(s.edited).toBe(true);
    expect(s.error).toBeNull();
    expect(s.book?.walkthrough).toBe(loaded.walkthrough);
  });

  it("keeps the old walkthrough and shows an error for unusable JSON", async () => {
    const { store } = await opened();
    const before = store.getState().walkthrough;
    store.getState().importJson("{");
    const s = store.getState();
    expect(s.walkthrough).toBe(before);
    expect(s.edited).toBe(false);
    expect(s.error).toMatch(/can't be imported/);
  });

  it("repairs duplicates and replaces the notices", async () => {
    const { store } = await opened();
    store.getState().importJson(
      json({
        pages: [page("1.png"), page("2.png")],
        views: [
          { id: "a", pages: ["1.png"], cells: [cell("c")] },
          { id: "a", pages: ["2.png"], cells: [cell("c")] },
        ],
      }),
    );
    const s = store.getState();
    expect(new Set(s.walkthrough?.views.map((v) => v.id)).size).toBe(2);
    expect(s.notices).toHaveLength(1);
    store.getState().importJson(IMPORTED);
    expect(store.getState().notices).toEqual([]);
  });

  it("does nothing without a book", () => {
    const store = createEditorStore({ loadBook: () => Promise.reject() });
    store.getState().importJson(IMPORTED);
    expect(store.getState().walkthrough).toBeNull();
    expect(store.getState().error).toBeNull();
  });
});

describe("exportJson", () => {
  it("downloads walkthrough.json and leaves edited alone", async () => {
    const { store, download } = await opened();
    await store.getState().exportJson();
    expect(download).toHaveBeenCalledTimes(1);
    const [blob, name] = download.mock.calls[0]!;
    expect(name).toBe("walkthrough.json");
    expect((blob as Blob).type).toBe("application/json");
    const text = await (blob as Blob).text();
    expect(JSON.parse(text).views).toHaveLength(2);
    expect(store.getState().edited).toBe(false);
    expect(store.getState().error).toBeNull();
  });

  it("keeps edited true when it was already", async () => {
    const { store } = await opened();
    store.getState().importJson(IMPORTED);
    await store.getState().exportJson();
    expect(store.getState().edited).toBe(true);
  });

  it("shows an error when the walkthrough cannot be serialized", async () => {
    const { store, download } = await opened();
    const bad = { ...store.getState().walkthrough!, format: "nope" };
    store.setState({ walkthrough: bad as never });
    await store.getState().exportJson();
    expect(download).not.toHaveBeenCalled();
    expect(store.getState().error).toMatch(/could not be exported/);
  });
});
