import { describe, expect, it } from "vitest";
import { parseWalkthrough, type ParseResult } from "@cellwalker/format";
import {
  Reader,
  type Clock,
  type ReaderBook,
  type ReaderEvent,
  type ReaderOptions,
  type Renderer,
} from "./index.js";

/** Let promise callbacks run. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(cause: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Size = { width: number; height: number } | undefined;

const clock: Clock = {
  now: () => 0,
  requestFrame: () => 1,
  cancelFrame: () => undefined,
};

function parse(input: unknown): ParseResult {
  return parseWalkthrough(input);
}

function walkthroughJson(
  files: string[],
  extra: Record<string, unknown> = {},
  version = "0.1",
) {
  return {
    format: "cellwalker-walkthrough",
    version,
    pages: files.map((file) => ({ file, width: 1000, height: 2000 })),
    views: files.map((file) => ({
      pages: [file],
      cells: [{ shape: { type: "rect", x: 0.1, y: 0.1, w: 0.3, h: 0.2 } }],
    })),
    ...extra,
  };
}

interface BookOptions {
  pages?: string[];
  /** Resolves of `readWalkthrough`; default: no walkthrough. */
  walkthrough?: () => Promise<ParseResult | undefined>;
  /** Resolves of `readPageSize`; default: 1000 x 2000. */
  size?: (path: string) => Promise<Size>;
}

function makeBook(options: BookOptions = {}) {
  const pages = options.pages ?? ["a.jpg", "b.jpg", "c.jpg"];
  const sizeCalls: string[] = [];
  const pageReads: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let walkthroughCalls = 0;
  const book: ReaderBook = {
    pages: pages.map((path) => ({ path })),
    readPage(path) {
      pageReads.push(path);
      return Promise.resolve(new Blob([path]));
    },
    async readPageSize(path) {
      sizeCalls.push(path);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        return await (options.size?.(path) ??
          Promise.resolve({ width: 1000, height: 2000 }));
      } finally {
        inFlight--;
      }
    },
    readWalkthrough() {
      walkthroughCalls++;
      return options.walkthrough?.() ?? Promise.resolve(undefined);
    },
  };
  return {
    book,
    sizeCalls,
    pageReads,
    maxInFlight: () => maxInFlight,
    walkthroughCalls: () => walkthroughCalls,
  };
}

function makeReader(options: Partial<ReaderOptions> = {}) {
  const events: ReaderEvent[] = [];
  const sizes: [number, number, number][] = [];
  const renderer: Renderer = {
    resize: (viewport, ratio) =>
      sizes.push([viewport.width, viewport.height, ratio]),
    render: () => undefined,
  };
  // Assigning the width clears a canvas; count the assignments.
  const canvasState = { clears: 0 };
  const canvas = {
    get width() {
      return 300;
    },
    set width(_value: number) {
      canvasState.clears++;
    },
  } as unknown as HTMLCanvasElement;
  const reader = new Reader({
    canvas,
    renderer,
    clock,
    decode: () => Promise.resolve({ close() {} } as unknown as ImageBitmap),
    onEvent: (event) => events.push(event),
    ...options,
  });
  const types = () => events.map((e) => e.type);
  const positions = () =>
    events.flatMap((e) => (e.type === "position" ? [e.index] : []));
  const loaded = () => events.flatMap((e) => (e.type === "loaded" ? [e] : []));
  return { reader, canvasState, events, sizes, types, positions, loaded };
}

const guided = (files = ["a.jpg", "b.jpg", "c.jpg"]) =>
  Promise.resolve(parse(walkthroughJson(files)));

describe("guided mode", () => {
  it("opens from the walkthrough without reading page sizes", async () => {
    const { book, sizeCalls } = makeBook({ walkthrough: () => guided() });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();

    expect(sizeCalls).toEqual([]);
    expect(h.reader.mode).toBe("guided");
    expect(h.reader.stepCount).toBe(3);
    expect(h.loaded()).toEqual([
      {
        type: "loaded",
        mode: "guided",
        stepCount: 3,
        issues: [],
        fallback: null,
      },
    ]);
    expect(h.types()[0]).toBe("loaded");
    const position = h.events.find((e) => e.type === "position");
    expect(position).toMatchObject({
      mode: "guided",
      index: 0,
      stepCount: 3,
      viewIndex: 0,
      cellIndex: 0,
      files: ["a.jpg"],
    });
    expect(h.reader.index).toBe(0);
  });

  it("navigates with next, prev and goTo, and keeps the RangeError", async () => {
    const { book } = makeBook({ walkthrough: () => guided() });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    h.reader.next();
    await settle();
    h.reader.goTo(2);
    await settle();
    h.reader.prev();
    await settle();
    expect(h.positions()).toEqual([0, 1, 2, 1]);
    expect(() => h.reader.goTo(9)).toThrow(RangeError);
  });

  it("skips views whose pages are not in the book, and decides after that", async () => {
    const files = ["a.jpg", "b.jpg", "c.jpg"];
    const partial = makeBook({
      pages: ["a.jpg", "c.jpg"],
      walkthrough: () => guided(files),
    });
    const h = makeReader();
    await h.reader.load(partial.book);
    expect(h.reader.mode).toBe("guided");
    expect(h.reader.stepCount).toBe(2);

    const none = makeBook({
      pages: ["x.jpg", "y.jpg"],
      walkthrough: () => guided(files),
    });
    const h2 = makeReader();
    await h2.reader.load(none.book);
    expect(h2.reader.mode).toBe("page");
    expect(h2.loaded()[0]!.fallback).toEqual({ reason: "unplayable" });
    expect(none.sizeCalls).toEqual(["x.jpg", "y.jpg"]);
  });

  it("reports the walkthrough's parse issues", async () => {
    const json = walkthroughJson(["a.jpg"]);
    json.views.push({ pages: ["missing.jpg"], cells: [] });
    const { book } = makeBook({
      pages: ["a.jpg"],
      walkthrough: () => Promise.resolve(parse(json)),
    });
    const h = makeReader();
    await h.reader.load(book);
    const [event] = h.loaded();
    expect(event!.mode).toBe("guided");
    expect(event!.issues.length).toBeGreaterThan(0);
  });

  it("takes the reading direction from the walkthrough", async () => {
    const { book } = makeBook({
      walkthrough: () =>
        Promise.resolve(
          parse(walkthroughJson(["a.jpg"], { readingDirection: "rtl" })),
        ),
    });
    const h = makeReader();
    expect(h.reader.readingDirection).toBe("ltr");
    await h.reader.load(book);
    expect(h.reader.readingDirection).toBe("rtl");
  });
});

describe("page mode and fallbacks", () => {
  async function fallbackOf(walkthrough: BookOptions["walkthrough"]) {
    const { book } = makeBook({ walkthrough });
    const h = makeReader();
    await h.reader.load(book);
    expect(h.reader.mode).toBe("page");
    expect(h.reader.stepCount).toBe(3);
    return h.loaded()[0]!;
  }

  it("falls back when there is no walkthrough", async () => {
    const event = await fallbackOf(() => Promise.resolve(undefined));
    expect(event.fallback).toEqual({ reason: "no-walkthrough" });
    expect(event.issues).toEqual([]);
  });

  it("falls back when the walkthrough is invalid", async () => {
    const event = await fallbackOf(() =>
      Promise.resolve(parse({ format: "nope" })),
    );
    expect(event.fallback).toEqual({ reason: "invalid" });
    expect(event.issues.length).toBeGreaterThan(0);
  });

  it("falls back when the version is newer", async () => {
    const event = await fallbackOf(() =>
      Promise.resolve(parse(walkthroughJson(["a.jpg"], {}, "99.0"))),
    );
    expect(event.fallback).toEqual({ reason: "unsupported-version" });
  });

  it("falls back, with the cause, when reading the walkthrough rejects", async () => {
    const cause = new Error("boom");
    const event = await fallbackOf(() => Promise.reject(cause));
    expect(event.fallback).toEqual({ reason: "unreadable", cause });
    expect(event.issues).toEqual([]);
  });

  it("keeps the reading direction of an unplayable walkthrough", async () => {
    const { book } = makeBook({
      pages: ["x.jpg"],
      walkthrough: () =>
        Promise.resolve(
          parse(walkthroughJson(["a.jpg"], { readingDirection: "rtl" })),
        ),
    });
    const h = makeReader();
    await h.reader.load(book);
    expect(h.loaded()[0]!.fallback).toEqual({ reason: "unplayable" });
    expect(h.reader.readingDirection).toBe("rtl");
  });

  it("plays whole pages", async () => {
    const { book } = makeBook();
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    h.reader.next();
    await settle();
    expect(h.positions()).toEqual([0, 1]);
    expect(h.events.find((e) => e.type === "position")).toMatchObject({
      mode: "page",
      cellIndex: null,
      viewIndex: 0,
      files: ["a.jpg"],
    });
  });

  it("limits concurrent size reads and keeps page order", async () => {
    const pages = Array.from({ length: 20 }, (_, i) => `p${i}.jpg`);
    const gates = new Map(pages.map((p) => [p, deferred<Size>()]));
    const { book, sizeCalls, maxInFlight } = makeBook({
      pages,
      size: (path) => gates.get(path)!.promise,
    });
    const h = makeReader();
    const loading = h.reader.load(book);
    await settle();
    expect(sizeCalls).toHaveLength(6);

    // Finish in reverse order of start, within each batch.
    for (let round = 0; round < 40 && sizeCalls.length < 20; round++) {
      const open = sizeCalls.filter((p) => gates.has(p));
      for (const p of open.reverse()) {
        gates.get(p)!.resolve({ width: 100, height: 200 });
        gates.delete(p);
      }
      await settle();
    }
    for (const gate of gates.values())
      gate.resolve({ width: 100, height: 200 });
    await loading;

    expect(maxInFlight()).toBe(6);
    expect(h.reader.stepCount).toBe(20);
    h.reader.resize(400, 800, 1);
    await settle();
    h.reader.goTo(19);
    await settle();
    const last = h.events.filter((e) => e.type === "position").at(-1);
    expect(last).toMatchObject({ index: 19, files: ["p19.jpg"] });
    h.reader.goTo(7);
    await settle();
    expect(h.events.filter((e) => e.type === "position").at(-1)).toMatchObject({
      files: ["p7.jpg"],
    });
  });

  it("skips pages without a usable size, in page order, before loaded", async () => {
    const cause = new Error("corrupt");
    const results: Record<string, () => Promise<Size>> = {
      "a.jpg": () => Promise.resolve(undefined),
      "b.jpg": () => Promise.resolve({ width: 100, height: 200 }),
      "c.jpg": () => Promise.reject(cause),
      "d.jpg": () => Promise.resolve({ width: 0, height: 200 }),
      "e.jpg": () => Promise.resolve({ width: Infinity, height: 200 }),
    };
    const { book } = makeBook({
      pages: Object.keys(results),
      size: (path) => results[path]!(),
    });
    const h = makeReader();
    await h.reader.load(book);
    expect(h.events).toMatchObject([
      { type: "page-skipped", file: "a.jpg", cause: undefined },
      { type: "page-skipped", file: "c.jpg", cause },
      { type: "page-skipped", file: "d.jpg" },
      { type: "page-skipped", file: "e.jpg" },
      { type: "loaded", mode: "page", stepCount: 1 },
    ]);
  });

  it("opens a book with no usable pages with zero steps", async () => {
    const { book } = makeBook({ size: () => Promise.resolve(undefined) });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    expect(h.loaded()[0]).toMatchObject({ mode: "page", stepCount: 0 });
    expect(h.reader.mode).toBe("page");
    h.reader.next();
    h.reader.goTo(0);
    await settle();
    expect(h.positions()).toEqual([]);
  });

  it("opens a book with no pages at all", async () => {
    const { book } = makeBook({ pages: [] });
    const h = makeReader();
    await h.reader.load(book);
    expect(h.loaded()[0]).toMatchObject({ mode: "page", stepCount: 0 });
  });
});

describe("overlapping loads", () => {
  it("lets the newest win when the older one finishes last", async () => {
    const a = deferred<ParseResult | undefined>();
    const b = deferred<ParseResult | undefined>();
    const bookA = makeBook({ pages: ["a.jpg"], walkthrough: () => a.promise });
    const bookB = makeBook({ pages: ["b.jpg"], walkthrough: () => b.promise });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    const loadA = h.reader.load(bookA.book);
    const loadB = h.reader.load(bookB.book);
    b.resolve(undefined);
    await loadB;
    a.resolve(parse(walkthroughJson(["a.jpg"])));
    await loadA;
    await settle();

    expect(h.loaded()).toHaveLength(1);
    expect(h.reader.mode).toBe("page");
    expect(bookA.sizeCalls).toEqual([]);
    expect(bookA.pageReads).toEqual([]);
    expect(bookB.sizeCalls).toEqual(["b.jpg"]);
    expect(h.events.find((e) => e.type === "position")).toMatchObject({
      files: ["b.jpg"],
    });
  });

  it("destroys the current player as soon as a load starts", async () => {
    const first = makeBook({ walkthrough: () => guided() });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(first.book);
    await settle();
    expect(h.reader.index).toBe(0);

    const gate = deferred<ParseResult | undefined>();
    const pending = h.reader.load(
      makeBook({ walkthrough: () => gate.promise }).book,
    );
    expect(h.reader.mode).toBeNull();
    expect(h.reader.stepCount).toBe(0);
    expect(h.reader.index).toBeNull();
    expect(h.reader.readingDirection).toBe("ltr");
    const before = h.events.length;
    h.reader.next();
    await settle();
    expect(h.events).toHaveLength(before);
    gate.resolve(undefined);
    await pending;
  });

  it("stops starting size reads once superseded", async () => {
    const pages = Array.from({ length: 12 }, (_, i) => `p${i}.jpg`);
    const gates = new Map(pages.map((p) => [p, deferred<Size>()]));
    const slow = makeBook({ pages, size: (p) => gates.get(p)!.promise });
    const h = makeReader();
    const loadA = h.reader.load(slow.book);
    await settle();
    expect(slow.sizeCalls).toHaveLength(6);

    const fast = makeBook({ pages: ["z.jpg"] });
    await h.reader.load(fast.book);
    for (const gate of gates.values()) gate.resolve({ width: 1, height: 2 });
    await loadA;
    await settle();

    expect(slow.sizeCalls).toHaveLength(6);
    expect(h.loaded()).toHaveLength(1);
    expect(h.events.some((e) => e.type === "page-skipped")).toBe(false);
    expect(h.reader.stepCount).toBe(1);
  });

  it("stops quietly when destroyed while reading the walkthrough", async () => {
    const gate = deferred<ParseResult | undefined>();
    const { book, sizeCalls } = makeBook({ walkthrough: () => gate.promise });
    const h = makeReader();
    const loading = h.reader.load(book);
    h.reader.destroy();
    gate.resolve(undefined);
    await loading;
    await settle();
    expect(h.events).toEqual([]);
    expect(sizeCalls).toEqual([]);
    expect(h.reader.mode).toBeNull();
  });

  it("stops quietly when destroyed while reading sizes", async () => {
    const pages = Array.from({ length: 12 }, (_, i) => `p${i}.jpg`);
    const gates = new Map(pages.map((p) => [p, deferred<Size>()]));
    const { book, sizeCalls, pageReads } = makeBook({
      pages,
      size: (p) => gates.get(p)!.promise,
    });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    const loading = h.reader.load(book);
    await settle();
    h.reader.destroy();
    for (const gate of gates.values()) gate.resolve({ width: 1, height: 2 });
    await loading;
    await settle();
    expect(h.events).toEqual([]);
    expect(sizeCalls).toHaveLength(6);
    expect(pageReads).toEqual([]);
  });

  it("does nothing after destroy, and destroy is idempotent", async () => {
    const { book, walkthroughCalls } = makeBook({
      walkthrough: () => guided(),
    });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    h.reader.destroy();
    h.reader.destroy();
    const before = h.events.length;
    h.reader.next();
    h.reader.prev();
    h.reader.goTo(99);
    h.reader.resize(10, 10, 1);
    await h.reader.load(book);
    await settle();
    expect(walkthroughCalls()).toBe(1);
    expect(h.events).toHaveLength(before);
    expect(h.reader.mode).toBeNull();
    expect(h.reader.index).toBeNull();
  });
});

describe("callbacks", () => {
  it("lets a loaded callback start another load", async () => {
    const one = makeBook({ pages: ["a.jpg"] });
    const two = makeBook({ pages: ["b.jpg", "c.jpg"] });
    let again: Promise<void> | undefined;
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "loaded" && !again) again = h.reader.load(two.book);
      },
    });
    h.reader.resize(400, 800, 1);
    await h.reader.load(one.book);
    await again;
    await settle();

    expect(h.loaded().map((e) => e.stepCount)).toEqual([1, 2]);
    expect(h.reader.stepCount).toBe(2);
    expect(one.pageReads).toEqual([]);
    expect(h.positions()).toEqual([0]);
    expect(
      h.events
        .filter((e) => e.type === "position")
        .map((e) => (e as { files: readonly string[] }).files),
    ).toEqual([["b.jpg"]]);
  });

  it("lets a callback destroy the reader in loaded", async () => {
    const { book, pageReads } = makeBook();
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "loaded") h.reader.destroy();
      },
    });
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    expect(h.types()).toEqual(["loaded"]);
    expect(pageReads).toEqual([]);
  });

  it("lets a callback load again from page-skipped", async () => {
    const one = makeBook({
      pages: ["a.jpg"],
      size: () => Promise.resolve(undefined),
    });
    const two = makeBook({ pages: ["b.jpg"] });
    let again: Promise<void> | undefined;
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "page-skipped") again = h.reader.load(two.book);
      },
    });
    await h.reader.load(one.book);
    await again;
    expect(h.types()).toEqual(["page-skipped", "loaded"]);
    expect(h.reader.stepCount).toBe(1);
  });

  it("opens the book, delivers every event, then rethrows a callback error", async () => {
    const { book } = makeBook({
      size: (p) =>
        Promise.resolve(p === "a.jpg" ? undefined : { width: 1, height: 2 }),
    });
    const error = new Error("callback");
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "page-skipped") throw error;
      },
    });
    h.reader.resize(400, 800, 1);
    await expect(h.reader.load(book)).rejects.toBe(error);
    expect(h.types().slice(0, 2)).toEqual(["page-skipped", "loaded"]);
    expect(h.reader.mode).toBe("page");
    expect(h.reader.stepCount).toBe(2);
    await settle();
    expect(h.positions()).toEqual([0]);

    // The reader still works.
    h.reader.next();
    await settle();
    expect(h.reader.index).toBe(1);
  });
});

describe("canvas", () => {
  it("is not cleared by a first load", async () => {
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(makeBook().book);
    await settle();
    expect(h.canvasState.clears).toBe(0);
  });

  it("is cleared at once when a load replaces a shown book", async () => {
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(makeBook().book);
    await settle();
    const gate = deferred<ParseResult | undefined>();
    const pending = h.reader.load(
      makeBook({ walkthrough: () => gate.promise }).book,
    );
    expect(h.canvasState.clears).toBe(1);
    gate.resolve(undefined);
    await pending;
  });

  it("stays cleared after a zero-step book replaces a shown one", async () => {
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(makeBook().book);
    await settle();
    await h.reader.load(makeBook({ pages: [] }).book);
    await settle();
    expect(h.canvasState.clears).toBe(1);
    expect(h.reader.stepCount).toBe(0);
  });
});

describe("resize", () => {
  it("applies a size given before the load", async () => {
    const { book } = makeBook();
    const h = makeReader();
    h.reader.resize(400, 800, 2);
    await h.reader.load(book);
    await settle();
    expect(h.sizes).toEqual([[400, 800, 2]]);
    expect(h.positions()).toEqual([0]);
  });

  it("applies a size given during the load", async () => {
    const gate = deferred<ParseResult | undefined>();
    const { book } = makeBook({ walkthrough: () => gate.promise });
    const h = makeReader();
    const loading = h.reader.load(book);
    h.reader.resize(300, 600, 1);
    gate.resolve(undefined);
    await loading;
    await settle();
    expect(h.sizes).toEqual([[300, 600, 1]]);
    expect(h.positions()).toEqual([0]);
  });

  it("keeps the size for the next book", async () => {
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(makeBook().book);
    await h.reader.load(makeBook().book);
    await settle();
    expect(h.sizes).toEqual([
      [400, 800, 1],
      [400, 800, 1],
    ]);
  });

  it("remembers a hidden size", async () => {
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    h.reader.resize(0, 0, 1);
    await h.reader.load(makeBook().book);
    await settle();
    expect(h.sizes).toEqual([]);
    expect(h.events.map((e) => e.type)).toEqual(["loaded"]);
    h.reader.resize(400, 800, 1);
    await settle();
    expect(h.positions()).toEqual([0]);
  });
});
