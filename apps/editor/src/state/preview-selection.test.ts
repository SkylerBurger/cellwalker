import type { Cbz } from "@cellwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { makeDoc, narrow, rect, view } from "../model/test-helpers.js";
import { selectionFromPosition } from "../preview/preview-book.js";
import { createEditorStore } from "./editor-store.js";

const doc = makeDoc(["a", "b"].map(narrow), [
  view(["a"], [rect(0, 0, 0.5, 0.5), rect(0.5, 0, 0.5, 0.5)]),
  view(["b"], [rect(0, 0, 0.5, 0.5), rect(0.5, 0, 0.5, 0.5)]),
]);

async function openStore() {
  const book: LoadedBook = {
    cbz: { pages: [], close: vi.fn(() => Promise.resolve()) } as unknown as Cbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: [],
    sizes: new Map(),
    walkthrough: doc,
    walkthroughSource: "archive",
    notices: [],
  };
  const store = createEditorStore({ loadBook: () => Promise.resolve(book) });
  await store.getState().open({ name: "b.cbz" } as File);
  return store;
}

const position = (viewIndex: number, cellIndex: number | null) =>
  ({
    type: "position",
    mode: "guided",
    index: 0,
    stepCount: 4,
    viewIndex,
    cellIndex,
    files: [],
    step: {},
  }) as never;

function apply(
  store: Awaited<ReturnType<typeof openStore>>,
  selection: { view: number; cell: number | null },
) {
  store.getState().selectView(selection.view);
  store.getState().selectCell(selection.cell);
}

describe("applying a preview selection", () => {
  it("lands on a different view and its cell", async () => {
    const store = await openStore();
    store.getState().selectCell(0);
    apply(store, selectionFromPosition(position(1, 1))!);
    expect(store.getState()).toMatchObject({
      selectedView: 1,
      selectedCell: 1,
    });
  });

  it("keeps the view and moves the cell within it", async () => {
    const store = await openStore();
    store.getState().selectCell(0);
    apply(store, selectionFromPosition(position(0, 1))!);
    expect(store.getState()).toMatchObject({
      selectedView: 0,
      selectedCell: 1,
    });
  });

  it("lands on the view with no cell for a full-page step", async () => {
    const store = await openStore();
    store.getState().selectCell(1);
    apply(store, selectionFromPosition(position(1, null))!);
    expect(store.getState()).toMatchObject({
      selectedView: 1,
      selectedCell: null,
    });
  });
});
