import type { WritableCbz } from "@panelwalker/cbz";
import type { RectShape } from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import { updateCellShape } from "../model/index.js";
import { makeDoc, rect, square, view } from "../model/test-helpers.js";
import { createEditorStore, HISTORY_LIMIT } from "../state/editor-store.js";
import { afterEdit, afterStep, NO_HISTORY } from "./preview-history.js";

/** A store with two box cells, and a Preview session driving its history. */
async function session() {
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
          [view(["p1"], [rect(0, 0, 0.5, 0.5), rect(0, 0, 0.5, 0.5)])],
        ),
        walkthroughSource: "archive",
        notices: [],
      }),
  });
  await store.getState().open({ name: "b.cbz" } as File);
  let history = NO_HISTORY;
  /** Sets a cell's width straight in the editor, as the canvas does. */
  const canvasEdit = (cell: number, w: number) =>
    store.getState().applyEdit(
      updateCellShape(store.getState().walkthrough!, 0, cell, {
        type: "rect",
        x: 0,
        y: 0,
        w,
        h: 0.5,
      }),
    );
  return {
    store,
    canvasEdit,
    edit(w: number) {
      canvasEdit(1, w);
      history = afterEdit(history);
    },
    /** Presses the key `times` times. */
    press(step: "undo" | "redo", times = 1) {
      for (let i = 0; i < times; i++) {
        const next = afterStep(history, step);
        if (!next) continue;
        store.getState()[step]();
        history = next;
      }
    },
    widths: () =>
      store
        .getState()
        .walkthrough!.views[0]!.cells.map((c) => (c.shape as RectShape).w),
  };
}

describe("undo and redo in Preview", () => {
  it("stops where the session began, leaving other cells alone", async () => {
    const s = await session();
    s.canvasEdit(0, 0.3);
    s.canvasEdit(1, 0.4);
    s.edit(0.2);
    s.edit(0.1);
    s.press("undo", 10);
    expect(s.widths()).toEqual([0.3, 0.4]);
    s.press("redo", 10);
    expect(s.widths()).toEqual([0.3, 0.1]);
  });

  it("does not redo what was undone before the session", async () => {
    const s = await session();
    s.canvasEdit(0, 0.3);
    s.store.getState().undo();
    s.press("redo", 3);
    expect(s.widths()).toEqual([0.5, 0.5]);
  });

  it("has nothing to redo after a new edit", async () => {
    const s = await session();
    s.edit(0.2);
    s.press("undo");
    s.edit(0.3);
    s.press("redo", 3);
    expect(s.widths()).toEqual([0.5, 0.3]);
    s.press("undo", 3);
    expect(s.widths()).toEqual([0.5, 0.5]);
  });

  it("stays in the session when the editor's history is full", async () => {
    const s = await session();
    for (let i = 0; i < HISTORY_LIMIT; i++) s.canvasEdit(0, 0.1 + i / 1000);
    const [other] = s.widths();
    s.edit(0.2);
    s.edit(0.3);
    s.press("undo", 10);
    expect(s.widths()).toEqual([other, 0.5]);
  });

  it("counts no more steps than the editor keeps", async () => {
    const s = await session();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) s.edit(0.1 + i / 1000);
    s.press("undo", HISTORY_LIMIT + 5);
    // The 5 oldest are gone, so it ends after the 5th edit.
    expect(s.widths()[1]).toBeCloseTo(0.104);
    s.press("redo", HISTORY_LIMIT + 5);
    expect(s.widths()[1]).toBeCloseTo(0.1 + (HISTORY_LIMIT + 4) / 1000);
  });
});
