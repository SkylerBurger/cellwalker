import type { Cbz } from "@cellwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { makeDoc, narrow, rect, view } from "../model/test-helpers.js";
import {
  cellRows,
  deleteCell,
  reorderCell,
  selectRow,
} from "./cell-list-actions.js";
import { createEditorStore } from "./editor-store.js";

/** One view with cells a, b, c, d (ids "a".."d", all boxes). */
async function openedStore() {
  const ids = ["a", "b", "c", "d"];
  const book: LoadedBook = {
    cbz: { close: vi.fn(() => Promise.resolve()) } as unknown as Cbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: [
      { path: "p1", index: 0, mimeType: "image/png", uncompressedSize: 1 },
    ],
    sizes: new Map([["p1", { width: 100, height: 200 }]]),
    walkthrough: makeDoc(
      [narrow("p1")],
      [
        view(
          ["p1"],
          ids.map((id, i) => rect(0, i * 0.1, 1, 0.1, { id })),
        ),
      ],
    ),
    walkthroughSource: "archive",
    notices: [],
  };
  const store = createEditorStore({ loadBook: () => Promise.resolve(book) });
  await store.getState().open({ name: "b.cbz" } as File);
  return store;
}

const order = (store: Awaited<ReturnType<typeof openedStore>>) =>
  store.getState().walkthrough!.views[0]!.cells.map((c) => c.id);

describe("cellRows", () => {
  it("lists id, index, number and label per shape type", () => {
    const doc = makeDoc(
      [narrow("p1")],
      [
        view(
          ["p1"],
          [
            rect(0, 0, 1, 1, { id: "x" }),
            { id: "y", shape: { type: "full" } },
            {
              id: "z",
              shape: {
                type: "polygon",
                points: [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                ],
              },
            },
          ],
        ),
      ],
    );
    expect(cellRows(doc, 0)).toEqual([
      { id: "x", index: 0, number: 1, label: "Box" },
      { id: "y", index: 1, number: 2, label: "Full view" },
      { id: "z", index: 2, number: 3, label: "Polygon" },
    ]);
    expect(cellRows(doc, 5)).toEqual([]);
    expect(cellRows(null, 0)).toEqual([]);
  });

  it("throws on a cell without an id", () => {
    const doc = makeDoc([narrow("p1")], [view(["p1"], [rect(0, 0, 1, 1)])]);
    expect(() => cellRows(doc, 0)).toThrow(/no id/);
  });
});

describe("reorderCell", () => {
  it("moves the cell as one edit and follows a selected moved cell", async () => {
    const store = await openedStore();
    store.getState().selectCell(0);
    reorderCell(store, 0, 2);
    expect(order(store)).toEqual(["b", "c", "a", "d"]);
    expect(store.getState().selectedCell).toBe(2);
  });

  it("shifts the selection of a cell passed over (down and up)", async () => {
    const store = await openedStore();
    store.getState().selectCell(2); // c
    reorderCell(store, 0, 3);
    expect(order(store)).toEqual(["b", "c", "d", "a"]);
    expect(store.getState().selectedCell).toBe(1);
    reorderCell(store, 3, 0);
    expect(order(store)).toEqual(["a", "b", "c", "d"]);
    expect(store.getState().selectedCell).toBe(2);
  });

  it("leaves a selection outside the moved range, and no selection, alone", async () => {
    const store = await openedStore();
    store.getState().selectCell(3);
    reorderCell(store, 0, 1);
    expect(store.getState().selectedCell).toBe(3);
    store.getState().selectCell(null);
    reorderCell(store, 1, 2);
    expect(store.getState().selectedCell).toBeNull();
  });

  it("does nothing for from === to", async () => {
    const store = await openedStore();
    const before = store.getState().walkthrough;
    reorderCell(store, 1, 1);
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().edited).toBe(false);
  });
});

describe("deleteCell", () => {
  it("clears the selection when the selected cell is deleted", async () => {
    const store = await openedStore();
    store.getState().selectCell(1);
    deleteCell(store, 1);
    expect(order(store)).toEqual(["a", "c", "d"]);
    expect(store.getState().selectedCell).toBeNull();
  });

  it("shifts the selection down when an earlier cell is deleted", async () => {
    const store = await openedStore();
    store.getState().selectCell(2);
    deleteCell(store, 0);
    expect(order(store)).toEqual(["b", "c", "d"]);
    expect(store.getState().selectedCell).toBe(1);
  });

  it("keeps the selection when a later cell is deleted", async () => {
    const store = await openedStore();
    store.getState().selectCell(1);
    deleteCell(store, 3);
    expect(store.getState().selectedCell).toBe(1);
  });

  it("works with nothing selected", async () => {
    const store = await openedStore();
    deleteCell(store, 2);
    expect(order(store)).toEqual(["a", "b", "d"]);
    expect(store.getState().selectedCell).toBeNull();
  });
});

describe("selectRow", () => {
  it("selects, and stays selected on a second click", async () => {
    const store = await openedStore();
    selectRow(store, 2);
    expect(store.getState().selectedCell).toBe(2);
    selectRow(store, 2);
    expect(store.getState().selectedCell).toBe(2);
  });
});
