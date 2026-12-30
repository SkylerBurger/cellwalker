import type { Walkthrough } from "@panelwalker/format";
import type { WritableCbz } from "@panelwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import { BookLoadError } from "../book/messages.js";
import type { LoadedBook } from "../book/load-book.js";
import { FORMAT_ID, FORMAT_VERSION } from "@panelwalker/format";
import { loadBook } from "../book/load-book.js";
import { makeZip, pngHeader } from "../book/test-cbz.js";
import {
  addCell,
  createWalkthrough,
  moveCell,
  removeCell,
  updateCellShape,
} from "../model/index.js";
import {
  createEditorStore,
  HISTORY_LIMIT,
  selectCanRedo,
  selectCanUndo,
  selectedVertexIndex,
} from "./editor-store.js";

// Fake Cbz objects: the store only calls `close`.
function fakeBook(
  name: string,
  viewCount = 3,
): LoadedBook & { closed: () => number } {
  const close = vi.fn(() => Promise.resolve());
  const pages = Array.from({ length: viewCount }, (_, i) => ({
    file: `${i}.png`,
    width: 100,
    height: 200,
  }));
  return {
    cbz: { pages: [], close } as unknown as WritableCbz,
    fileName: name,
    file: new Blob(),
    pages: [],
    sizes: new Map(),
    walkthrough: createWalkthrough(pages),
    walkthroughSource: "new",
    notices: [`notice for ${name}`],
    closed: () => close.mock.calls.length,
  };
}

interface Pending {
  name: string;
  signal: AbortSignal;
  resolve(book: LoadedBook): void;
  reject(error: unknown): void;
}

/** A loader whose calls finish when the test says so. */
function controlledStore() {
  const pending: Pending[] = [];
  const store = createEditorStore({
    loadBook: (file, signal) =>
      new Promise((resolve, reject) => {
        pending.push({ name: file.name, signal, resolve, reject });
      }),
  });
  const file = (name: string) => ({ name }) as File;
  return { store, pending, file };
}

describe("open", () => {
  it("goes empty -> loading -> ready and keeps the loaded state", async () => {
    const { store, pending, file } = controlledStore();
    expect(store.getState().status).toBe("empty");
    const opening = store.getState().open(file("a.cbz"));
    expect(store.getState().status).toBe("loading");

    const a = fakeBook("a.cbz");
    pending[0]!.resolve(a);
    await opening;

    const s = store.getState();
    expect(s.status).toBe("ready");
    expect(s.book).toBe(a);
    expect(s.walkthrough).toBe(a.walkthrough);
    expect(s.selectedView).toBe(0);
    expect(s.edited).toBe(false);
    expect(s.error).toBeNull();
    expect(s.notices.map((n) => n.text)).toEqual(["notice for a.cbz"]);
  });

  it("shows a friendly error and returns to empty when the first open fails", async () => {
    const { store, pending, file } = controlledStore();
    const opening = store.getState().open(file("a.cbz"));
    pending[0]!.reject(new BookLoadError("Nope."));
    await opening;
    expect(store.getState()).toMatchObject({
      status: "empty",
      error: "Nope.",
      book: null,
    });
  });

  it("keeps the current book, edits and notices when a later open fails", async () => {
    const { store, pending, file } = controlledStore();
    const first = store.getState().open(file("a.cbz"));
    const a = fakeBook("a.cbz");
    pending[0]!.resolve(a);
    await first;
    store.getState().applyEdit({
      walkthrough: { ...a.walkthrough, readingDirection: "rtl" },
      removedCells: 0,
      droppedSettings: 0,
    });

    const second = store.getState().open(file("b.cbz"));
    expect(store.getState().status).toBe("loading");
    expect(store.getState().book).toBe(a);
    pending[1]!.reject(new Error("boom"));
    await second;

    const s = store.getState();
    expect(s.status).toBe("ready");
    expect(s.book).toBe(a);
    expect(s.edited).toBe(true);
    expect(s.error).toMatch(/Something went wrong/);
    expect(s.notices).toHaveLength(1);
    expect(a.closed()).toBe(0);
  });

  it("replaces the state and closes the previous Cbz on success", async () => {
    const { store, pending, file } = controlledStore();
    const first = store.getState().open(file("a.cbz"));
    const a = fakeBook("a.cbz");
    pending[0]!.resolve(a);
    await first;
    store.getState().selectView(2);
    store.getState().applyEdit({
      walkthrough: { ...a.walkthrough, readingDirection: "rtl" },
      removedCells: 0,
      droppedSettings: 0,
    });

    const second = store.getState().open(file("b.cbz"));
    const b = fakeBook("b.cbz", 1);
    pending[1]!.resolve(b);
    await second;

    const s = store.getState();
    expect(s.book).toBe(b);
    expect(s.selectedView).toBe(0);
    expect(s.edited).toBe(false);
    expect(s.notices.map((n) => n.text)).toEqual(["notice for b.cbz"]);
    expect(a.closed()).toBe(1);
    expect(b.closed()).toBe(0);
  });

  it("aborts the older open when a newer one starts", () => {
    const { store, pending, file } = controlledStore();
    void store.getState().open(file("a.cbz"));
    void store.getState().open(file("b.cbz"));
    expect(pending[0]!.signal.aborted).toBe(true);
    expect(pending[1]!.signal.aborted).toBe(false);
  });
});

describe("latest open wins", () => {
  // Each case: how the older (A) and newer (B) opens finish, and in which order.
  type Outcome = "ok" | "fail";
  const cases: { a: Outcome; b: Outcome; first: "a" | "b" }[] = [];
  for (const a of ["ok", "fail"] as const)
    for (const b of ["ok", "fail"] as const)
      for (const first of ["a", "b"] as const) cases.push({ a, b, first });

  it.each(cases)(
    "A $a, B $b, $first finishes first",
    async ({ a, b, first }) => {
      const { store, pending, file } = controlledStore();
      const openA = store.getState().open(file("a.cbz"));
      const openB = store.getState().open(file("b.cbz"));
      const bookA = fakeBook("a.cbz");
      const bookB = fakeBook("b.cbz");

      const finish = (which: "a" | "b") => {
        const outcome = which === "a" ? a : b;
        const p = pending[which === "a" ? 0 : 1]!;
        if (outcome === "ok") p.resolve(which === "a" ? bookA : bookB);
        else p.reject(new BookLoadError(`${which} failed`));
      };
      finish(first);
      finish(first === "a" ? "b" : "a");
      await Promise.all([openA, openB]);

      const s = store.getState();
      if (b === "ok") {
        // B is the latest: it wins whatever A did.
        expect(s.book).toBe(bookB);
        expect(s.status).toBe("ready");
        expect(s.error).toBeNull();
        expect(bookB.closed()).toBe(0);
      } else {
        // B failed: A's result is stale and must not appear.
        expect(s.book).toBeNull();
        expect(s.status).toBe("empty");
        expect(s.error).toBe("b failed");
        expect(bookB.closed()).toBe(0);
      }
      // A's book, if it loaded, is stale and closed (never shown).
      expect(bookA.closed()).toBe(a === "ok" ? 1 : 0);
      if (a === "ok") expect(s.book).not.toBe(bookA);
    },
  );

  it("closes a stale result that arrives after the newer book is on screen", async () => {
    const { store, pending, file } = controlledStore();
    const openA = store.getState().open(file("a.cbz"));
    const openB = store.getState().open(file("b.cbz"));
    const bookB = fakeBook("b.cbz");
    pending[1]!.resolve(bookB);
    await openB;
    const bookA = fakeBook("a.cbz");
    pending[0]!.resolve(bookA);
    await openA;
    expect(store.getState().book).toBe(bookB);
    expect(bookA.closed()).toBe(1);
    expect(bookB.closed()).toBe(0);
  });

  it("closes the shown book only once when replaced during a stale open", async () => {
    const { store, pending, file } = controlledStore();
    const first = store.getState().open(file("a.cbz"));
    const shown = fakeBook("a.cbz");
    pending[0]!.resolve(shown);
    await first;
    const openB = store.getState().open(file("b.cbz"));
    const openC = store.getState().open(file("c.cbz"));
    const bookC = fakeBook("c.cbz");
    pending[2]!.resolve(bookC);
    await openC;
    pending[1]!.resolve(fakeBook("b.cbz"));
    await openB;
    expect(store.getState().book).toBe(bookC);
    expect(shown.closed()).toBe(1);
  });
});

describe("open ids", () => {
  it("fills cell ids without marking the walkthrough edited", async () => {
    const { store, pending, file } = controlledStore();
    const opening = store.getState().open(file("a.cbz"));
    const book = fakeBook("a.cbz", 2);
    book.walkthrough = {
      ...book.walkthrough,
      views: book.walkthrough.views.map((v) => ({
        ...v,
        cells: [
          { shape: { type: "rect" as const, x: 0, y: 0, w: 1, h: 1 } },
          { id: "keep", shape: { type: "full" as const } },
        ],
      })),
    };
    pending[0]!.resolve(book);
    await opening;
    const s = store.getState();
    expect(s.edited).toBe(false);
    const ids = s.walkthrough!.views.flatMap((v) => v.cells.map((c) => c.id));
    expect(ids).toHaveLength(4);
    expect(ids.every((id) => typeof id === "string")).toBe(true);
    expect(new Set(ids).size).toBe(4);
    expect(ids).toContain("keep");
  });
});

async function readyStore(viewCount = 3) {
  const { store, pending, file } = controlledStore();
  const opening = store.getState().open(file("a.cbz"));
  const book = fakeBook("a.cbz", viewCount);
  pending[0]!.resolve(book);
  await opening;
  return { store, book };
}

describe("applyEdit and selectView", () => {
  it("ignores an edit that returns the same walkthrough", async () => {
    const { store, book } = await readyStore();
    store.getState().applyEdit({
      walkthrough: book.walkthrough,
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(store.getState().edited).toBe(false);
  });

  it("sets edited and stores the new walkthrough", async () => {
    const { store, book } = await readyStore();
    const next = { ...book.walkthrough, readingDirection: "rtl" as const };
    store
      .getState()
      .applyEdit({ walkthrough: next, removedCells: 0, droppedSettings: 0 });
    expect(store.getState().walkthrough).toBe(next);
    expect(store.getState().edited).toBe(true);
  });

  it("keeps the selected index in range when views shrink", async () => {
    const { store, book } = await readyStore(4);
    store.getState().selectView(3);
    const fewer = {
      ...book.walkthrough,
      views: book.walkthrough.views.slice(0, 2),
    };
    store
      .getState()
      .applyEdit({ walkthrough: fewer, removedCells: 0, droppedSettings: 0 });
    expect(store.getState().selectedView).toBe(1);
  });

  it("clamps selectView to the existing views", async () => {
    const { store } = await readyStore(3);
    store.getState().selectView(99);
    expect(store.getState().selectedView).toBe(2);
    store.getState().selectView(-5);
    expect(store.getState().selectedView).toBe(0);
    store.getState().selectView(Number.NaN);
    expect(store.getState().selectedView).toBe(0);
  });

  it("ignores edits when no book is open", () => {
    const { store } = controlledStore();
    store.getState().applyEdit({
      walkthrough: createWalkthrough([]),
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(store.getState().edited).toBe(false);
    expect(store.getState().walkthrough).toBeNull();
  });
});

describe("dismissals", () => {
  it("dismisses one notice by id, and the error", async () => {
    const { store, pending, file } = controlledStore();
    const opening = store.getState().open(file("a.cbz"));
    const book = fakeBook("a.cbz");
    book.notices = ["one", "two"];
    pending[0]!.resolve(book);
    await opening;
    const [one, two] = store.getState().notices;
    store.getState().dismissNotice(one!.id);
    expect(store.getState().notices).toEqual([two]);

    store.getState().showError("bad");
    expect(store.getState().error).toBe("bad");
    store.getState().dismissError();
    expect(store.getState().error).toBeNull();
  });
});

describe("applyEdit selection", () => {
  async function opened() {
    const { store, pending, file } = controlledStore();
    const opening = store.getState().open(file("a.cbz"));
    const a = fakeBook("a.cbz", 4);
    pending[0]!.resolve(a);
    await opening;
    return { store, a };
  }

  const withViews = (a: LoadedBook, count: number) => ({
    walkthrough: {
      ...a.walkthrough,
      views: a.walkthrough.views.slice(0, count),
    },
    removedCells: 0,
    droppedSettings: 0,
  });

  it("keeps the selected index, clamped, without a `select` option", async () => {
    const { store, a } = await opened();
    store.getState().selectView(3);
    store.getState().applyEdit(withViews(a, 2));
    expect(store.getState().selectedView).toBe(1);
  });

  it("selects the view named by `select`", async () => {
    const { store, a } = await opened();
    store.getState().selectView(3);
    store.getState().applyEdit(withViews(a, 4), undefined);
    expect(store.getState().selectedView).toBe(3);
    const views = a.walkthrough.views;
    store.getState().applyEdit(
      {
        walkthrough: { ...a.walkthrough, views: [views[0]!, ...views] },
        removedCells: 0,
        droppedSettings: 0,
      },
      { select: 0 },
    );
    expect(store.getState().selectedView).toBe(0);
  });

  it("clamps an out-of-range `select`", async () => {
    const { store, a } = await opened();
    store.getState().applyEdit(withViews(a, 2), { select: 9 });
    expect(store.getState().selectedView).toBe(1);
    store.getState().applyEdit(withViews(a, 3), { select: -4 });
    expect(store.getState().selectedView).toBe(0);
  });

  it("ignores `select` when the edit changes nothing", async () => {
    const { store, a } = await opened();
    store.getState().selectView(2);
    store
      .getState()
      .applyEdit(
        { walkthrough: a.walkthrough, removedCells: 0, droppedSettings: 0 },
        { select: 0 },
      );
    expect(store.getState().selectedView).toBe(2);
    expect(store.getState().edited).toBe(false);
  });
});

describe("tool and cell selection", () => {
  const withCells = (a: LoadedBook, count: number) => {
    const views = a.walkthrough.views.map((v, i) =>
      i === 0
        ? {
            ...v,
            cells: Array.from({ length: count }, () => ({
              shape: { type: "rect" as const, x: 0, y: 0, w: 0.1, h: 0.1 },
            })),
          }
        : v,
    );
    return {
      walkthrough: { ...a.walkthrough, views },
      removedCells: 0,
      droppedSettings: 0,
    };
  };

  async function withTwoCells() {
    const { store, book } = await readyStore(3);
    store.getState().applyEdit(withCells(book, 2));
    return { store, book };
  }

  it("has defaults and sets the tool", () => {
    const { store } = controlledStore();
    expect(store.getState().tool).toBe("select");
    expect(store.getState().selectedCell).toBeNull();
    store.getState().setTool("polygon");
    expect(store.getState().tool).toBe("polygon");
  });

  it("selectCell accepts valid indexes and rejects the rest", async () => {
    const { store } = await withTwoCells();
    store.getState().selectCell(1);
    expect(store.getState().selectedCell).toBe(1);
    store.getState().selectCell(2);
    expect(store.getState().selectedCell).toBeNull();
    store.getState().selectCell(0);
    store.getState().selectCell(-1);
    expect(store.getState().selectedCell).toBeNull();
    store.getState().selectCell(0);
    store.getState().selectCell(0.5);
    expect(store.getState().selectedCell).toBeNull();
    store.getState().selectCell(0);
    store.getState().selectCell(null);
    expect(store.getState().selectedCell).toBeNull();
  });

  it("selectCell does nothing without a walkthrough", () => {
    const { store } = controlledStore();
    store.getState().selectCell(0);
    expect(store.getState().selectedCell).toBeNull();
  });

  it("applyEdit keeps or sets the selection with selectCell, else clears", async () => {
    const { store, book } = await withTwoCells();
    const three = withCells(book, 3);
    store.getState().applyEdit(three, { selectCell: 2 });
    expect(store.getState().selectedCell).toBe(2);
    store.getState().applyEdit(withCells(book, 3), { selectCell: 9 });
    expect(store.getState().selectedCell).toBeNull();
    store.getState().applyEdit(withCells(book, 3), { selectCell: 1 });
    store.getState().applyEdit(withCells(book, 3));
    expect(store.getState().selectedCell).toBeNull();
  });

  it("a dropped edit keeps the selection", async () => {
    const { store } = await withTwoCells();
    store.getState().selectCell(1);
    store.getState().applyEdit({
      walkthrough: store.getState().walkthrough!,
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(store.getState().selectedCell).toBe(1);
  });

  it("selectView clears the selection only when the view changes", async () => {
    const { store } = await withTwoCells();
    store.getState().selectCell(1);
    store.getState().selectView(0);
    expect(store.getState().selectedCell).toBe(1);
    store.getState().selectView(2);
    expect(store.getState().selectedCell).toBeNull();
  });

  it("open resets the selection and keeps the tool", async () => {
    const { store, pending, file } = controlledStore();
    const first = store.getState().open(file("a.cbz"));
    const a = fakeBook("a.cbz");
    pending[0]!.resolve(a);
    await first;
    store.getState().applyEdit(withCells(a, 2));
    store.getState().setTool("box");
    store.getState().selectCell(1);
    const second = store.getState().open(file("b.cbz"));
    pending[1]!.resolve(fakeBook("b.cbz"));
    await second;
    expect(store.getState().selectedCell).toBeNull();
    expect(store.getState().tool).toBe("box");
  });
});

describe("vertex selection", () => {
  const triangle = (x: number) => ({
    type: "polygon" as const,
    points: [
      [x, 0],
      [0.5, 0],
      [0.5, 0.5],
    ] as [number, number][],
  });
  const withPolygon = (walkthrough: Walkthrough, x: number) => ({
    walkthrough: {
      ...walkthrough,
      views: walkthrough.views.map((v, i) =>
        i === 0
          ? {
              ...v,
              cells: [
                { shape: triangle(x) },
                { shape: { type: "rect" as const, x: 0, y: 0, w: 1, h: 1 } },
              ],
            }
          : v,
      ),
    },
    removedCells: 0,
    droppedSettings: 0,
  });
  async function withVertex() {
    const { store, book } = await readyStore(3);
    store
      .getState()
      .applyEdit(withPolygon(book.walkthrough, 0), { selectCell: 0 });
    store.getState().selectVertex(1);
    const vertex = () => selectedVertexIndex(store.getState());
    expect(vertex()).toBe(1);
    return { store, book, vertex };
  }

  it("takes only a vertex of the selected polygon", async () => {
    const { store, vertex } = await withVertex();
    store.getState().selectVertex(3);
    expect(vertex()).toBeNull();
    store.getState().selectCell(1);
    store.getState().selectVertex(1);
    expect(vertex()).toBeNull();
    store.getState().selectCell(null);
    store.getState().selectVertex(1);
    expect(vertex()).toBeNull();
  });

  it("is cleared by selecting a cell, a tool or another view", async () => {
    const { store, vertex } = await withVertex();
    store.getState().selectView(0);
    expect(vertex()).toBe(1);
    store.getState().selectCell(0);
    expect(vertex()).toBeNull();
    store.getState().selectVertex(1);
    store.getState().setTool("select");
    expect(vertex()).toBeNull();
    store.getState().selectVertex(1);
    store.getState().selectView(1);
    expect(vertex()).toBeNull();
  });

  it("is set by an edit that names one, else cleared", async () => {
    const { store, book, vertex } = await withVertex();
    const { applyEdit } = store.getState();
    applyEdit(withPolygon(book.walkthrough, 0.1), {
      selectCell: 0,
      selectVertex: 2,
    });
    expect(vertex()).toBe(2);
    applyEdit(withPolygon(book.walkthrough, 0.2), { selectCell: 0 });
    expect(vertex()).toBeNull();
  });

  it("is cleared by undo and redo, which keep the cell", async () => {
    const { store, book, vertex } = await withVertex();
    store.getState().applyEdit(withPolygon(book.walkthrough, 0.1), {
      selectCell: 0,
      selectVertex: 2,
    });
    store.getState().undo();
    expect(store.getState().selectedCell).toBe(0);
    expect(vertex()).toBeNull();
    store.getState().redo();
    expect(store.getState().selectedCell).toBe(0);
    expect(vertex()).toBeNull();
  });
});

describe("undo and redo", () => {
  const rectShape = (x: number) =>
    ({ type: "rect", x, y: 0, w: 0.2, h: 0.2 }) as const;

  /** A ready store whose view 0 has three cells (one undo step each to set up). */
  async function withCells() {
    const { store, book } = await readyStore(3);
    const edit = (r: ReturnType<typeof addCell>) =>
      store.getState().applyEdit(r);
    for (const x of [0, 0.3, 0.6]) {
      edit(addCell(store.getState().walkthrough!, 0, rectShape(x)));
    }
    return { store, book, edit };
  }
  const cells = (store: Awaited<ReturnType<typeof readyStore>>["store"]) =>
    store.getState().walkthrough!.views[0]!.cells;

  it("restores a deleted cell with its id, shape and place", async () => {
    const { store, edit } = await withCells();
    const before = cells(store);
    edit(removeCell(store.getState().walkthrough!, 0, 1));
    expect(cells(store)).toHaveLength(2);
    store.getState().undo();
    expect(cells(store)).toEqual(before);
    expect(cells(store)[1]!.id).toBe(before[1]!.id);
    expect(cells(store)[1]!.shape).toEqual(before[1]!.shape);
  });

  it("treats a reorder as one step", async () => {
    const { store, edit } = await withCells();
    const before = store.getState().walkthrough;
    edit(moveCell(store.getState().walkthrough!, 0, 0, 2));
    store.getState().undo();
    expect(store.getState().walkthrough).toBe(before);
  });

  it("treats a shape update as one step", async () => {
    const { store, edit } = await withCells();
    const before = store.getState().walkthrough;
    edit(updateCellShape(store.getState().walkthrough!, 0, 0, rectShape(0.5)));
    expect(store.getState().past).toHaveLength(4);
    store.getState().undo();
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().past).toHaveLength(3);
  });

  it("round-trips undo then redo", async () => {
    const { store, edit } = await withCells();
    const before = store.getState().walkthrough;
    edit(removeCell(before!, 0, 0));
    const after = store.getState().walkthrough;
    store.getState().undo();
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().edited).toBe(true);
    store.getState().redo();
    expect(store.getState().walkthrough).toBe(after);
    expect(selectCanUndo(store.getState())).toBe(true);
    expect(selectCanRedo(store.getState())).toBe(false);
  });

  it("clears redo on a new edit", async () => {
    const { store, edit } = await withCells();
    edit(removeCell(store.getState().walkthrough!, 0, 0));
    store.getState().undo();
    expect(selectCanRedo(store.getState())).toBe(true);
    edit(removeCell(store.getState().walkthrough!, 0, 1));
    expect(selectCanRedo(store.getState())).toBe(false);
    expect(store.getState().future).toEqual([]);
  });

  it("records nothing for a dropped edit", async () => {
    const { store, book } = await readyStore();
    store.getState().applyEdit({
      walkthrough: book.walkthrough,
      removedCells: 0,
      droppedSettings: 0,
    });
    expect(store.getState().past).toEqual([]);
    expect(selectCanUndo(store.getState())).toBe(false);
  });

  it("keeps at most HISTORY_LIMIT steps, dropping the oldest", async () => {
    const { store, book } = await readyStore();
    const total = HISTORY_LIMIT + 5;
    for (let i = 1; i <= total; i++) {
      store.getState().applyEdit({
        walkthrough: { ...book.walkthrough, title: `t${i}` },
        removedCells: 0,
        droppedSettings: 0,
      } as never);
    }
    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT; i++) store.getState().undo();
    expect(selectCanUndo(store.getState())).toBe(false);
    expect(store.getState().walkthrough).toMatchObject({ title: "t5" });
    expect(store.getState().future).toHaveLength(HISTORY_LIMIT);
  });

  it("lands on the edited view for both undo and redo", async () => {
    const { store, edit } = await withCells();
    // Edit view 2 with its first cell selected, then look at view 0.
    store.getState().selectView(2);
    edit(addCell(store.getState().walkthrough!, 2, rectShape(0)));
    store.getState().selectCell(0);
    store
      .getState()
      .applyEdit(
        updateCellShape(store.getState().walkthrough!, 2, 0, rectShape(0.5)),
        { selectCell: 0 },
      );
    store.getState().selectView(0);
    store.getState().undo();
    expect(store.getState().selectedView).toBe(2);
    expect(store.getState().selectedCell).toBe(0);
    expect(store.getState().walkthrough!.views[2]!.cells[0]!.shape).toEqual(
      rectShape(0),
    );
    // Redo lands on the edit too, not on where undo was pressed.
    store.getState().selectView(0);
    store.getState().redo();
    expect(store.getState().selectedView).toBe(2);
    expect(store.getState().selectedCell).toBe(0);
    expect(store.getState().walkthrough!.views[2]!.cells[0]!.shape).toEqual(
      rectShape(0.5),
    );
  });

  it("redo selects the cell the edit left selected", async () => {
    const { store } = await withCells();
    store.getState().selectView(2);
    store
      .getState()
      .applyEdit(addCell(store.getState().walkthrough!, 2, rectShape(0.1)), {
        selectCell: 0,
      });
    store.getState().selectView(0);
    store.getState().undo();
    expect(store.getState().selectedView).toBe(2);
    expect(store.getState().selectedCell).toBeNull();
    store.getState().selectView(0);
    store.getState().redo();
    expect(store.getState().selectedView).toBe(2);
    expect(store.getState().selectedCell).toBe(0);
  });

  it("undoing a delete restores the deleted cell's selection", async () => {
    const { store, edit } = await withCells();
    store.getState().selectCell(1);
    edit(removeCell(store.getState().walkthrough!, 0, 1));
    expect(store.getState().selectedCell).toBeNull();
    store.getState().undo();
    expect(store.getState().selectedView).toBe(0);
    expect(store.getState().selectedCell).toBe(1);
  });

  it("is stable across undo, redo, undo", async () => {
    const { store, edit } = await withCells();
    const before = store.getState().walkthrough;
    edit(removeCell(before!, 0, 0));
    const after = store.getState().walkthrough;
    store.getState().undo();
    store.getState().redo();
    store.getState().undo();
    expect(store.getState().walkthrough).toBe(before);
    store.getState().redo();
    expect(store.getState().walkthrough).toBe(after);
    expect(store.getState().past).toHaveLength(4);
    expect(store.getState().future).toHaveLength(0);
  });

  describe("coalescing", () => {
    async function titled() {
      const { store, book } = await readyStore();
      const edit = (title: string, coalesce?: string) =>
        store.getState().applyEdit(
          {
            walkthrough: { ...store.getState().walkthrough!, title },
            removedCells: 0,
            droppedSettings: 0,
          } as never,
          coalesce === undefined ? undefined : { coalesce },
        );
      const title = () =>
        (store.getState().walkthrough as { title?: string }).title;
      return { store, book, edit, title };
    }

    it("merges 50 same-key edits into one step that undoes to before the first", async () => {
      const { store, book, edit } = await titled();
      for (let i = 0; i < 50; i++) edit(`t${i}`, "k");
      expect(store.getState().past).toHaveLength(1);
      store.getState().undo();
      expect(store.getState().walkthrough).toBe(book.walkthrough);
      store.getState().redo();
      expect((store.getState().walkthrough as { title?: string }).title).toBe(
        "t49",
      );
    });

    it("keeps different keys as separate steps", async () => {
      const { store, edit } = await titled();
      edit("a", "k1");
      edit("b", "k2");
      expect(store.getState().past).toHaveLength(2);
    });

    it("breaks the run at a non-coalesced edit", async () => {
      const { store, edit } = await titled();
      edit("a", "k");
      edit("b");
      edit("c", "k");
      expect(store.getState().past).toHaveLength(3);
    });

    it("starts a new step after an undo then a same-key edit", async () => {
      const { store, edit } = await titled();
      edit("a", "k");
      edit("b", "k");
      store.getState().undo();
      expect(store.getState().past).toHaveLength(0);
      edit("c", "k");
      edit("d", "k");
      expect(store.getState().past).toHaveLength(1);
      expect(store.getState().future).toEqual([]);
      // Undo, then redo, then a same-key edit must not merge into the redone entry.
      store.getState().undo();
      store.getState().redo();
      edit("e", "k");
      expect(store.getState().past).toHaveLength(2);
    });

    it("does not merge into an older entry after a redo", async () => {
      const { store, edit } = await titled();
      edit("a", "k");
      edit("b", "other");
      store.getState().undo();
      store.getState().redo();
      edit("c", "other");
      expect(store.getState().past).toHaveLength(3);
      store.getState().undo();
      store.getState().undo();
      store.getState().redo();
      store.getState().redo();
      edit("d", "other");
      expect(store.getState().past).toHaveLength(4);
    });
  });

  it("does nothing with empty stacks, while loading or without a book", async () => {
    const { store: empty } = controlledStore();
    empty.getState().undo();
    empty.getState().redo();
    expect(empty.getState().walkthrough).toBeNull();

    const { store, book } = await readyStore();
    const before = store.getState().walkthrough;
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().walkthrough).toBe(before);
    expect(store.getState().edited).toBe(false);

    store.getState().applyEdit({
      walkthrough: { ...book.walkthrough, title: "x" },
      removedCells: 0,
      droppedSettings: 0,
    } as never);
    void store.getState().open({ name: "b.cbz" } as File);
    expect(store.getState().status).toBe("loading");
    store.getState().undo();
    expect(store.getState().past).toHaveLength(1);
  });

  it("is reset by open", async () => {
    const { store, pending, file } = controlledStore();
    const opening = store.getState().open(file("a.cbz"));
    const a = fakeBook("a.cbz");
    pending[0]!.resolve(a);
    await opening;
    store.getState().applyEdit({
      walkthrough: { ...a.walkthrough, title: "x" },
      removedCells: 0,
      droppedSettings: 0,
    } as never);
    store.getState().undo();
    expect(store.getState().future).toHaveLength(1);
    const again = store.getState().open(file("b.cbz"));
    pending[1]!.resolve(fakeBook("b.cbz"));
    await again;
    expect(store.getState().past).toEqual([]);
    expect(store.getState().future).toEqual([]);
  });

  it("is reset by importJson", async () => {
    const png = (path: string) => ({ path, data: pngHeader(100, 200) });
    const loaded = await loadBook(
      makeZip([png("1.png"), png("2.png")]),
      "book.cbz",
      { decodeSize: () => Promise.reject(new Error("no decoder")) },
    );
    const store = createEditorStore({
      loadBook: () => Promise.resolve(loaded),
    });
    await store.getState().open({ name: "x.cbz" } as File);
    const w = store.getState().walkthrough!;
    store.getState().applyEdit({
      walkthrough: { ...w, views: w.views.slice(0, 1) },
      removedCells: 0,
      droppedSettings: 0,
    });
    store.getState().undo();
    store.getState().applyEdit({
      walkthrough: { ...w, views: w.views.slice(0, 1) },
      removedCells: 0,
      droppedSettings: 0,
    });
    store.getState().undo();
    expect(store.getState().future).toHaveLength(1);
    const page = (file: string) => ({ file, width: 100, height: 200 });
    store.getState().openPreview();
    expect(store.getState().previewOpen).toBe(true);
    store.getState().importJson(
      JSON.stringify({
        format: FORMAT_ID,
        version: FORMAT_VERSION,
        pages: [page("1.png"), page("2.png")],
        views: [{ id: "x", pages: ["2.png"], cells: [] }],
      }),
    );
    expect(store.getState().walkthrough?.views.map((v) => v.id)).toEqual(["x"]);
    expect(store.getState().previewOpen).toBe(false);
    expect(store.getState().past).toEqual([]);
    expect(store.getState().future).toEqual([]);
  });
});

describe("preview and help flags", () => {
  it("opens and closes the preview", async () => {
    const { store } = await readyStore();
    expect(store.getState().previewOpen).toBe(false);
    store.getState().openPreview();
    expect(store.getState().previewOpen).toBe(true);
    store.getState().closePreview();
    expect(store.getState().previewOpen).toBe(false);
  });

  it("does not open the preview without a book or without views", async () => {
    const empty = createEditorStore({ loadBook: () => Promise.reject() });
    empty.getState().openPreview();
    expect(empty.getState().previewOpen).toBe(false);

    const { store } = await readyStore(0);
    store.getState().openPreview();
    expect(store.getState().previewOpen).toBe(false);
  });

  it("is reset when another book opens", async () => {
    const { store, pending, file } = controlledStore();
    const first = store.getState().open(file("a.cbz"));
    pending[0]!.resolve(fakeBook("a.cbz"));
    await first;
    store.getState().openPreview();
    const second = store.getState().open(file("b.cbz"));
    pending[1]!.resolve(fakeBook("b.cbz"));
    await second;
    expect(store.getState().previewOpen).toBe(false);
  });

  it("opens the grid only with a book, and another book closes it", async () => {
    const { store, pending, file } = controlledStore();
    store.getState().openGrid();
    expect(store.getState().gridOpen).toBe(false);
    const first = store.getState().open(file("a.cbz"));
    pending[0]!.resolve(fakeBook("a.cbz"));
    await first;
    store.getState().openGrid();
    expect(store.getState().gridOpen).toBe(true);
    store.getState().closeGrid();
    expect(store.getState().gridOpen).toBe(false);
    store.getState().openGrid();
    const second = store.getState().open(file("b.cbz"));
    pending[1]!.resolve(fakeBook("b.cbz"));
    await second;
    expect(store.getState().gridOpen).toBe(false);
  });

  it("opens and closes help", () => {
    const store = createEditorStore({ loadBook: () => Promise.reject() });
    store.getState().openHelp();
    expect(store.getState().helpOpen).toBe(true);
    store.getState().closeHelp();
    expect(store.getState().helpOpen).toBe(false);
  });
});

describe("editing pages", () => {
  it("is off for each book, and turning it off keeps the changes", async () => {
    const store = createEditorStore({
      loadBook: (file) => Promise.resolve(fakeBook(file.name)),
    });
    await store.getState().open({ name: "a.cbz" } as File);
    expect(store.getState().editingPages).toBe(false);
    store.getState().setEditingPages(true);
    const walkthrough = store.getState().walkthrough!;
    store.getState().applyEdit({
      walkthrough: { ...walkthrough, views: walkthrough.views.toReversed() },
      removedCells: 0,
      droppedSettings: 0,
    });
    const { walkthrough: edited } = store.getState();
    store.getState().setEditingPages(false);
    expect(store.getState()).toMatchObject({ edited: true, past: [{}] });
    expect(store.getState().walkthrough).toBe(edited);

    store.getState().setEditingPages(true);
    await store.getState().open({ name: "b.cbz" } as File);
    expect(store.getState().editingPages).toBe(false);
  });
});
