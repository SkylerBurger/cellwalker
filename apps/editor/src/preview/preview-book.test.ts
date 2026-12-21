import {
  FORMAT_ID,
  FORMAT_VERSION,
  type Walkthrough,
} from "@cellwalker/format";
import { describe, expect, it } from "vitest";
import type { ReaderEvent } from "@cellwalker/player";
import {
  dragIsForTarget,
  isPreviewEscape,
  previewBook,
  previewChrome,
  previewEditTarget,
  previewStartStep,
  selectionFromPosition,
  shouldRestoreSelection,
} from "./preview-book.js";

const box = (x: number) => ({
  shape: { type: "rect" as const, x, y: 0, w: 0.4, h: 1 },
});

function make(showFullPage?: "before" | "after" | "both"): Walkthrough {
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    pages: [
      { file: "1.png", width: 100, height: 100 },
      { file: "2.png", width: 100, height: 100 },
    ],
    views: [
      {
        id: "a",
        pages: ["1.png"],
        ...(showFullPage ? { showFullPage } : {}),
        cells: [
          { id: "a1", ...box(0) },
          { id: "a2", ...box(0.5) },
        ],
      },
      {
        id: "b",
        pages: ["2.png"],
        cells: [{ id: "b1", ...box(0) }],
      },
    ],
  } as unknown as Walkthrough;
}

const source = { pages: [{ path: "1.png" }, { path: "2.png" }] };

describe("previewBook", () => {
  it("serves the given walkthrough and delegates pages", async () => {
    const wt = make();
    const blob = new Blob(["x"]);
    const book = previewBook(
      {
        pages: source.pages,
        readPage: async () => blob,
        readPageSize: async () => ({ width: 1, height: 2 }),
      },
      wt,
    );
    expect(await book.readWalkthrough()).toEqual({
      ok: true,
      walkthrough: wt,
      issues: [],
    });
    expect(await book.readPage("1.png")).toBe(blob);
    expect(await book.readPageSize("1.png")).toEqual({ width: 1, height: 2 });
  });
});

describe("previewStartStep", () => {
  it("maps a cell to its step", () => {
    const wt = make();
    expect(previewStartStep(source, wt, 0, 0)).toBe(0);
    expect(previewStartStep(source, wt, 0, 1)).toBe(1);
    expect(previewStartStep(source, wt, 1, 0)).toBe(2);
  });

  it("starts at the view's first step with no cell", () => {
    expect(previewStartStep(source, make(), 1, null)).toBe(2);
  });

  it("counts the full-page step before the cells", () => {
    const wt = make("before");
    // steps: a-full, a1, a2, b1
    expect(previewStartStep(source, wt, 0, null)).toBe(0);
    expect(previewStartStep(source, wt, 0, 0)).toBe(1);
    expect(previewStartStep(source, wt, 1, 0)).toBe(3);
  });

  it("counts full-page steps for both", () => {
    const wt = make("both");
    // steps: a-full, a1, a2, a-full, b1
    expect(previewStartStep(source, wt, 0, 1)).toBe(2);
    expect(previewStartStep(source, wt, 1, null)).toBe(4);
  });

  it("falls back to 0 for out-of-range or unplayable selections", () => {
    const wt = make();
    expect(previewStartStep(source, wt, 9, 0)).toBe(0);
    expect(previewStartStep(source, wt, 0, 9)).toBe(0);
    // A view with a missing page has no steps.
    expect(previewStartStep({ pages: [{ path: "1.png" }] }, wt, 1, 0)).toBe(0);
  });
});

describe("selectionFromPosition", () => {
  const position = (over: Record<string, unknown>) =>
    ({
      type: "position",
      mode: "guided",
      index: 0,
      stepCount: 3,
      viewIndex: 1,
      cellIndex: 2,
      files: ["1.png"],
      step: {},
      ...over,
    }) as unknown as ReaderEvent;

  it("gives the view and cell of a cell step", () => {
    expect(selectionFromPosition(position({}))).toEqual({ view: 1, cell: 2 });
  });

  it("gives no cell for a full-page step", () => {
    expect(selectionFromPosition(position({ cellIndex: null }))).toEqual({
      view: 1,
      cell: null,
    });
  });

  it("ignores page mode", () => {
    expect(selectionFromPosition(position({ mode: "page" }))).toBeNull();
  });

  it("ignores events that are not positions", () => {
    const event = { type: "mode", mode: "guided", stepCount: 3 } as ReaderEvent;
    expect(selectionFromPosition(event)).toBeNull();
  });
});

describe("previewEditTarget", () => {
  const poly = (wt: Walkthrough) => {
    (wt.views[0]!.cells as unknown[])[1] = {
      id: "a2",
      shape: {
        type: "polygon",
        points: [
          [0, 0],
          [0.4, 0],
          [0.2, 1],
        ],
      },
    };
    return wt;
  };

  it("finds the rect cell, its step and the view width", () => {
    const wt = make("before");
    const t = previewEditTarget(source, wt, { view: 0, cell: 1 });
    expect(t).toMatchObject({ viewIndex: 0, cellIndex: 1, stepIndex: 2 });
    expect(t?.shape.type).toBe("rect");
    expect(t?.viewWidth).toBeGreaterThan(0);
  });

  it("finds a polygon cell", () => {
    const t = previewEditTarget(source, poly(make()), { view: 0, cell: 1 });
    expect(t?.shape.type).toBe("polygon");
    expect(t?.stepIndex).toBe(1);
  });

  it("gives null with no cell, a full cell, or no such cell or step", () => {
    const wt = make();
    (wt.views[1]!.cells as unknown[])[0] = {
      id: "b1",
      shape: { type: "full" },
    };
    expect(previewEditTarget(source, wt, null)).toBeNull();
    expect(previewEditTarget(source, wt, { view: 0, cell: null })).toBeNull();
    expect(previewEditTarget(source, wt, { view: 1, cell: 0 })).toBeNull();
    expect(previewEditTarget(source, wt, { view: 0, cell: 9 })).toBeNull();
    expect(previewEditTarget(source, wt, { view: 9, cell: 0 })).toBeNull();
    expect(
      previewEditTarget({ pages: [{ path: "2.png" }] }, wt, {
        view: 0,
        cell: 0,
      }),
    ).toBeNull();
  });
});

describe("shouldRestoreSelection", () => {
  const book = {};
  const opened = make();
  const edited = make();
  const sel = { view: 0, cell: 1 };

  it("restores when the walkthrough is unchanged", () => {
    expect(
      shouldRestoreSelection(sel, book, { book, walkthrough: opened }, opened),
    ).toBe(true);
  });

  it("restores when the editor holds what Preview's own edit produced", () => {
    expect(
      shouldRestoreSelection(sel, book, { book, walkthrough: edited }, edited),
    ).toBe(true);
  });

  it("skips when the walkthrough changed by other means", () => {
    expect(
      shouldRestoreSelection(sel, book, { book, walkthrough: make() }, edited),
    ).toBe(false);
    expect(
      shouldRestoreSelection(sel, book, { book, walkthrough: opened }, edited),
    ).toBe(false);
    expect(
      shouldRestoreSelection(sel, book, { book, walkthrough: null }, opened),
    ).toBe(false);
  });

  it("skips when the book changed", () => {
    expect(
      shouldRestoreSelection(
        sel,
        book,
        { book: {}, walkthrough: opened },
        opened,
      ),
    ).toBe(false);
  });

  it("skips with no selection", () => {
    expect(
      shouldRestoreSelection(null, book, { book, walkthrough: opened }, opened),
    ).toBe(false);
  });
});

describe("previewChrome", () => {
  const bools = [false, true];
  for (const editing of bools)
    for (const editable of bools)
      for (const dragging of bools) {
        it(`editing=${editing} editable=${editable} dragging=${dragging}`, () => {
          expect(previewChrome({ editing, editable, dragging })).toEqual({
            toggleLabel: editing ? "Done" : editable ? "Edit shape" : null,
            showClose: !editing,
            escAction: dragging
              ? "cancel-drag"
              : editing
                ? "exit-edit"
                : "close",
          });
        });
      }

  it("keeps Done on a non-editable cell and hides Close", () => {
    expect(
      previewChrome({ editing: true, editable: false, dragging: false }),
    ).toEqual({
      toggleLabel: "Done",
      showClose: false,
      escAction: "exit-edit",
    });
  });
});

describe("isPreviewEscape", () => {
  it("accepts a plain Escape and rejects composition and other keys", () => {
    expect(isPreviewEscape({ key: "Escape" })).toBe(true);
    expect(isPreviewEscape({ key: "Escape", isComposing: true })).toBe(false);
    expect(isPreviewEscape({ key: "Enter" })).toBe(false);
  });
});

describe("dragIsForTarget", () => {
  const start = { viewIndex: 1, cellIndex: 2 };
  it("matches only the same view and cell", () => {
    expect(dragIsForTarget(start, { viewIndex: 1, cellIndex: 2 })).toBe(true);
    expect(dragIsForTarget(start, { viewIndex: 1, cellIndex: 3 })).toBe(false);
    expect(dragIsForTarget(start, { viewIndex: 0, cellIndex: 2 })).toBe(false);
    expect(dragIsForTarget(start, null)).toBe(false);
  });
});
