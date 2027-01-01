import { describe, expect, it, vi } from "vitest";
import { parseWalkthrough, type ParseResult } from "@panelwalker/format";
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
    format: "comic-walkthrough",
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
  /** Page reads wait until `releasePages`. */
  gatePages?: boolean;
  /** Reads of these pages reject; the set may change during a test. */
  failPages?: Set<string>;
}

function makeBook(options: BookOptions = {}) {
  const pages = options.pages ?? ["a.jpg", "b.jpg", "c.jpg"];
  const sizeCalls: string[] = [];
  const pageReads: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let walkthroughCalls = 0;
  const gated: (() => void)[] = [];
  const book: ReaderBook = {
    pages: pages.map((path) => ({ path })),
    readPage(path) {
      pageReads.push(path);
      if (options.failPages?.has(path)) {
        return Promise.reject(new Error(`read ${path}`));
      }
      const blob = new Blob([path]);
      if (!options.gatePages) return Promise.resolve(blob);
      return new Promise<Blob>((resolve) => gated.push(() => resolve(blob)));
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
    releasePages: async () => {
      for (const release of gated.splice(0)) release();
      await settle();
    },
    walkthroughCalls: () => walkthroughCalls,
  };
}

function makeReader(options: Partial<ReaderOptions> = {}) {
  const events: ReaderEvent[] = [];
  const sizes: [number, number, number][] = [];
  /** The number of layers of each frame that reached the renderer. */
  const frames: number[] = [];
  /** The camera of each frame that reached the renderer. */
  const cameras: Parameters<Renderer["render"]>[0]["camera"][] = [];
  const renderer: Renderer = {
    resize: (viewport, ratio) =>
      sizes.push([viewport.width, viewport.height, ratio]),
    render: (frame) => {
      frames.push(frame.layers.length);
      cameras.push(frame.camera);
    },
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
    // Pages whose header has no size fail to decode unless a test says so.
    decodeWhole: () => Promise.reject(new Error("no whole-page decode")),
    onEvent: (event) => events.push(event),
    // The test clock below never runs a frame, so a switch could not finish;
    // the animation has its own tests, with a clock that does.
    modeSwitchMs: 0,
    ...options,
  });
  const types = () => events.map((e) => e.type);
  /** The files of the `error` events. */
  const errors = () =>
    events.flatMap((e) => (e.type === "error" ? [e.file] : []));
  const positions = () =>
    events.flatMap((e) => (e.type === "position" ? [e.index] : []));
  const loaded = () => events.flatMap((e) => (e.type === "loaded" ? [e] : []));
  return {
    reader,
    canvasState,
    events,
    sizes,
    frames,
    cameras,
    types,
    errors,
    positions,
    loaded,
  };
}

const guided = (files = ["a.jpg", "b.jpg", "c.jpg"]) =>
  Promise.resolve(parse(walkthroughJson(files)));

describe("guided mode", () => {
  it("opens from the walkthrough, and reads the page sizes", async () => {
    const { book, sizeCalls } = makeBook({ walkthrough: () => guided() });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();

    expect(sizeCalls).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(h.reader.mode).toBe("guided");
    expect(h.reader.stepCount).toBe(3);
    expect(h.loaded()).toEqual([
      {
        type: "loaded",
        mode: "guided",
        stepCount: 3,
        issues: [],
        fallback: null,
        suggestPageMode: false,
      },
    ]);
    expect(h.events[0]!.type).toBe("loaded");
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

  it("counts pages without a usable size, and skips them when turned to", async () => {
    const cause = new Error("corrupt");
    const results: Record<string, () => Promise<Size>> = {
      "a.jpg": () => Promise.resolve({ width: 100, height: 200 }),
      "b.jpg": () => Promise.resolve(undefined),
      "c.jpg": () => Promise.reject(cause),
      "d.jpg": () => Promise.resolve({ width: 0, height: 200 }),
      "e.jpg": () => Promise.resolve({ width: 100, height: 200 }),
    };
    const { book } = makeBook({
      pages: Object.keys(results),
      size: (path) => results[path]!(),
    });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    expect(h.reader.stepCount).toBe(5);
    expect(h.errors()).toEqual([]);
    h.reader.next();
    await settle();
    expect(h.events.filter((e) => e.type === "error")).toMatchObject([
      { file: "b.jpg", cause: { message: "no whole-page decode" } },
      { file: "c.jpg", cause },
      { file: "d.jpg" },
    ]);
    expect(h.positions()).toEqual([0, 4]);
    expect(h.reader.stepCount).toBe(5);
  });

  it("shows nothing for a book with no usable pages", async () => {
    const { book } = makeBook({ size: () => Promise.resolve(undefined) });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    expect(h.loaded()[0]).toMatchObject({ mode: "page", stepCount: 3 });
    expect(h.errors()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    // How a host learns that nothing can be shown.
    expect(h.events.at(-1)).toMatchObject({ type: "loading", loading: false });
    expect(h.reader.index).toBeNull();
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
    expect(h.loaded()).toHaveLength(2);
    expect(h.errors()).toEqual([]);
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
    expect(h.types()).toEqual(["loaded", "loading"]);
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

  it("lets a callback load again from error", async () => {
    const one = makeBook({
      pages: ["a.jpg"],
      size: () => Promise.resolve(undefined),
    });
    const two = makeBook({ pages: ["b.jpg"] });
    let again: Promise<void> | undefined;
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "error") again = h.reader.load(two.book);
      },
    });
    h.reader.resize(400, 800, 1);
    await h.reader.load(one.book);
    await settle();
    await again;
    await settle();
    expect(h.loaded()).toHaveLength(2);
    expect(h.positions()).toEqual([0]);
    expect(h.reader.stepCount).toBe(1);
  });

  it("opens the book, delivers every event, then rethrows a callback error", async () => {
    const { book } = makeBook();
    const error = new Error("callback");
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "loaded") throw error;
      },
    });
    h.reader.resize(400, 800, 1);
    await expect(h.reader.load(book)).rejects.toBe(error);
    expect(h.reader.mode).toBe("page");
    await settle();
    expect(h.positions()).toEqual([0]);

    // The reader still works.
    h.reader.next();
    await settle();
    expect(h.reader.index).toBe(1);
  });

  it("reports a callback error from a size that arrives later, and keeps measuring", async () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    try {
      const { book, sizeCalls } = makeBook({
        pages: Array.from({ length: 9 }, (_, i) => `p${i}.jpg`),
        size: (p) =>
          Promise.resolve(p === "p0.jpg" ? undefined : { width: 1, height: 2 }),
      });
      const error = new Error("callback");
      const h = makeReader({
        onEvent: (event) => {
          h.events.push(event);
          if (event.type === "error") throw error;
        },
      });
      h.reader.resize(400, 800, 1);
      await h.reader.load(book);
      await settle();
      expect(reported.mock.calls).toEqual([[error]]);
      expect(sizeCalls).toHaveLength(9);
      expect(h.positions()).toEqual([1]);
    } finally {
      vi.unstubAllGlobals();
    }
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
    expect(h.types()).toEqual(["loaded"]);
    h.reader.resize(400, 800, 1);
    await settle();
    expect(h.positions()).toEqual([0]);
  });
});

// Six pages. Guided steps: 0 and 1 on p1; 2 (left cell) and 3 (right cell) on
// the spread p2 + p3; 4 (the whole view) on p4. p0 and p5 have no step.
const BOOK_PAGES = ["p0", "p1", "p2", "p3", "p4", "p5"];

function guidedJson(direction: "ltr" | "rtl" = "ltr") {
  const cell = (x: number) => ({
    shape: { type: "rect", x, y: 0.2, w: 0.1, h: 0.1 },
  });
  return {
    format: "comic-walkthrough",
    version: "0.1",
    readingDirection: direction,
    pages: ["p1", "p2", "p3", "p4"].map((file) => ({
      file,
      width: 1000,
      height: 2000,
    })),
    views: [
      { pages: ["p1"], cells: [cell(0.1), cell(0.3)] },
      { pages: ["p2", "p3"], cells: [cell(0.1), cell(0.7)] },
      { pages: ["p4"], cells: [] },
    ],
  };
}

function guidedBook(options: BookOptions & { direction?: "ltr" | "rtl" } = {}) {
  const { direction, ...rest } = options;
  return makeBook({
    pages: BOOK_PAGES,
    walkthrough: () => Promise.resolve(parse(guidedJson(direction))),
    ...rest,
  });
}

type Harness = ReturnType<typeof makeReader>;

async function opened(options: Parameters<typeof guidedBook>[0] = {}) {
  const b = guidedBook(options);
  const h = makeReader();
  h.reader.resize(400, 800, 1);
  await h.reader.load(b.book);
  await settle();
  return { ...h, ...b };
}

const lastPosition = (h: Harness) =>
  h.events.filter((e) => e.type === "position").at(-1);

/** Moves to a step and lets it show. */
async function go(h: Harness, step: number) {
  h.reader.goTo(step);
  await settle();
}

/** Switches and lets the new player show its first step. */
async function switchTo(h: Harness, mode: "guided" | "page") {
  await h.reader.setMode(mode);
  await settle();
}

describe("goToPage", () => {
  it("goes to the page in page mode", async () => {
    const h = await opened();
    await switchTo(h, "page");
    expect(h.reader.goToPage(5)).toBe(true);
    await settle();
    expect(lastPosition(h)).toMatchObject({ index: 5, files: ["p5"] });
    expect(h.reader.pageIndex).toBe(5);
  });

  it("goes to the page's first step in guided mode, on a spread too", async () => {
    const h = await opened();
    await go(h, 1);
    for (const [page, step] of [
      [3, 3],
      [2, 2],
      [4, 4],
      [1, 0],
    ] as const) {
      expect(h.reader.goToPage(page)).toBe(true);
      await settle();
      expect(h.reader.index).toBe(step);
      expect(h.reader.pageIndex).toBe(page);
    }
    expect(h.reader.mode).toBe("guided");
  });

  it("stays put for a page guided mode never shows", async () => {
    const h = await opened();
    await go(h, 3);
    const before = h.events.length;
    expect(h.reader.goToPage(0)).toBe(false);
    expect(h.reader.goToPage(5)).toBe(false);
    await settle();
    expect(h.reader.index).toBe(3);
    expect(h.events).toHaveLength(before);
  });

  it("skips a page left out of the walkthrough, which page mode shows", async () => {
    const json = walkthroughJson(["a.jpg", "b.jpg", "c.jpg"]);
    json.views.splice(1, 1); // `pages` still lists b.jpg, as the editor leaves it.
    const h = await opened({
      pages: ["a.jpg", "b.jpg", "c.jpg"],
      walkthrough: () => Promise.resolve(parse(json)),
    });
    h.reader.next();
    await settle();
    expect(lastPosition(h)).toMatchObject({ files: ["c.jpg"] });
    await go(h, 0);
    await switchTo(h, "page");
    h.reader.next();
    await settle();
    expect(lastPosition(h)).toMatchObject({ files: ["b.jpg"] });
  });

  it("rejects an index that is not a page", async () => {
    const h = await opened();
    for (const bad of [-1, 6, 1.5, NaN]) {
      expect(() => h.reader.goToPage(bad)).toThrow(RangeError);
    }
  });

  it("counts the book's pages in both modes", async () => {
    const h = await opened();
    expect(h.reader.pageCount).toBe(6);
    expect(h.reader.pageIndex).toBe(1);
    await switchTo(h, "page");
    expect(h.reader.pageCount).toBe(6);
    expect(h.reader.pageIndex).toBe(1);
  });

  it("does nothing with no book, or one without pages", async () => {
    const h = makeReader();
    expect(h.reader.goToPage(0)).toBe(false);
    expect(h.reader.pageCount).toBe(0);
    expect(h.reader.pageIndex).toBeNull();
    await h.reader.load(makeBook({ pages: [] }).book);
    expect(h.reader.pageCount).toBe(0);
    expect(h.reader.pageIndex).toBeNull();
  });
});

describe("setMode", () => {
  it("resumes the exact cell after a round trip", async () => {
    const h = await opened();
    await go(h, 1);
    await switchTo(h, "page");
    expect(h.reader.mode).toBe("page");
    expect(h.reader.stepCount).toBe(6);
    expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p1"] });
    await switchTo(h, "guided");
    expect(lastPosition(h)).toMatchObject({
      mode: "guided",
      index: 1,
      cellIndex: 1,
    });
  });

  it("lands on the first step of the page after paging away", async () => {
    const h = await opened();
    await go(h, 1);
    await switchTo(h, "page");
    h.reader.next();
    await settle();
    await switchTo(h, "guided");
    expect(lastPosition(h)).toMatchObject({ index: 2, files: ["p2", "p3"] });
  });

  it("resumes the exact step after paging away and back", async () => {
    const h = await opened();
    await go(h, 1);
    await switchTo(h, "page");
    h.reader.next();
    await settle();
    h.reader.prev();
    await settle();
    await switchTo(h, "guided");
    expect(lastPosition(h)).toMatchObject({ index: 1 });
  });

  it("maps spread steps to pages by their layout, left to right and right to left", async () => {
    const ltr = await opened();
    await go(ltr, 3);
    await switchTo(ltr, "page");
    expect(lastPosition(ltr)).toMatchObject({ files: ["p3"] });
    ltr.reader.prev();
    await settle();
    await switchTo(ltr, "guided");
    expect(lastPosition(ltr)).toMatchObject({ index: 2 });

    const rtl = await opened({ direction: "rtl" });
    await go(rtl, 3);
    await switchTo(rtl, "page");
    expect(lastPosition(rtl)).toMatchObject({ files: ["p2"] });
    rtl.reader.next();
    await settle();
    await switchTo(rtl, "guided");
    expect(lastPosition(rtl)).toMatchObject({ index: 2 });
    expect(rtl.reader.readingDirection).toBe("rtl");
  });

  it("finds a step for pages that have none, forward and backward", async () => {
    const h = await opened();
    await switchTo(h, "page");
    h.reader.prev();
    await settle();
    expect(lastPosition(h)).toMatchObject({ files: ["p0"] });
    await switchTo(h, "guided");
    expect(lastPosition(h)).toMatchObject({ index: 0 });

    await go(h, 4);
    await switchTo(h, "page");
    h.reader.next();
    await settle();
    expect(lastPosition(h)).toMatchObject({ files: ["p5"] });
    await switchTo(h, "guided");
    expect(lastPosition(h)).toMatchObject({ index: 4 });
  });

  it("uses the step the player was started at until it shows one", async () => {
    const h = await opened();
    await go(h, 3);
    h.reader.resize(0, 0, 1);
    await switchTo(h, "page");
    expect(h.reader.index).toBeNull();
    await switchTo(h, "guided");
    h.reader.resize(400, 800, 1);
    await settle();
    expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 3 });
  });

  it("lands where the reader is when the switch is asked", async () => {
    const h = await opened();
    await go(h, 2);
    await switchTo(h, "page");
    expect(h.reader.mode).toBe("page");
    expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p2"] });
  });

  it("ends in guided, with no mode event, when switched back at once", async () => {
    const h = await opened({ size: () => Promise.resolve(undefined) });
    const toPage = h.reader.setMode("page");
    const toGuided = h.reader.setMode("guided");
    await Promise.all([toPage, toGuided]);
    await settle();
    expect(h.reader.mode).toBe("guided");
    expect(h.events.some((e) => e.type === "mode")).toBe(false);
    expect(h.errors()).toEqual([]);
  });

  it("reads the sizes once, at load, and not again over toggles", async () => {
    const h = await opened();
    expect(h.sizeCalls).toHaveLength(6);
    const first = h.reader.setMode("page");
    await h.reader.setMode("guided");
    const second = h.reader.setMode("page");
    await Promise.all([first, second]);
    await settle();
    expect(h.events.filter((e) => e.type === "mode")).toEqual([
      { type: "mode", mode: "page", stepCount: 6 },
    ]);
    await switchTo(h, "guided");
    await switchTo(h, "page");
    await switchTo(h, "guided");
    expect(h.sizeCalls).toHaveLength(6);
  });

  it("emits the mode event after the getters change and before the new player's events", async () => {
    const seen: unknown[] = [];
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "mode") {
          seen.push([h.reader.mode, h.reader.stepCount, h.reader.index]);
        }
      },
    });
    h.reader.resize(400, 800, 1);
    await h.reader.load(guidedBook().book);
    await settle();
    h.events.length = 0;
    await switchTo(h, "page");
    expect(seen).toEqual([["page", 6, null]]);
    expect(h.types()[0]).toBe("mode");
    expect(h.types()).toContain("position");
  });

  it("does nothing with no book, during a load, after destroy, for the current mode, or for guided without a walkthrough", async () => {
    const h = makeReader();
    await h.reader.setMode("page");
    expect(h.reader.mode).toBeNull();

    const gate = deferred<ParseResult | undefined>();
    const loading = h.reader.load(
      guidedBook({ walkthrough: () => gate.promise }).book,
    );
    await h.reader.setMode("page");
    gate.resolve(parse(guidedJson()));
    await loading;
    expect(h.reader.mode).toBe("guided");
    expect(h.events.some((e) => e.type === "mode")).toBe(false);

    await h.reader.setMode("guided");
    expect(h.events.some((e) => e.type === "mode")).toBe(false);

    const plain = makeReader();
    await plain.reader.load(makeBook().book);
    expect(plain.reader.canGuide).toBe(false);
    await plain.reader.setMode("guided");
    expect(plain.reader.mode).toBe("page");
    expect(plain.events.some((e) => e.type === "mode")).toBe(false);

    h.reader.destroy();
    await h.reader.setMode("page");
    expect(h.events.some((e) => e.type === "mode")).toBe(false);
  });

  it("reports canGuide", async () => {
    const h = makeReader();
    expect(h.reader.canGuide).toBe(false);
    const gate = deferred<ParseResult | undefined>();
    const loading = h.reader.load(
      guidedBook({ walkthrough: () => gate.promise }).book,
    );
    expect(h.reader.canGuide).toBe(false);
    gate.resolve(parse(guidedJson()));
    await loading;
    expect(h.reader.canGuide).toBe(true);
    await h.reader.setMode("page");
    expect(h.reader.canGuide).toBe(true);
    h.reader.destroy();
    expect(h.reader.canGuide).toBe(false);
  });

  it("stops quietly when a load starts during the switch", async () => {
    const h = await opened();
    const other = makeBook({ pages: ["z.jpg"] });
    h.events.length = 0;
    const switching = h.reader.setMode("page");
    const loading = h.reader.load(other.book);
    await Promise.all([switching, loading]);
    await settle();
    expect(h.events.some((e) => e.type === "mode")).toBe(false);
    expect(h.reader.mode).toBe("page");
    expect(h.reader.stepCount).toBe(1);
    expect(h.sizeCalls).toHaveLength(6);
  });

  it("stops quietly when destroyed during the switch", async () => {
    const h = await opened();
    h.events.length = 0;
    const switching = h.reader.setMode("page");
    h.reader.destroy();
    await switching;
    await settle();
    expect(h.events).toEqual([]);
    expect(h.reader.mode).toBeNull();
  });

  it("stops starting size reads after a load or destroy", async () => {
    const pages = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const gates = new Map(pages.map((p) => [p, deferred<Size>()]));
    const b = makeBook({
      pages,
      size: (p) => gates.get(p)!.promise,
      walkthrough: () =>
        Promise.resolve(
          parse({
            ...guidedJson(),
            pages: [{ file: "p0", width: 1, height: 2 }],
            views: [{ pages: ["p0"], cells: [] }],
          }),
        ),
    });
    const h = makeReader();
    const loading = h.reader.load(b.book);
    await settle();
    expect(b.sizeCalls).toHaveLength(6);
    h.reader.destroy();
    for (const gate of gates.values()) gate.resolve({ width: 1, height: 2 });
    await loading;
    await settle();
    expect(b.sizeCalls).toHaveLength(6);
  });

  it("does not read sizes again after a cancelled switch", async () => {
    const h = await opened();
    const first = h.reader.setMode("page");
    await h.reader.setMode("guided");
    await first;
    await settle();
    expect(h.reader.mode).toBe("guided");
    const calls = h.sizeCalls.length;
    await switchTo(h, "page");
    expect(h.sizeCalls).toHaveLength(calls);
    expect(h.reader.mode).toBe("page");
  });

  describe("pages without a size", () => {
    const noSize =
      (...skip: string[]) =>
      (p: string): Promise<Size> =>
        Promise.resolve(
          skip.includes(p) ? undefined : { width: 1000, height: 2000 },
        );

    it("keeps them in the page count, without a word until turned to", async () => {
      const h = await opened({ size: noSize("p2") });
      await switchTo(h, "page");
      expect(h.reader.stepCount).toBe(6);
      expect(h.errors()).toEqual([]);
    });

    it("lands on the next usable page when the page was skipped", async () => {
      const h = await opened({ size: noSize("p2") });
      await go(h, 2);
      await switchTo(h, "page");
      expect(h.errors()).toEqual(["p2"]);
      expect(lastPosition(h)).toMatchObject({ files: ["p3"] });
    });

    it("lands on the closest earlier page when none follows", async () => {
      const h = await opened({ size: noSize("p4", "p5") });
      await go(h, 4);
      await switchTo(h, "page");
      expect(lastPosition(h)).toMatchObject({ files: ["p3"] });
    });

    it("stays in guided mode when no page has a size", async () => {
      const h = await opened({ size: noSize(...BOOK_PAGES) });
      h.events.length = 0;
      await switchTo(h, "page");
      expect(h.errors()).toEqual(["p1"]);
      expect(h.types()).toEqual(["error"]);
      expect(h.reader.mode).toBe("guided");
      h.reader.next();
      await settle();
      expect(h.reader.index).toBe(1);
    });
  });

  it("delivers every event, then rethrows a callback error from a switch", async () => {
    const error = new Error("callback");
    const h = makeReader({
      onEvent: (event) => {
        h.events.push(event);
        if (event.type === "mode") throw error;
      },
    });
    h.reader.resize(400, 800, 1);
    await h.reader.load(guidedBook().book);
    await settle();
    await expect(h.reader.setMode("page")).rejects.toBe(error);
    await settle();
    expect(h.reader.mode).toBe("page");
    expect(lastPosition(h)).toMatchObject({ mode: "page" });
    h.reader.next();
    await settle();
    expect(h.reader.index).toBe(2);
  });

  describe("suggestPageMode", () => {
    async function suggested(present: string[]) {
      const h = makeReader();
      const json = guidedJson();
      // Four views of one page each; the pages in `present` are in the book.
      const names = ["q0", "q1", "q2", "q3"];
      const book = makeBook({
        pages: present,
        walkthrough: () =>
          Promise.resolve(
            parse({
              ...json,
              pages: names.map((file) => ({ file, width: 1, height: 2 })),
              views: names.map((file) => ({
                pages: [file],
                cells: [json.views[0]!.cells[0]],
              })),
            }),
          ),
      });
      await h.reader.load(book.book);
      return h.loaded()[0]!;
    }

    it("is false at exactly half of the views without steps", async () => {
      expect(await suggested(["q0", "q1"])).toMatchObject({
        mode: "guided",
        suggestPageMode: false,
      });
    });

    it("is true above half", async () => {
      expect(await suggested(["q0"])).toMatchObject({
        mode: "guided",
        suggestPageMode: true,
      });
    });

    it("is false with every view playable and in page mode", async () => {
      expect(await suggested(["q0", "q1", "q2", "q3"])).toMatchObject({
        suggestPageMode: false,
      });
      const h = makeReader();
      await h.reader.load(makeBook().book);
      expect(h.loaded()[0]!.suggestPageMode).toBe(false);
    });
  });

  describe("without a blank flash", () => {
    it("drops layer-less frames on a switch until the first real frame", async () => {
      const h = await opened({ gatePages: true });
      await h.releasePages();
      await settle();
      h.frames.length = 0;
      await h.reader.setMode("page");
      await settle();
      expect(h.frames).toEqual([]);
      await h.releasePages();
      expect(h.frames[0]).toBeGreaterThan(0);
      expect(h.frames).not.toContain(0);
    });

    it("draws the background on load", async () => {
      const h = await opened({ gatePages: true });
      await h.releasePages();
      h.frames.length = 0;
      const next = guidedBook({ gatePages: true });
      await h.reader.load(next.book);
      await settle();
      expect(h.frames).toEqual([0]);
    });

    it("stops holding when the size changes", async () => {
      const h = await opened({ gatePages: true });
      await h.releasePages();
      h.frames.length = 0;
      await h.reader.setMode("page");
      await settle();
      expect(h.frames).toEqual([]);
      h.reader.resize(500, 900, 1);
      expect(h.frames).toEqual([0]);
    });
  });
});

describe("a switch keeps moves still loading", () => {
  async function loadedGated() {
    const b = guidedBook({ gatePages: true });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    return { ...h, ...b };
  }

  it("lands on a step set with goTo straight after load, and back", async () => {
    const h = await loadedGated();
    h.reader.goTo(3);
    expect(h.reader.index).toBeNull();
    await h.reader.setMode("page");
    await h.releasePages();
    await h.releasePages();
    expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p3"] });

    // Back at once: the exact step that was heading, not the one shown.
    await h.reader.setMode("guided");
    await h.releasePages();
    await h.releasePages();
    expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 3 });
  });

  it("lands on the step several next() calls are loading", async () => {
    const h = await loadedGated();
    // The neighbouring view loads after the first.
    for (let i = 0; i < 3; i++) await h.releasePages();
    for (let i = 0; i < 4; i++) h.reader.next();
    await settle();
    expect(h.reader.index).toBe(3);
    await h.reader.setMode("page");
    await h.releasePages();
    await h.releasePages();
    expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p4"] });
  });

  it("lands on the page a page-mode move is loading", async () => {
    const h = await loadedGated();
    await h.releasePages();
    await h.reader.setMode("page");
    await h.releasePages();
    await h.releasePages();
    h.reader.goTo(5);
    await settle();
    expect(h.reader.index).not.toBe(5);
    await h.reader.setMode("guided");
    await h.releasePages();
    await h.releasePages();
    // p5 has no step; the closest earlier page with one is p4.
    expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 4 });
  });
});

describe("pages whose header gives no size", () => {
  const noHeader = () => Promise.resolve(undefined);

  function wholeDecoder(
    options: { gate?: boolean; fail?: unknown; size?: Size } = {},
  ) {
    const log = { calls: 0, active: 0, maxActive: 0, closed: 0, opened: 0 };
    const gates: Deferred<void>[] = [];
    const decodeWhole = async () => {
      log.calls++;
      log.maxActive = Math.max(log.maxActive, ++log.active);
      try {
        if (options.gate) {
          const gate = deferred<void>();
          gates.push(gate);
          await gate.promise;
        }
        if (options.fail) throw options.fail;
      } catch (error) {
        log.active--;
        throw error;
      }
      log.opened++;
      const { width, height } = options.size ?? { width: 100, height: 200 };
      return {
        width,
        height,
        close() {
          log.closed++;
          log.active--;
        },
      };
    };
    const releaseAll = async () => {
      for (let round = 0; round < 40; round++) {
        for (const gate of gates.splice(0)) gate.resolve();
        await settle();
      }
    };
    return { log, decodeWhole, releaseAll };
  }

  it("opens a book whose pages all lack a header size, closing every bitmap", async () => {
    const d = wholeDecoder();
    const { book } = makeBook({ size: noHeader });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    await h.reader.load(book);
    await settle();
    expect(h.types()).toEqual(["loaded"]);
    expect(h.reader.stepCount).toBe(3);
    expect(d.log).toMatchObject({ calls: 3, opened: 3, closed: 3, active: 0 });
  });

  it("decodes at most two pages at a time, apart from the header reads", async () => {
    const pages = Array.from({ length: 10 }, (_, i) => `p${i}.jpg`);
    const d = wholeDecoder({ gate: true });
    const b = makeBook({ pages, size: noHeader });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    const loading = h.reader.load(b.book);
    await settle();
    // Every header was read while two decodes are stuck.
    expect(b.sizeCalls).toHaveLength(10);
    expect(d.log.active).toBe(2);
    await d.releaseAll();
    await loading;
    expect(d.log.calls).toBe(10);
    expect(d.log.maxActive).toBe(2);
    expect(h.reader.stepCount).toBe(10);
  });

  it("never decodes a page whose header gave a size, or whose header read rejected", async () => {
    const d = wholeDecoder();
    const cause = new Error("corrupt");
    const { book } = makeBook({
      size: (p) =>
        p === "b.jpg"
          ? Promise.reject(cause)
          : Promise.resolve({ width: 10, height: 20 }),
    });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    expect(d.log.calls).toBe(0);
    h.reader.next();
    await settle();
    expect(h.events.find((e) => e.type === "error")).toMatchObject({
      file: "b.jpg",
      cause,
    });
  });

  it("skips a page whose fallback fails, with that cause", async () => {
    const cause = new Error("cannot decode");
    const d = wholeDecoder({ fail: cause });
    const { book } = makeBook({ size: noHeader });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    h.reader.resize(400, 800, 1);
    await h.reader.load(book);
    await settle();
    expect(h.events.filter((e) => e.type === "error")).toMatchObject(
      ["a.jpg", "b.jpg", "c.jpg"].map((file) => ({ file, cause })),
    );
    expect(d.log.active).toBe(0);
  });

  it("skips a page whose read fails, and one that decodes to no size", async () => {
    const read = makeBook({
      size: noHeader,
      failPages: new Set(["a.jpg"]),
    });
    const d = wholeDecoder({ size: { width: 0, height: 0 } });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    h.reader.resize(400, 800, 1);
    await h.reader.load(read.book);
    await settle();
    expect(h.events.filter((e) => e.type === "error")).toMatchObject([
      { file: "a.jpg", cause: { message: "read a.jpg" } },
      { file: "b.jpg", cause: undefined },
      { file: "c.jpg", cause: undefined },
    ]);
    expect(d.log).toMatchObject({ calls: 2, closed: 2 });
  });

  it("does not decode after destroy during the read", async () => {
    const d = wholeDecoder();
    const b = makeBook({ size: noHeader, gatePages: true });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    const loading = h.reader.load(b.book);
    await settle();
    expect(b.pageReads.length).toBeGreaterThan(0);
    h.reader.destroy();
    await b.releasePages();
    await loading;
    expect(d.log.calls).toBe(0);
    expect(h.types()).toEqual(["loaded"]);
  });

  it("closes the bitmap of a decode that finishes after destroy", async () => {
    const d = wholeDecoder({ gate: true });
    const b = makeBook({ size: noHeader });
    const h = makeReader({ decodeWhole: d.decodeWhole });
    const loading = h.reader.load(b.book);
    await settle();
    expect(d.log.calls).toBe(2);
    h.reader.destroy();
    await d.releaseAll();
    await loading;
    expect(d.log).toMatchObject({ calls: 2, opened: 2, closed: 2, active: 0 });
    expect(h.types()).toEqual(["loaded"]);
  });
});

describe("a switch that cannot show anything", () => {
  it("clears the old picture when every page of the new mode fails", async () => {
    const failPages = new Set<string>();
    const h = await opened({ failPages });
    const before = h.canvasState.clears;
    for (const p of BOOK_PAGES) failPages.add(p);
    await h.reader.setMode("page");
    await settle();
    await settle();
    expect(h.events.filter((e) => e.type === "error").length).toBeGreaterThan(
      0,
    );
    expect(h.reader.index).toBeNull();
    expect(h.canvasState.clears).toBe(before + 1);
  });

  it("keeps holding while another candidate is still pending", async () => {
    const failPages = new Set<string>();
    const h = await opened({ gatePages: true, failPages });
    await h.releasePages();
    h.frames.length = 0;
    const before = h.canvasState.clears;
    failPages.add("p1");
    await h.reader.setMode("page");
    await settle();
    expect(h.events.some((e) => e.type === "error")).toBe(true);
    expect(h.canvasState.clears).toBe(before);
    expect(h.frames).toEqual([]);
    await h.releasePages();
    expect(h.frames[0]).toBeGreaterThan(0);
    expect(h.canvasState.clears).toBe(before);
  });
});

describe("zoom", () => {
  const zoomEvents = (h: ReturnType<typeof makeReader>) =>
    h.events.flatMap((e) => (e.type === "zoom" ? [+e.factor.toFixed(6)] : []));

  async function open(h: ReturnType<typeof makeReader>, book = guidedBook()) {
    h.reader.resize(400, 800, 1);
    await h.reader.load(book.book);
    await settle();
  }

  it("zooms, pans, resets and reports the factor", async () => {
    const h = makeReader();
    await open(h);
    expect(h.reader.zoom).toBe(1);
    h.reader.zoomAt(200, 400, 2);
    h.reader.panBy(10, 10);
    expect(h.reader.zoom).toBeCloseTo(2, 6);
    h.reader.settleZoom();
    h.reader.resetZoom();
    expect(h.reader.zoom).toBe(1);
    expect(zoomEvents(h)).toEqual([2, 1]);
  });

  it("puts the camera where it is told, past the reading limits", async () => {
    const h = makeReader();
    await open(h);
    h.reader.setCamera({ center: [3, 3], zoom: 10 });
    expect(h.reader.restingTransform()!.zoom).toBe(10);
    expect(h.reader.restingTransform()!.viewToScreen([3, 3])).toEqual([
      200, 400,
    ]);
  });

  it("does nothing without a book", () => {
    const h = makeReader();
    h.reader.zoomAt(1, 1, 2);
    h.reader.panBy(1, 1);
    h.reader.setCamera({ center: [0, 0], zoom: 1 });
    h.reader.resetZoom();
    h.reader.settleZoom();
    expect(h.reader.zoom).toBe(1);
    expect(h.events).toEqual([]);
  });

  it("resets on step change", async () => {
    const h = makeReader();
    await open(h);
    h.reader.zoomAt(200, 400, 2);
    h.reader.next();
    expect(h.reader.zoom).toBe(1);
    expect(zoomEvents(h)).toEqual([2, 1]);
  });

  it("resets on a mode change", async () => {
    const h = makeReader();
    await open(h);
    h.reader.zoomAt(200, 400, 2);
    await h.reader.setMode("page");
    await settle();
    expect(h.reader.mode).toBe("page");
    expect(h.reader.zoom).toBe(1);
    expect(zoomEvents(h)).toEqual([2, 1]);
  });

  it("resets on loading another book", async () => {
    const h = makeReader();
    await open(h);
    h.reader.zoomAt(200, 400, 2);
    await h.reader.load(guidedBook().book);
    await settle();
    expect(h.reader.zoom).toBe(1);
    expect(zoomEvents(h)).toEqual([2, 1]);
  });

  it("reports the reset once for back-to-back loads", async () => {
    const h = makeReader();
    await open(h);
    h.reader.zoomAt(200, 400, 3);
    const gateB = deferred<ParseResult | undefined>();
    const gateC = deferred<ParseResult | undefined>();
    const loadB = h.reader.load(
      makeBook({ walkthrough: () => gateB.promise }).book,
    );
    const loadC = h.reader.load(
      makeBook({ walkthrough: () => gateC.promise }).book,
    );
    // Reported as the player is dropped, before either load finishes.
    expect(zoomEvents(h)).toEqual([3, 1]);
    gateB.resolve(undefined);
    gateC.resolve(undefined);
    await Promise.all([loadB, loadC]);
    await settle();
    expect(zoomEvents(h)).toEqual([3, 1]);
  });

  it("reports the reset even if the new load never finishes or fails", async () => {
    const h = makeReader();
    await open(h);
    h.reader.zoomAt(200, 400, 3);
    void h.reader.load(
      makeBook({ walkthrough: () => new Promise(() => {}) }).book,
    );
    expect(zoomEvents(h)).toEqual([3, 1]);

    let failNext = false;
    const seen: ReaderEvent[] = [];
    const failing = makeReader({
      onEvent: (event) => {
        seen.push(event);
        if (failNext && event.type === "loaded") throw new Error("host failed");
      },
    });
    await open(failing);
    failing.reader.zoomAt(200, 400, 3);
    failNext = true;
    await expect(failing.reader.load(guidedBook().book)).rejects.toThrow(
      "host failed",
    );
    await settle();
    expect(
      seen.flatMap((e) => (e.type === "zoom" ? [+e.factor.toFixed(6)] : [])),
    ).toEqual([3, 1]);
  });

  it("reports nothing when the dropped player was at fit", async () => {
    const h = makeReader();
    await open(h);
    await h.reader.load(guidedBook().book);
    await settle();
    expect(zoomEvents(h)).toEqual([]);
  });

  it("resets on resize", async () => {
    const h = makeReader();
    await open(h);
    h.reader.zoomAt(200, 400, 2);
    h.reader.resize(300, 500, 1);
    expect(h.reader.zoom).toBe(1);
    expect(zoomEvents(h)).toEqual([2, 1]);
  });

  it("works the same for a right-to-left book", async () => {
    const h = makeReader();
    await open(h, guidedBook({ direction: "rtl" }));
    h.reader.zoomAt(100, 100, 3);
    expect(h.reader.zoom).toBeCloseTo(3, 6);
    h.reader.next();
    expect(h.reader.zoom).toBe(1);
    expect(zoomEvents(h)).toEqual([3, 1]);
  });
});

describe("opening before the page sizes are known", () => {
  /** A book of `count` pages whose size reads wait for `give`. */
  function gated(count: number, walkthrough?: BookOptions["walkthrough"]) {
    const pages = Array.from({ length: count }, (_, i) => `p${i}`);
    const gates = new Map(pages.map((p) => [p, deferred<Size>()]));
    const b = makeBook({
      pages,
      walkthrough,
      size: (p) => gates.get(p)!.promise,
    });
    const give = async (...names: string[]) => {
      for (const name of names) {
        gates.get(name)!.resolve({ width: 1000, height: 2000 });
      }
      await settle();
    };
    return { ...b, pages, give };
  }
  const guidedSix = () => guided(BOOK_PAGES);

  it("shows the first page once its size is in, whatever the others do", async () => {
    const b = gated(20);
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    expect(h.loaded()).toMatchObject([{ mode: "page", stepCount: 20 }]);
    expect(h.positions()).toEqual([]);
    await b.give("p0");
    expect(h.positions()).toEqual([0]);
    expect(b.pageReads).toEqual(["p0"]);
  });

  it("shows a guided book without any size", async () => {
    const b = gated(6, guidedSix);
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    expect(h.positions()).toEqual([0]);
  });

  it("opens page mode at the start given, and measures outward from it", async () => {
    const b = gated(100);
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book, { start: { mode: "page", index: 50 } });
    expect(b.sizeCalls).toEqual(["p50", "p51", "p52", "p49", "p53", "p54"]);
    await b.give("p50");
    expect(h.positions()).toEqual([50]);
  });

  it("moves the measuring along on a jump, and waits for that page only", async () => {
    const b = gated(100);
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await b.give("p0");
    h.reader.goTo(70);
    await b.give("p1", "p2");
    expect(b.sizeCalls.slice(-2)).toEqual(["p70", "p71"]);
    await b.give("p70");
    expect(h.positions()).toEqual([0, 70]);
  });

  it("moves the measuring along in guided mode too", async () => {
    const files = Array.from({ length: 40 }, (_, i) => `p${i}`);
    const b = gated(40, () => guided(files));
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    h.reader.goTo(30);
    await b.give("p0");
    expect(b.sizeCalls.at(-1)).toBe("p30");
  });

  it("switches to page mode once the landing page is measured", async () => {
    const b = gated(6, guidedSix);
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    const switching = h.reader.setMode("page");
    await b.give("p1", "p2");
    expect(h.reader.mode).toBe("guided");
    // The reader moves on while the switch waits.
    h.reader.goTo(3);
    await b.give("p0");
    expect(h.reader.mode).toBe("guided");
    await b.give("p3");
    await switching;
    expect(h.reader.mode).toBe("page");
    expect(h.reader.index).toBe(3);
  });

  it("ends a switch that waits for a size when the book is replaced", async () => {
    const b = gated(6, guidedSix);
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    const switching = h.reader.setMode("page");
    await h.reader.load(makeBook({ pages: ["z.jpg"] }).book);
    await switching;
    expect(h.events.some((e) => e.type === "mode")).toBe(false);
    expect(h.reader.stepCount).toBe(1);
  });

  it("does the first switch to page mode without measuring again", async () => {
    let decodes = 0;
    const h = makeReader({
      decodeWhole: () => {
        decodes++;
        return Promise.resolve({ width: 5, height: 6, close() {} });
      },
    });
    const b = guidedBook({ size: () => Promise.resolve(undefined) });
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    expect(b.sizeCalls).toHaveLength(6);
    expect(decodes).toBe(6);
    await switchTo(h, "page");
    expect(h.reader.mode).toBe("page");
    expect(b.sizeCalls).toHaveLength(6);
    expect(decodes).toBe(6);
  });
});

describe("load start", () => {
  async function openAt(
    start: { mode: "guided" | "page"; index: number },
    walkthrough?: BookOptions["walkthrough"],
  ) {
    const { book } = makeBook({ walkthrough });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(book, { start });
    await settle();
    return h;
  }

  it("opens a guided book at the step", async () => {
    const h = await openAt({ mode: "guided", index: 2 }, () => guided());
    expect(h.positions()).toEqual([2]);
  });

  it("opens a guided book in page mode, with no fallback", async () => {
    const h = await openAt({ mode: "page", index: 1 }, () => guided());
    expect(h.loaded()).toMatchObject([
      { mode: "page", stepCount: 3, fallback: null },
    ]);
    expect(h.reader.canGuide).toBe(true);
    expect(h.positions()).toEqual([1]);
  });

  it("starts over when the book cannot be read in that mode", async () => {
    const h = await openAt({ mode: "guided", index: 2 });
    expect(h.reader.mode).toBe("page");
    expect(h.positions()).toEqual([0]);
  });

  it("clamps an index outside the book", async () => {
    const late = await openAt({ mode: "page", index: 99 });
    expect(late.positions()).toEqual([2]);
    const early = await openAt({ mode: "page", index: -1 });
    expect(early.positions()).toEqual([0]);
    const odd = await openAt({ mode: "page", index: 1.5 });
    expect(odd.positions()).toEqual([0]);
  });
});

describe("measureAtLoad: false", () => {
  it("loads a guided book without reading any sizes", async () => {
    const b = guidedBook();
    const h = makeReader({ measureAtLoad: false });
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    expect(h.reader.mode).toBe("guided");
    expect(b.sizeCalls).toEqual([]);
    expect(h.types()[0]).toBe("loaded");
  });

  it("reads the sizes at the first switch to page mode", async () => {
    const b = guidedBook({
      size: (p) =>
        p === "p2"
          ? Promise.reject(new Error("bad header"))
          : Promise.resolve({ width: 1000, height: 2000 }),
    });
    const h = makeReader({ measureAtLoad: false });
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    await h.reader.setMode("page");
    await settle();
    expect(b.sizeCalls).toHaveLength(BOOK_PAGES.length);
    expect(h.reader.mode).toBe("page");
  });

  it("still reads the sizes of a page-mode book", async () => {
    const { book, sizeCalls } = makeBook();
    const h = makeReader({ measureAtLoad: false });
    await h.reader.load(book);
    await settle();
    expect(sizeCalls).toHaveLength(3);
    expect(h.reader.mode).toBe("page");
  });
});

describe("double-tap", () => {
  // Transitions of 0 ms keep the camera settled after a move; the test clock
  // never advances.
  const instant = { transitionMs: 0 };
  const rect = (x: number, y: number, w = 0.1, h = 0.1) => ({
    shape: { type: "rect", x, y, w, h },
  });

  async function openJson(json: unknown) {
    const b = makeBook({
      pages: BOOK_PAGES,
      walkthrough: () => Promise.resolve(parse(json)),
    });
    const h = makeReader();
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    return h;
  }

  const base = (views: unknown[]) => ({
    ...guidedJson(),
    defaults: instant,
    views,
  });

  const settled = () => openJson({ ...guidedJson(), defaults: instant });

  const modeEvents = (h: Harness) => h.events.filter((e) => e.type === "mode");
  const zooms = (h: Harness) =>
    h.events.flatMap((e) => (e.type === "zoom" ? [e.factor] : []));

  describe("page mode", () => {
    // View units are page heights; p1 is 0.5 wide and fits the 400 x 800
    // canvas with a margin. Roughly, step 0 covers
    // x 80..160 and step 1 x 240..320 (y 160..240) of the 400 x 800 canvas.
    it("starts guided mode at the tapped cell", async () => {
      const h = await settled();
      await switchTo(h, "page");
      expect(h.reader.index).toBe(1);
      expect(h.reader.doubleTapTarget(280, 200)).toBe(true);
      expect(h.reader.doubleTapAt(280, 200)).toBe(true);
      await settle();
      expect(h.reader.mode).toBe("guided");
      expect(lastPosition(h)).toMatchObject({
        mode: "guided",
        index: 1,
        cellIndex: 1,
      });
      expect(modeEvents(h).at(-1)).toMatchObject({
        mode: "guided",
        stepCount: 5,
      });
    });

    it("finds a cell on a spread through the page's place in it", async () => {
      // The first step is on p3, the right page of the spread p2 + p3.
      const h = await openJson(
        base([
          { pages: ["p2", "p3"], cells: [rect(0.7, 0.2), rect(0.1, 0.2)] },
        ]),
      );
      await switchTo(h, "page");
      expect(h.reader.index).toBe(3);
      // The left cell is on p2, not the page shown.
      expect(h.reader.doubleTapTarget(120, 200)).toBe(false);
      expect(h.reader.doubleTapAt(200, 200)).toBe(true);
      await settle();
      expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 0 });
    });

    it("does nothing on a miss, and says so", async () => {
      const h = await settled();
      await switchTo(h, "page");
      const before = h.events.length;
      expect(h.reader.doubleTapTarget(300, 600)).toBe(false);
      expect(h.reader.doubleTapAt(300, 600)).toBe(false);
      await settle();
      expect(h.reader.mode).toBe("page");
      expect(h.events.length).toBe(before);
    });

    it("does nothing on a page with no cells", async () => {
      // A page with no step, shown from the start.
      const h2 = await openJson(
        base([
          { pages: ["p2"], cells: [] },
          { pages: ["p1"], cells: [] },
        ]),
      );
      await switchTo(h2, "page");
      expect(h2.reader.doubleTapTarget(60, 200)).toBe(false);
      expect(h2.reader.doubleTapAt(60, 200)).toBe(false);
    });

    it("picks the earlier of overlapping cells", async () => {
      const h = await openJson(
        base([
          { pages: ["p1"], cells: [rect(0.05, 0.2, 0.2, 0.3), rect(0.1, 0.3)] },
        ]),
      );
      await switchTo(h, "page");
      // (100, 320) is view (0.125, 0.4): in both.
      h.reader.doubleTapAt(100, 320);
      await settle();
      expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 0 });
    });

    it("counts a cell whose shape is full", async () => {
      const h = await openJson(
        base([{ pages: ["p1"], cells: [{ shape: { type: "full" } }] }]),
      );
      await switchTo(h, "page");
      expect(h.reader.doubleTapTarget(200, 400)).toBe(true);
      h.reader.doubleTapAt(200, 400);
      await settle();
      expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 0 });
    });

    it("ignores a full-page step that no cell made", async () => {
      const h = await openJson(base([{ pages: ["p1"], cells: [] }]));
      await switchTo(h, "page");
      expect(h.reader.doubleTapTarget(200, 400)).toBe(false);
    });

    it("does nothing without a walkthrough", async () => {
      const b = makeBook({ pages: BOOK_PAGES });
      const h = makeReader();
      h.reader.resize(400, 800, 1);
      await h.reader.load(b.book);
      await settle();
      expect(h.reader.mode).toBe("page");
      expect(h.reader.doubleTapTarget(100, 100)).toBe(false);
      expect(h.reader.doubleTapAt(100, 100)).toBe(false);
    });
  });

  describe("guided mode", () => {
    it("switches to page mode on the page of the current cell", async () => {
      const h = await settled();
      await go(h, 1);
      expect(h.reader.doubleTapTarget(200, 400)).toBe(true);
      expect(h.reader.doubleTapAt(200, 400)).toBe(true);
      await settle();
      expect(h.reader.mode).toBe("page");
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p1"] });
    });

    it("ignores a tap outside the current mask", async () => {
      const h = await settled();
      const before = h.events.length;
      expect(h.reader.doubleTapTarget(5, 5)).toBe(false);
      expect(h.reader.doubleTapAt(5, 5)).toBe(false);
      await settle();
      expect(h.reader.mode).toBe("guided");
      expect(h.events.length).toBe(before);
    });
  });

  describe("a host error during the switch", () => {
    const error = new Error("host failed");
    const failing = () => {
      const b = makeBook({
        pages: BOOK_PAGES,
        walkthrough: () =>
          Promise.resolve(parse({ ...guidedJson(), defaults: instant })),
      });
      const h = makeReader({
        onEvent: (event) => {
          if (event.type === "mode") throw error;
        },
      });
      h.reader.resize(400, 800, 1);
      return { h, load: () => h.reader.load(b.book) };
    };

    async function check(from: "page" | "guided", x: number, y: number) {
      const report = vi.fn();
      vi.stubGlobal("reportError", report);
      try {
        const { h, load } = failing();
        await load();
        await settle();
        if (from === "page") await switchTo(h, "page").catch(() => {});
        expect(h.reader.doubleTapAt(x, y)).toBe(true);
        await settle();
        // vitest fails the run on an unhandled rejection.
        expect(report).toHaveBeenCalledWith(error);
      } finally {
        vi.unstubAllGlobals();
      }
    }

    it("goes to reportError from a switch to guided mode", () =>
      check("page", 280, 200));

    it("goes to reportError from a switch to page mode", () =>
      check("guided", 200, 400));
  });

  describe("a book with no usable page size", () => {
    it("leaves a tap in the current cell alone", async () => {
      const b = makeBook({
        pages: BOOK_PAGES,
        size: () => Promise.resolve(undefined),
        walkthrough: () =>
          Promise.resolve(parse({ ...guidedJson(), defaults: instant })),
      });
      const h = makeReader();
      h.reader.resize(400, 800, 1);
      await h.reader.load(b.book);
      await settle();
      expect(h.reader.mode).toBe("guided");
      const before = h.events.length;
      expect(h.reader.doubleTapTarget(200, 400)).toBe(false);
      expect(h.reader.doubleTapAt(200, 400)).toBe(false);
      await settle();
      expect(h.reader.mode).toBe("guided");
      expect(h.events.length).toBe(before);
    });
  });

  describe("zoomed in", () => {
    it("resets the zoom in page mode and stays there", async () => {
      const h = await settled();
      await switchTo(h, "page");
      h.reader.zoomAt(200, 400, 2);
      expect(h.reader.zoom).toBeCloseTo(2, 6);
      expect(h.reader.doubleTapTarget(300, 700)).toBe(true);
      expect(h.reader.doubleTapAt(300, 700)).toBe(true);
      await settle();
      expect(h.reader.zoom).toBe(1);
      expect(h.reader.mode).toBe("page");
      expect(zooms(h)).toEqual([2, 1]);
      expect(modeEvents(h)).toHaveLength(1);
    });

    it("resets the zoom in guided mode and stays there", async () => {
      const h = await settled();
      h.reader.zoomAt(200, 400, 2);
      // On the current cell, which would switch if not zoomed.
      expect(h.reader.doubleTapAt(200, 400)).toBe(true);
      await settle();
      expect(h.reader.zoom).toBe(1);
      expect(h.reader.mode).toBe("guided");
      expect(zooms(h)).toEqual([2, 1]);
      expect(modeEvents(h)).toHaveLength(0);
    });
  });

  describe("during a transition", () => {
    it("is ignored", async () => {
      // The default transition never finishes under the test clock.
      const h = await opened();
      await go(h, 1);
      expect(h.reader.doubleTapTarget(200, 400)).toBe(false);
      expect(h.reader.doubleTapAt(200, 400)).toBe(false);
      expect(h.reader.mode).toBe("guided");
    });
  });

  it("does nothing with no book", () => {
    const h = makeReader();
    expect(h.reader.doubleTapTarget(1, 1)).toBe(false);
    expect(h.reader.doubleTapAt(1, 1)).toBe(false);
  });
});

describe("camera and replaceWalkthrough", () => {
  const camera = (h: Harness) =>
    h.events.map((e) => e.type).filter((t) => t.startsWith("camera-"));

  it("forwards camera events and exposes the resting transform", async () => {
    const h = await opened();
    expect(camera(h)).toEqual(["camera-settled"]);
    expect(h.reader.restingTransform()).not.toBeNull();
    h.reader.goTo(1);
    expect(camera(h)).toEqual(["camera-settled", "camera-moving"]);
    expect(h.reader.restingTransform()).toBeNull();
  });

  it("swaps the walkthrough without reloading pages or moving", async () => {
    const h = await opened();
    await go(h, 1);
    const reads = h.pageReads.length;
    const events = h.events.length;
    const edited = parse(guidedJson());
    if (!edited.ok) throw new Error("parse");
    const wt = structuredClone(edited.walkthrough);
    const cell = wt.views[0]!.cells[1]!;
    if (cell.shape.type === "rect") cell.shape.x = 0.5;
    h.reader.replaceWalkthrough(wt, 1);
    await settle();
    expect(h.reader.index).toBe(1);
    expect(h.pageReads.length).toBe(reads);
    expect(h.events.slice(events).map((e) => e.type)).toEqual([
      "camera-settled",
    ]);
    expect(h.reader.restingTransform()).not.toBeNull();
  });

  it("rejects an index outside the new steps", async () => {
    const h = await opened();
    const edited = parse(guidedJson());
    if (!edited.ok) throw new Error("parse");
    expect(() => h.reader.replaceWalkthrough(edited.walkthrough, 99)).toThrow(
      RangeError,
    );
    expect(h.reader.index).toBe(0);
  });

  it("does nothing with no book", () => {
    const h = makeReader();
    const edited = parse(guidedJson());
    if (!edited.ok) throw new Error("parse");
    h.reader.replaceWalkthrough(edited.walkthrough, 0);
    expect(h.events).toEqual([]);
  });
});

describe("padding", () => {
  /** Whole pages of 1000 x 2000 exactly fill this size without a margin. */
  const size = [400, 800, 1] as const;

  it("changes the open book in both modes, keeping the place", async () => {
    const b = makeBook({
      walkthrough: () =>
        Promise.resolve(parse(walkthroughJson(["a.jpg", "b.jpg", "c.jpg"]))),
    });
    const h = makeReader();
    h.reader.resize(...size);
    await h.reader.load(b.book, { start: { mode: "guided", index: 1 } });
    await settle();
    h.reader.padding = 0;
    expect(h.reader.mode).toBe("guided");
    expect(h.reader.index).toBe(1);
    // The cell is 0.3 page heights wide.
    expect(h.reader.restingTransform()!.zoom * 0.3).toBeCloseTo(400);
    await h.reader.setMode("page");
    await settle();
    expect(h.reader.index).toBe(1);
    expect(h.reader.restingTransform()!.zoom).toBeCloseTo(800);
    h.reader.padding = 0.04;
    expect(h.reader.index).toBe(1);
    expect(h.reader.restingTransform()!.zoom).toBeCloseTo(736);
  });

  it("is kept for a book opened later", async () => {
    const h = makeReader();
    expect(h.reader.padding).toBe(0.04);
    h.reader.padding = 0;
    expect(h.reader.padding).toBe(0);
    h.reader.resize(...size);
    await h.reader.load(makeBook().book);
    await settle();
    expect(h.reader.restingTransform()!.zoom).toBeCloseTo(800);
  });

  it("rejects a bad value with no book open", () => {
    const h = makeReader();
    expect(() => (h.reader.padding = 0.5)).toThrow(RangeError);
    expect(h.reader.padding).toBe(0.04);
  });
});

describe("animated mode switch", () => {
  /** A clock that runs frames when the test says. */
  function manualClock() {
    let time = 0;
    let nextId = 1;
    const scheduled = new Map<number, () => void>();
    const clock: Clock = {
      now: () => time,
      requestFrame(callback) {
        const id = nextId++;
        scheduled.set(id, callback);
        return id;
      },
      cancelFrame: (id) => void scheduled.delete(id),
    };
    /** Runs frames every 16 ms for `ms`, letting promises run in between. */
    const run = async (ms: number) => {
      for (let t = 0; t < ms; t += 16) {
        time += 16;
        const callbacks = [...scheduled.values()];
        scheduled.clear();
        for (const callback of callbacks) callback();
        await settle();
      }
    };
    return { clock, run };
  }

  async function animated(options: Partial<ReaderOptions> = {}) {
    const m = manualClock();
    const b = guidedBook();
    const h = makeReader({ clock: m.clock, modeSwitchMs: 400, ...options });
    h.reader.resize(400, 800, 1);
    await h.reader.load(b.book);
    await settle();
    await m.run(1000);
    return { ...h, ...b, run: m.run };
  }
  type Animated = Awaited<ReturnType<typeof animated>>;

  const modeEvents = (h: Harness) => h.events.filter((e) => e.type === "mode");
  /** Frames and cameras drawn from now on are counted from this mark. */
  const mark = (h: Animated) => h.frames.length;

  async function toPage(h: Animated) {
    const ms = h.reader.modeSwitchMs;
    h.reader.modeSwitchMs = 0;
    await h.reader.setMode("page");
    h.reader.modeSwitchMs = ms;
    await settle();
    await h.run(1000);
  }

  describe("animate and stepMs", () => {
    /** Frames of 16 ms until the move to the next step rests. */
    async function framesOfNext(h: Animated) {
      h.reader.next();
      await settle();
      let frames = 0;
      while (h.reader.restingTransform() === null && frames < 500) {
        await h.run(16);
        frames++;
      }
      return frames;
    }

    it("defaults to the walkthrough's own times", async () => {
      const h = await animated();
      expect(h.reader.animate).toBe(true);
      expect(h.reader.stepMs).toBeNull();
      expect(await framesOfNext(h)).toBe(25);
    });

    it("sets the time of guided steps, not of page turns", async () => {
      const h = await animated({ stepMs: 200 });
      expect(await framesOfNext(h)).toBe(13);
      h.reader.stepMs = 800;
      expect(await framesOfNext(h)).toBe(50);
      await toPage(h);
      expect(await framesOfNext(h)).toBe(25);
      h.reader.stepMs = 100;
      expect(await framesOfNext(h)).toBe(25);
    });

    it("keeps a time set in page mode for guided mode", async () => {
      const h = await animated();
      await toPage(h);
      h.reader.stepMs = 800;
      await h.reader.setMode("guided");
      await settle();
      await h.run(1000);
      expect(await framesOfNext(h)).toBe(50);
      h.reader.stepMs = null;
      expect(await framesOfNext(h)).toBe(25);
    });

    it("still animates a switch to guided mode with stepMs 0", async () => {
      const h = await animated({ stepMs: 0 });
      expect(await framesOfNext(h)).toBe(0);
      await toPage(h);
      await h.reader.setMode("guided");
      await settle();
      await h.run(100);
      expect(h.reader.restingTransform()).toBeNull();
      await h.run(600);
      expect(h.reader.restingTransform()).not.toBeNull();
    });

    it("cuts every move with animate off, whatever the time", async () => {
      const h = await animated({ stepMs: 800 });
      h.reader.animate = false;
      expect(await framesOfNext(h)).toBe(0);
      h.reader.stepMs = 1600;
      expect(await framesOfNext(h)).toBe(0);
      await toPage(h);
      expect(await framesOfNext(h)).toBe(0);
      h.reader.animate = true;
      expect(await framesOfNext(h)).toBe(25);
    });

    it("rejects a time that is negative or not finite", () => {
      const h = makeReader();
      for (const bad of [-1, NaN, Infinity]) {
        expect(() => (h.reader.stepMs = bad)).toThrow(RangeError);
      }
      expect(h.reader.stepMs).toBeNull();
    });
  });

  describe("guided to page", () => {
    it("moves the camera first and swaps at the end, with no blank frame", async () => {
      const h = await animated();
      const before = mark(h);
      let done = false;
      const p = h.reader.setMode("page").then(() => (done = true));
      await settle();
      await h.run(160);
      expect(done).toBe(false);
      expect(h.reader.mode).toBe("guided");
      expect(h.reader.index).toBe(0);
      expect(h.reader.restingTransform()).toBeNull();
      expect(modeEvents(h)).toHaveLength(0);
      expect(h.frames.length).toBeGreaterThan(before + 3);
      await h.run(600);
      await p;
      expect(h.reader.mode).toBe("page");
      expect(modeEvents(h)).toEqual([
        { type: "mode", mode: "page", stepCount: 6 },
      ]);
      await h.run(600);
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p1"] });
      expect(h.frames.slice(before)).not.toContain(0);
    });

    it("is a cut with modeSwitchMs 0, as before", async () => {
      const h = await animated({ modeSwitchMs: 0 });
      h.events.length = 0;
      await h.reader.setMode("page");
      expect(h.types()[0]).toBe("mode");
      expect(h.reader.mode).toBe("page");
    });

    it("is a cut with animate off, whatever modeSwitchMs says", async () => {
      const h = await animated({ animate: false });
      h.events.length = 0;
      await h.reader.setMode("page");
      expect(h.types()[0]).toBe("mode");
      expect(h.reader.mode).toBe("page");
      await settle();
      await h.reader.setMode("guided");
      await settle();
      expect(h.reader.restingTransform()).not.toBeNull();
      expect(h.types()).not.toContain("camera-moving");
    });

    it("lands a goTo asked meanwhile on the page of that guided step", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      // Step 0 is on p1 (page 1), so a page index would land on p0.
      h.reader.goTo(4);
      h.reader.goTo(0);
      await h.run(800);
      await p;
      await h.run(800);
      expect(h.reader.index).toBe(1);
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p1"] });
    });

    it("lands on a page asked meanwhile, even one with no guided step", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      expect(h.reader.goToPage(5)).toBe(true);
      expect(() => h.reader.goToPage(6)).toThrow(RangeError);
      expect(h.reader.index).toBe(0);
      await h.run(800);
      await p;
      await h.run(800);
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p5"] });
    });

    it("keeps moves asked meanwhile for the page, in order", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      h.reader.goTo(4);
      h.reader.goTo(0);
      h.reader.next();
      expect(() => h.reader.goTo(9)).toThrow(RangeError);
      // Still the guided player, undisturbed.
      expect(h.reader.index).toBe(0);
      expect(h.reader.mode).toBe("guided");
      await h.run(800);
      await p;
      await h.run(800);
      expect(h.reader.mode).toBe("page");
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p2"] });
      expect(modeEvents(h)).toHaveLength(1);
    });

    it("lands one page on with next() during the exit", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      h.reader.next();
      await h.run(800);
      await p;
      await h.run(800);
      expect(h.reader.index).toBe(2);
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p2"] });
    });

    it("turns back when guided is asked mid-exit", async () => {
      const h = await animated();
      const rest = h.cameras.at(-1);
      const before = mark(h);
      const p = h.reader.setMode("page");
      await settle();
      await h.run(150);
      h.reader.next(); // Buffered for the page; dropped by the reversal.
      await h.reader.setMode("guided");
      await h.run(1000);
      await p;
      expect(h.reader.mode).toBe("guided");
      expect(h.reader.index).toBe(0);
      expect(modeEvents(h)).toHaveLength(0);
      expect(h.reader.stepCount).toBe(5);
      expect(h.frames.slice(before)).not.toContain(0);
      expect(h.cameras.at(-1)).toEqual(rest);
      expect(h.reader.restingTransform()).not.toBeNull();
      // Back to normal: moves go to the guided player.
      h.reader.next();
      await h.run(1000);
      expect(h.reader.index).toBe(1);
      expect(h.pageReads).not.toContain("p0");
    });

    it("reports targetMode page during the exit and mode otherwise", async () => {
      const h = await animated();
      expect(h.reader.targetMode).toBe("guided");
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      expect(h.reader.mode).toBe("guided");
      expect(h.reader.targetMode).toBe("page");
      await h.run(800);
      await p;
      expect(h.reader.targetMode).toBe("page");
      expect(h.reader.mode).toBe("page");
    });

    /** A reader whose first switch to page mode waits on the page sizes. */
    async function slowSizes() {
      const m = manualClock();
      let open!: () => void;
      const gate = new Promise<void>((r) => (open = r));
      const b = guidedBook({
        size: () => gate.then(() => ({ width: 1000, height: 2000 })),
      });
      const h = makeReader({
        clock: m.clock,
        modeSwitchMs: 400,
        measureAtLoad: false,
      });
      h.reader.resize(400, 800, 1);
      await h.reader.load(b.book);
      await settle();
      await m.run(1000);
      return { ...h, run: m.run, open };
    }

    it("reports targetMode page synchronously, while sizes are read", async () => {
      const h = await slowSizes();
      const p = h.reader.setMode("page");
      expect(h.reader.targetMode).toBe("page");
      expect(h.reader.mode).toBe("guided");
      await settle();
      expect(h.reader.targetMode).toBe("page");
      // A second request in the window changes nothing.
      const again = h.reader.setMode("page");
      expect(h.reader.targetMode).toBe("page");
      h.open();
      await settle();
      await h.run(1000);
      await Promise.all([p, again]);
      expect(h.reader.mode).toBe("page");
      expect(h.reader.targetMode).toBe("page");
      expect(modeEvents(h)).toHaveLength(1);
    });

    it("cancels a switch asked for while sizes are read", async () => {
      const h = await slowSizes();
      const p = h.reader.setMode("page");
      expect(h.reader.targetMode).toBe("page");
      const q = h.reader.setMode("guided");
      expect(h.reader.targetMode).toBe("guided");
      h.open();
      await settle();
      await h.run(1000);
      await Promise.all([p, q]);
      expect(h.reader.mode).toBe("guided");
      expect(h.reader.targetMode).toBe("guided");
      expect(modeEvents(h)).toHaveLength(0);
    });

    describe("a page asked for while sizes are read", () => {
      /** Asks for page mode, runs `ask` in the wait, and lets it finish. */
      async function during(ask: (h: Harness) => void) {
        const h = await slowSizes();
        const p = h.reader.setMode("page");
        await settle();
        expect(h.reader.mode).toBe("guided");
        ask(h);
        h.open();
        await settle();
        await h.run(1000);
        await p;
        await h.run(1000);
        return h;
      }

      it("is where the switch lands, even with no guided step", async () => {
        const h = await during(({ reader }) => {
          expect(reader.goToPage(5)).toBe(true);
          expect(reader.pageIndex).toBe(5);
        });
        expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p5"] });
        // Back in guided mode: near that page, not the step left behind.
        await h.reader.setMode("guided");
        await h.run(1000);
        expect(h.reader.index).toBe(4);
      });

      it("is turned by next and prev, and replaced by goTo", async () => {
        const turned = await during(({ reader }) => {
          reader.goToPage(5);
          reader.next();
          reader.prev();
        });
        expect(turned.reader.pageIndex).toBe(4);
        const replaced = await during(({ reader }) => {
          reader.goToPage(5);
          reader.goTo(3);
        });
        expect(replaced.reader.pageIndex).toBe(3);
      });

      it("is dropped when the switch is cancelled", async () => {
        const h = await during(({ reader }) => {
          reader.goToPage(5);
          void reader.setMode("guided");
          expect(reader.pageIndex).toBe(1);
        });
        expect(h.reader.mode).toBe("guided");
        expect(h.reader.index).toBe(0);
      });
    });

    it("returns targetMode to mode after a load or destroy mid-switch", async () => {
      const h = await slowSizes();
      const p = h.reader.setMode("page");
      expect(h.reader.targetMode).toBe("page");
      await h.reader.load(guidedBook().book);
      expect(h.reader.mode).toBe("guided");
      expect(h.reader.targetMode).toBe("guided");
      h.open();
      await settle();
      await h.run(1000);
      await p;
      expect(h.reader.targetMode).toBe("guided");
      const q = h.reader.setMode("page");
      expect(h.reader.targetMode).toBe("page");
      h.reader.destroy();
      expect(h.reader.targetMode).toBeNull();
      await q;
      expect(h.reader.targetMode).toBeNull();
    });

    it("has a null targetMode with no book", () => {
      expect(makeReader().reader.targetMode).toBeNull();
    });

    it("does not restart on a second setMode(page) and keeps the moves", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(200);
      h.reader.next();
      // Would restart the animation from the start if not a no-op.
      await h.reader.setMode("page");
      await h.run(200);
      // 400 ms from the first call, not from the second.
      expect(h.reader.mode).toBe("page");
      await p;
      await h.run(800);
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p2"] });
      expect(modeEvents(h)).toHaveLength(1);
    });

    it("reverses on setMode(guided) after targetMode said page", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      expect(h.reader.targetMode).toBe("page");
      await h.reader.setMode("guided");
      expect(h.reader.targetMode).toBe("guided");
      await h.run(1000);
      await p;
      expect(h.reader.mode).toBe("guided");
      expect(modeEvents(h)).toHaveLength(0);
    });

    it("applies every buffered move when a callback throws, then rethrows", async () => {
      const error = new Error("boundary");
      const m = manualClock();
      const events: ReaderEvent[] = [];
      const h = makeReader({
        clock: m.clock,
        modeSwitchMs: 400,
        onEvent: (event) => {
          events.push(event);
          if (event.type === "boundary") throw error;
        },
      });
      h.reader.resize(400, 800, 1);
      await h.reader.load(guidedBook().book);
      await settle();
      await m.run(1000);
      const p = h.reader.setMode("page");
      const outcome = p.then(
        () => undefined,
        (e: unknown) => e,
      );
      await settle();
      await m.run(100);
      // From page 1: four moves reach the last page, the fifth hits the end
      // and throws, the last one must still apply.
      for (let i = 0; i < 5; i++) h.reader.next();
      h.reader.prev();
      await m.run(800);
      expect(await outcome).toBe(error);
      await m.run(800);
      expect(h.reader.mode).toBe("page");
      const last = events.filter((e) => e.type === "position").at(-1);
      expect(last).toMatchObject({ mode: "page", files: ["p4"] });
    });

    it("cuts instead of fading to a view still loading", async () => {
      const m = manualClock();
      const b = guidedBook({ gatePages: true });
      const h = makeReader({ clock: m.clock, modeSwitchMs: 400 });
      h.reader.resize(400, 800, 1);
      await h.reader.load(b.book);
      await settle();
      await b.releasePages();
      await m.run(1000);
      expect(h.reader.index).toBe(0);
      // Step 2 is in another view, whose pages are gated.
      h.reader.goTo(2);
      await settle();
      expect(h.reader.index).toBe(0);
      await h.reader.setMode("page");
      await settle();
      // Nothing to animate in the view on screen: swapped without a wait.
      expect(h.reader.mode).toBe("page");
      expect(modeEvents(h)).toHaveLength(1);
    });

    it("swaps at once when the guided player already rests on the page", async () => {
      const h = await animated();
      // Step 4 is p4 alone: a full step, the same as the page slice.
      h.reader.goTo(4);
      await settle();
      await h.run(1000);
      expect(h.reader.index).toBe(4);
      await h.reader.setMode("page");
      await settle();
      expect(h.reader.mode).toBe("page");
    });

    it("does nothing on load or destroy during the exit", async () => {
      const h = await animated();
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      await h.reader.load(guidedBook().book);
      await settle();
      await p;
      expect(modeEvents(h)).toHaveLength(0);
      expect(h.reader.mode).toBe("guided");

      const g = await animated();
      const q = g.reader.setMode("page");
      await settle();
      await g.run(100);
      g.reader.destroy();
      await q;
      await g.run(800);
      expect(modeEvents(g)).toHaveLength(0);
    });
  });

  describe("page to guided", () => {
    it("starts from the page framing and ends on the cell", async () => {
      const h = await animated();
      const cell = h.cameras.at(-1);
      await toPage(h);
      const page = h.cameras.at(-1);
      expect(page).not.toEqual(cell);
      const before = mark(h);
      h.events.length = 0;
      await h.reader.setMode("guided");
      await settle();
      // The mode event is there at once, as for a cut.
      expect(h.types()[0]).toBe("mode");
      expect(h.reader.mode).toBe("guided");
      await h.run(100);
      expect(h.reader.restingTransform()).toBeNull();
      await h.run(800);
      const shown = h.frames.slice(before);
      expect(shown).not.toContain(0);
      expect(h.cameras[before]).toEqual(page);
      expect(h.cameras.at(-1)).toEqual(cell);
      expect(h.reader.restingTransform()).not.toBeNull();
    });

    it("is a cut with modeSwitchMs 0, and the setter applies to the next switch", async () => {
      const h = await animated();
      h.reader.modeSwitchMs = 0;
      await toPage(h);
      await h.reader.setMode("guided");
      await settle();
      expect(h.reader.restingTransform()).not.toBeNull();
      expect(h.reader.modeSwitchMs).toBe(0);
      h.reader.modeSwitchMs = 400;
      const p = h.reader.setMode("page");
      await settle();
      await h.run(100);
      expect(h.reader.mode).toBe("guided");
      await h.run(800);
      await p;
      expect(h.reader.mode).toBe("page");
    });

    it("starts from the zoomed page camera, not the fit", async () => {
      const h = await animated();
      await toPage(h);
      h.reader.zoomAt(100, 300, 3);
      const zoomed = h.cameras.at(-1)!;
      const before = mark(h);
      await h.reader.setMode("guided");
      await settle();
      await h.run(16);
      // p1 is at 0 in both views, so the camera carries over unchanged.
      expect(h.cameras[before]!.zoom).toBeCloseTo(zoomed.zoom, 6);
      expect(h.cameras[before]!.center[0]).toBeCloseTo(zoomed.center[0], 6);
      expect(h.cameras[before]!.center[1]).toBeCloseTo(zoomed.center[1], 6);
      await h.run(800);
      expect(h.reader.restingTransform()).not.toBeNull();
    });

    it("maps the zoomed camera into a spread's space", async () => {
      const h = await animated();
      // Step 3 is the right cell of the spread p2 p3, on p3.
      await go(h, 3);
      await h.run(1000);
      await toPage(h);
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p3"] });
      h.reader.zoomAt(100, 300, 3);
      const zoomed = h.cameras.at(-1)!;
      const before = mark(h);
      await h.reader.setMode("guided");
      await settle();
      await h.run(16);
      // p3 is the right half of the spread: shifted by its offset, 0.5.
      const first = h.cameras[before]!;
      expect(first.zoom).toBeCloseTo(zoomed.zoom, 6);
      expect(first.center[0]).toBeCloseTo(zoomed.center[0] + 0.5, 6);
      expect(first.center[1]).toBeCloseTo(zoomed.center[1], 6);
    });

    it("turns to page mode smoothly when asked mid-entry", async () => {
      const h = await animated();
      await toPage(h);
      await h.reader.setMode("guided");
      await settle();
      await h.run(150);
      const before = mark(h);
      const p = h.reader.setMode("page");
      await settle();
      await h.run(1000);
      await p;
      await h.run(800);
      expect(h.reader.mode).toBe("page");
      expect(lastPosition(h)).toMatchObject({ mode: "page", files: ["p1"] });
      expect(h.frames.slice(before)).not.toContain(0);
    });
  });

  describe("double-tap", () => {
    it("animates the unzoom over modeSwitchMs without switching mode", async () => {
      const h = await animated();
      h.reader.zoomAt(100, 300, 3);
      const zoomed = h.frames.length;
      expect(h.reader.doubleTapAt(200, 400)).toBe(true);
      expect(h.reader.zoom).toBe(1);
      // Moving: further double-taps are ignored.
      expect(h.reader.doubleTapAt(200, 400)).toBe(false);
      await h.run(160);
      expect(h.frames.length).toBeGreaterThan(zoomed + 3);
      expect(h.reader.restingTransform()).toBeNull();
      await h.run(500);
      expect(h.reader.restingTransform()).not.toBeNull();
      expect(h.reader.mode).toBe("guided");
      expect(modeEvents(h)).toHaveLength(0);
    });

    it("unzooms at once with modeSwitchMs 0", async () => {
      const h = await animated({ modeSwitchMs: 0 });
      h.reader.zoomAt(100, 300, 3);
      expect(h.reader.doubleTapAt(200, 400)).toBe(true);
      expect(h.reader.restingTransform()).not.toBeNull();
      expect(h.reader.zoom).toBe(1);
      expect(h.reader.mode).toBe("guided");
    });

    it("animates guided to page, and page to guided", async () => {
      const h = await animated();
      expect(h.reader.doubleTapAt(200, 400)).toBe(true);
      await settle();
      await h.run(100);
      expect(h.reader.mode).toBe("guided");
      // Ignored while it moves.
      expect(h.reader.doubleTapAt(200, 400)).toBe(false);
      await h.run(900);
      expect(h.reader.mode).toBe("page");
      expect(modeEvents(h)).toHaveLength(1);

      await h.run(800);
      expect(h.reader.doubleTapAt(280, 200)).toBe(true);
      expect(h.reader.mode).toBe("guided");
      await h.run(100);
      expect(h.reader.restingTransform()).toBeNull();
      await h.run(900);
      expect(h.reader.restingTransform()).not.toBeNull();
      expect(lastPosition(h)).toMatchObject({ mode: "guided", index: 1 });
    });
  });

  describe("modeSwitchMs", () => {
    it("defaults to 400 and treats a bad value as 0", () => {
      const h = makeReader({ modeSwitchMs: undefined });
      expect(h.reader.modeSwitchMs).toBe(400);
      h.reader.modeSwitchMs = -5;
      expect(h.reader.modeSwitchMs).toBe(0);
      h.reader.modeSwitchMs = 250;
      expect(h.reader.modeSwitchMs).toBe(250);
      h.reader.modeSwitchMs = Number.NaN;
      expect(h.reader.modeSwitchMs).toBe(0);
    });
  });
});
