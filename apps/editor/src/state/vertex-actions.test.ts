import type { WritableCbz } from "@panelwalker/cbz";
import type { PolygonShape } from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import { makeDoc, square, view } from "../model/test-helpers.js";
import { createEditorStore, selectedVertexIndex } from "./editor-store.js";
import { deleteSelectedVertex } from "./vertex-actions.js";

type Points = PolygonShape["points"];

/** A store with one polygon, selected, and its `vertex` selected. */
async function openedStore(points: Points, vertex: number | null) {
  const store = createEditorStore({
    loadBook: () =>
      Promise.resolve({
        cbz: {
          close: vi.fn(() => Promise.resolve()),
        } as unknown as WritableCbz,
        fileName: "b.cbz",
        file: new Blob(),
        pages: [
          { path: "p1", index: 0, mimeType: "image/png", uncompressedSize: 1 },
        ],
        sizes: new Map([["p1", { width: 200, height: 200 }]]),
        walkthrough: makeDoc(
          [square("p1")],
          [view(["p1"], [{ id: "a", shape: { type: "polygon", points } }])],
        ),
        walkthroughSource: "archive",
        notices: [],
      }),
  });
  await store.getState().open({ name: "b.cbz" } as File);
  store.getState().selectCell(0);
  store.getState().selectVertex(vertex);
  return {
    store,
    points: () =>
      (store.getState().walkthrough!.views[0]!.cells[0]!.shape as PolygonShape)
        .points,
  };
}

const A: [number, number] = [0, 0];
const B: [number, number] = [1, 0];
const C: [number, number] = [1, 1];
const D: [number, number] = [0, 1];

describe("deleteSelectedVertex", () => {
  it.each([
    [2, [A, B, D], 1],
    [3, [A, B, C], 2],
    [0, [B, C, D], 2],
  ])("deletes vertex %i and selects the one before", async (v, left, next) => {
    const { store, points } = await openedStore([A, B, C, D], v);
    expect(deleteSelectedVertex(store)).toBe(true);
    expect(points()).toEqual(left);
    expect(store.getState().selectedCell).toBe(0);
    expect(selectedVertexIndex(store.getState())).toBe(next);
    expect(store.getState().past).toHaveLength(1);
    store.getState().undo();
    expect(points()).toEqual([A, B, C, D]);
  });

  it("stops at 3 vertices and says why, however often it is pressed", async () => {
    const { store, points } = await openedStore([A, B, C, D], 3);
    deleteSelectedVertex(store);
    expect(store.getState().toast).toBeNull();
    for (let i = 0; i < 2; i++) {
      expect(deleteSelectedVertex(store)).toBe(true);
      expect(points()).toEqual([A, B, C]);
      expect(selectedVertexIndex(store.getState())).toBe(2);
      expect(store.getState().toast?.text).toMatch(/at least 3/);
    }
    expect(store.getState().past).toHaveLength(1);
  });

  it("refuses a removal that makes the outline cross itself", async () => {
    const notched: Points = [
      [0, 0.5],
      [0.5, 0],
      [1, 0.5],
      [1, 1],
      [0.5, 0.2],
      [0, 1],
    ];
    const { store, points } = await openedStore(notched, 1);
    expect(deleteSelectedVertex(store)).toBe(true);
    expect(points()).toEqual(notched);
    expect(selectedVertexIndex(store.getState())).toBe(1);
    expect(store.getState().toast?.text).toMatch(/cross itself/);
    // The next edit makes the message out of date.
    store.getState().selectVertex(3);
    deleteSelectedVertex(store);
    expect(store.getState().toast).toBeNull();
  });

  it("refuses a removal that leaves only a line", async () => {
    const { store, points } = await openedStore([A, [0.5, 0], B, C], 3);
    expect(deleteSelectedVertex(store)).toBe(true);
    expect(points()).toHaveLength(4);
    expect(store.getState().toast?.text).toMatch(/flat/);
  });

  it("leaves the key to the cell when no vertex is selected", async () => {
    const { store, points } = await openedStore([A, B, C, D], null);
    expect(deleteSelectedVertex(store)).toBe(false);
    expect(points()).toHaveLength(4);
  });
});

describe("toasts", () => {
  it("dismisses only the toast it names", async () => {
    const { store } = await openedStore([A, B, C], null);
    store.getState().showToast("one");
    const first = store.getState().toast!.id;
    store.getState().showToast("two");
    store.getState().dismissToast(first);
    expect(store.getState().toast?.text).toBe("two");
    store.getState().dismissToast(store.getState().toast!.id);
    expect(store.getState().toast).toBeNull();
  });
});
