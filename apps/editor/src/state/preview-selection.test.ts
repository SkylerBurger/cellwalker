import type { WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { updateCellShape } from "../model/index.js";
import { makeDoc, narrow, rect, view } from "../model/test-helpers.js";
import {
  selectionFromPosition,
  shouldRestoreSelection,
} from "../preview/preview-book.js";
import { createEditorStore } from "./editor-store.js";

const doc = makeDoc(["a", "b"].map(narrow), [
  view(["a"], [rect(0, 0, 0.5, 0.5), rect(0.5, 0, 0.5, 0.5)]),
  view(["b"], [rect(0, 0, 0.5, 0.5), rect(0.5, 0, 0.5, 0.5)]),
]);

async function openStore() {
  const book: LoadedBook = {
    cbz: {
      pages: [],
      close: vi.fn(() => Promise.resolve()),
    } as unknown as WritableCbz,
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

describe("closing a preview after an edit made in it", () => {
  it("restores the selection and undoes exactly that edit", async () => {
    const store = await openStore();
    const book = store.getState().book;
    const opened = store.getState().walkthrough!;
    store.getState().selectCell(0);
    store.getState().openPreview();
    // A drag in Preview commits like this.
    const result = updateCellShape(opened, 1, 1, {
      type: "rect",
      x: 0.5,
      y: 0,
      w: 0.4,
      h: 0.4,
    });
    store.getState().applyEdit(result);
    const lastShown = store.getState().walkthrough!;
    expect(lastShown).not.toBe(opened);

    store.getState().closePreview();
    const state = store.getState();
    expect(state.previewOpen).toBe(false);
    const selection = { view: 1, cell: 1 };
    expect(shouldRestoreSelection(selection, book, state, lastShown)).toBe(
      true,
    );
    apply(store, selection);
    expect(store.getState()).toMatchObject({
      selectedView: 1,
      selectedCell: 1,
    });

    store.getState().undo();
    expect(store.getState().walkthrough).toBe(opened);
  });

  it("does not restore when the walkthrough changed elsewhere", async () => {
    const store = await openStore();
    const opened = store.getState().walkthrough!;
    store.getState().openPreview();
    store.getState().applyEdit(
      updateCellShape(opened, 1, 1, {
        type: "rect",
        x: 0,
        y: 0,
        w: 0.2,
        h: 0.2,
      }),
    );
    const lastShown = store.getState().walkthrough!;
    store.getState().applyEdit(
      updateCellShape(lastShown, 0, 0, {
        type: "rect",
        x: 0,
        y: 0,
        w: 0.3,
        h: 0.3,
      }),
    );
    store.getState().closePreview();
    expect(
      shouldRestoreSelection(
        { view: 1, cell: 1 },
        store.getState().book,
        store.getState(),
        lastShown,
      ),
    ).toBe(false);
  });
});
