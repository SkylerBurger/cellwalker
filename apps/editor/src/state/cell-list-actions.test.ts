import type { WritableCbz } from "@panelwalker/cbz";
import type { Cell, PolygonShape } from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import { moveVertex } from "../canvas/shape-edit.js";
import { updateCellShape } from "../model/index.js";
import { makeDoc, narrow, rect, view } from "../model/test-helpers.js";
import {
  beginCellDrag,
  cellRows,
  convertToPolygon,
  deleteCell,
  dropCell,
  duplicateCell,
  reorderCell,
  selectRow,
} from "./cell-list-actions.js";
import {
  createEditorStore,
  selectRedoStaysOnView,
  selectUndoStaysOnView,
} from "./editor-store.js";
import { changeViewSetting } from "./settings-actions.js";

const boxes = () =>
  ["a", "b", "c", "d"].map((id, i) => rect(0, i * 0.1, 1, 0.1, { id }));

/** One view with cells a, b, c, d (ids "a".."d", all boxes), or `cells`. */
async function openedStore(cells: Cell[] = boxes()) {
  const book: LoadedBook = {
    cbz: { close: vi.fn(() => Promise.resolve()) } as unknown as WritableCbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: [
      { path: "p1", index: 0, mimeType: "image/png", uncompressedSize: 1 },
    ],
    sizes: new Map([["p1", { width: 100, height: 200 }]]),
    walkthrough: makeDoc([narrow("p1")], [view(["p1"], cells)]),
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
      { id: "x", index: 0, number: 1, label: "Box", isBox: true },
      { id: "y", index: 1, number: 2, label: "Full view", isBox: false },
      { id: "z", index: 2, number: 3, label: "Polygon", isBox: false },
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

describe("beginCellDrag and dropCell", () => {
  it("a normal drop moves the cell as one history step", async () => {
    const store = await openedStore();
    const drag = beginCellDrag(store, "a")!;
    expect(dropCell(store, drag, 2)).toBe(true);
    expect(order(store)).toEqual(["b", "c", "a", "d"]);
    expect(store.getState().past).toHaveLength(1);
  });

  it("a drop onto the start position records nothing", async () => {
    const store = await openedStore();
    const drag = beginCellDrag(store, "b")!;
    expect(dropCell(store, drag, 1)).toBe(true);
    expect(store.getState().past).toHaveLength(0);
  });

  it("finds no drag for an unknown cell", async () => {
    const store = await openedStore();
    expect(beginCellDrag(store, "zzz")).toBeNull();
  });

  it("ignores a drop after the view changed", async () => {
    const store = await openedStore();
    const drag = beginCellDrag(store, "a")!;
    store.getState().applyEdit(
      {
        walkthrough: {
          ...store.getState().walkthrough!,
          views: [
            ...store.getState().walkthrough!.views,
            view(["p1"], [rect(0, 0, 1, 1, { id: "other" })]),
          ],
        },
        removedCells: 0,
        droppedSettings: 0,
      },
      { select: 1 },
    );
    const walkthrough = store.getState().walkthrough;
    const past = store.getState().past.length;
    expect(dropCell(store, drag, 2)).toBe(false);
    expect(store.getState().walkthrough).toBe(walkthrough);
    expect(store.getState().past).toHaveLength(past);
  });

  it("ignores a drop after the cell was deleted", async () => {
    const store = await openedStore();
    const drag = beginCellDrag(store, "a")!;
    deleteCell(store, 0);
    const past = store.getState().past.length;
    expect(dropCell(store, drag, 2)).toBe(false);
    expect(order(store)).toEqual(["b", "c", "d"]);
    expect(store.getState().past).toHaveLength(past);
  });

  it("uses the cell's current index after an undo moved it", async () => {
    const store = await openedStore();
    reorderCell(store, 3, 0); // d a b c
    const drag = beginCellDrag(store, "a")!; // a is at 1
    store.getState().undo(); // a b c d: a is at 0
    expect(dropCell(store, drag, 2)).toBe(true);
    expect(order(store)).toEqual(["b", "c", "a", "d"]);
    expect(store.getState().future).toEqual([]);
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

describe("undo and redo that stay on the view", () => {
  it("is true for cell and setting edits of the selected view", async () => {
    const store = await openedStore();
    const stays = () => [
      selectUndoStaysOnView(store.getState()),
      selectRedoStaysOnView(store.getState()),
    ];
    expect(stays()).toEqual([false, false]);
    deleteCell(store, 1);
    reorderCell(store, 0, 2);
    changeViewSetting(store, 0, "background", "#ff0000");
    expect(stays()).toEqual([true, false]);
    store.getState().undo();
    expect(stays()).toEqual([true, true]);
    store.getState().undo();
    store.getState().undo();
    expect(order(store)).toEqual(["a", "b", "c", "d"]);
    expect(stays()).toEqual([false, true]);
  });

  it("is false when the step goes to another view or changes its pages", async () => {
    const store = await openedStore();
    const { applyEdit } = store.getState();
    const doc = store.getState().walkthrough!;
    // Another view, added and selected.
    applyEdit(
      {
        walkthrough: { ...doc, views: [...doc.views, view(["p1"])] },
        removedCells: 0,
        droppedSettings: 0,
      },
      { select: 1 },
    );
    expect(selectUndoStaysOnView(store.getState())).toBe(false);
    store.getState().selectView(0);
    expect(selectUndoStaysOnView(store.getState())).toBe(true);
    store.getState().undo();
    expect(selectRedoStaysOnView(store.getState())).toBe(false);
    // The same place, but a view made anew, as pairing and splitting do.
    applyEdit({
      walkthrough: { ...doc, views: [{ ...doc.views[0]! }] },
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(selectUndoStaysOnView(store.getState())).toBe(false);
  });
});

describe("duplicateCell", () => {
  it("selects the copy in the select tool, and one undo removes it", async () => {
    const store = await openedStore();
    store.getState().setTool("box");
    store.getState().selectCell(1);
    duplicateCell(store, 1);
    const ids = order(store);
    expect(ids).toHaveLength(5);
    expect(ids.toSpliced(2, 1)).toEqual(["a", "b", "c", "d"]);
    expect(store.getState().selectedCell).toBe(2);
    expect(store.getState().tool).toBe("select");
    store.getState().undo();
    expect(order(store)).toEqual(["a", "b", "c", "d"]);
    expect(store.getState().selectedCell).toBe(1);
  });

  it("duplicates a row that is not selected", async () => {
    const store = await openedStore();
    store.getState().selectCell(3);
    duplicateCell(store, 0);
    expect(store.getState().selectedCell).toBe(1);
    expect(store.getState().past).toHaveLength(1);
  });
});

describe("convertToPolygon", () => {
  type Store = Awaited<ReturnType<typeof openedStore>>;
  const cellAt = (store: Store, index: number) =>
    store.getState().walkthrough!.views[0]!.cells[index]!;
  const pointsAt = (store: Store, index: number) =>
    (cellAt(store, index).shape as PolygonShape).points;

  it("keeps the corners, settings and order, as one undo step", async () => {
    const box = rect(0.1, 0.2, 0.3, 0.4, {
      id: "b",
      transitionMs: 250,
      custom: "kept",
    });
    const store = await openedStore([
      rect(0, 0, 1, 0.1, { id: "a" }),
      box,
      rect(0, 0.9, 1, 0.1, { id: "c" }),
    ]);
    store.getState().setTool("box");
    convertToPolygon(store, 1);
    expect(cellAt(store, 1)).toEqual({
      ...box,
      shape: {
        type: "polygon",
        points: [
          [0.1, 0.2],
          [0.1 + 0.3, 0.2],
          [0.1 + 0.3, 0.2 + 0.4],
          [0.1, 0.2 + 0.4],
        ],
      },
    });
    expect(order(store)).toEqual(["a", "b", "c"]);
    expect(store.getState().selectedCell).toBe(1);
    expect(store.getState().tool).toBe("select");
    expect(store.getState().past).toHaveLength(1);
    store.getState().undo();
    expect(cellAt(store, 1)).toEqual(box);
  });

  it("does nothing to a polygon or a full-view cell", async () => {
    const store = await openedStore([
      { id: "f", shape: { type: "full" } },
      rect(0, 0, 1, 1, { id: "p" }),
    ]);
    convertToPolygon(store, 1);
    const { walkthrough } = store.getState();
    convertToPolygon(store, 0);
    convertToPolygon(store, 1);
    convertToPolygon(store, 9);
    expect(store.getState().walkthrough).toBe(walkthrough);
    expect(store.getState().past).toHaveLength(1);
  });

  it("leaves a converted copy's other corners on the original's", async () => {
    const store = await openedStore([
      rect(0.05, 0.13, 0.29, 0.41, { id: "a" }),
    ]);
    duplicateCell(store, 0);
    convertToPolygon(store, 1);
    const moved = moveVertex(pointsAt(store, 1), 2, [0.45, 0.8], 0.5);
    store.getState().applyEdit(
      updateCellShape(store.getState().walkthrough!, 0, 1, {
        type: "polygon",
        points: moved as PolygonShape["points"],
      }),
      { selectCell: 1 },
    );
    // Converting the original too gives its exact corners.
    convertToPolygon(store, 0);
    const original = pointsAt(store, 0);
    const copy = pointsAt(store, 1);
    expect(copy[2]).toEqual([0.45, 0.8]);
    for (const i of [0, 1, 3]) expect(copy[i]).toEqual(original[i]);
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
