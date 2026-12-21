import type { Cbz } from "@cellwalker/cbz";
import { describe, expect, it, vi } from "vitest";
import { BookLoadError } from "../book/messages.js";
import type { LoadedBook } from "../book/load-book.js";
import { createWalkthrough } from "../model/index.js";
import { createEditorStore } from "./editor-store.js";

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
    cbz: { pages: [], close } as unknown as Cbz,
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
