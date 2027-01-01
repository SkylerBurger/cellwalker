import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import type { Walkthrough } from "@panelwalker/format";
import {
  Player,
  type Clock,
  type Frame,
  type ImageLookup,
  type PlayerEvent,
  type PlayerOptions,
  type Renderer,
  MAX_TRANSITION_LAYERS,
  stepFrame,
  type ViewTransform,
} from "./index.js";
import { pageSliceStep } from "./mode-position.js";
import { buildPageWalkthrough } from "./page-walkthrough.js";
import { buildSteps } from "./steps.js";

const rect = (i: number) => ({
  type: "rect",
  x: 0.1 * i,
  y: 0.1 * i,
  w: 0.3,
  h: 0.2,
});

/**
 * Four views of one page each (p0..p3). Steps: view 0 -> 0,1; view 1 -> 2,3;
 * view 2 -> 4; view 3 -> 5.
 */
function makeWalkthrough(
  cellCounts = [2, 2, 1, 1],
  transitionMs?: number,
  shift = 0,
): Walkthrough {
  const result = parseWalkthrough({
    format: "comic-walkthrough",
    version: "0.1",
    pages: cellCounts.map((_, i) => ({
      file: `p${i}.jpg`,
      width: 1000,
      height: 2000,
    })),
    defaults: transitionMs === undefined ? undefined : { transitionMs },
    views: cellCounts.map((n, i) => ({
      pages: [`p${i}.jpg`],
      background: i === 0 ? "#102030" : "#000000",
      cells: Array.from({ length: n }, (_, k) => ({
        shape: rect(k + 1 + shift),
      })),
    })),
  });
  if (!result.ok) throw new Error("test walkthrough failed to parse");
  return result.walkthrough;
}

const file = (view: number) => `p${view}.jpg`;

interface FakeBitmap {
  file: string;
  closed: boolean;
  close(): void;
}

interface PendingRead {
  file: string;
  resolve(): void;
  reject(cause: unknown): void;
}

/** Let promise callbacks run. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

interface HarnessOptions extends Partial<PlayerOptions> {
  cellCounts?: number[];
  transitionMs?: number;
  /** Reads finish by themselves. */
  auto?: boolean;
  /** Called while rendering, for tests that act in the middle of a frame. */
  onRender?: () => void;
}

function harness(options: HarnessOptions = {}) {
  const {
    cellCounts,
    transitionMs,
    auto = false,
    onRender,
    ...playerOptions
  } = options;

  // Clock.
  let time = 0;
  let nextId = 1;
  const scheduled = new Map<number, () => void>();
  const clockStats = { requested: 0, cancelled: 0, maxScheduled: 0 };
  const clock: Clock = {
    now: () => time,
    requestFrame(callback) {
      const id = nextId++;
      scheduled.set(id, callback);
      clockStats.requested++;
      clockStats.maxScheduled = Math.max(
        clockStats.maxScheduled,
        scheduled.size,
      );
      return id;
    },
    cancelFrame(id) {
      if (scheduled.delete(id)) clockStats.cancelled++;
    },
  };
  /** Moves time on and runs the scheduled frame, if any. */
  const advance = (ms: number) => {
    time += ms;
    const callbacks = [...scheduled.values()];
    scheduled.clear();
    for (const callback of callbacks) callback();
  };
  /** Runs frames every 16 ms until nothing is scheduled (or `limit` ms). */
  const runFrames = (limit = 5000) => {
    for (let t = 0; scheduled.size > 0 && t < limit; t += 16) advance(16);
  };

  // Pages.
  const reads: PendingRead[] = [];
  const bitmaps: FakeBitmap[] = [];
  const readLog: string[] = [];
  const source = {
    readPage(name: string) {
      readLog.push(name);
      return new Promise<Blob>((resolve, reject) => {
        const read = {
          file: name,
          resolve: () => resolve(new Blob([name])),
          reject,
        };
        if (auto) read.resolve();
        else reads.push(read);
      });
    },
  };
  const decodes: { file: string; width: number; height: number }[] = [];
  const decode = (
    _blob: Blob,
    request: { file: string; width: number; height: number },
  ) => {
    decodes.push({ ...request });
    const bitmap: FakeBitmap = {
      file: request.file,
      closed: false,
      close() {
        this.closed = true;
      },
    };
    bitmaps.push(bitmap);
    return Promise.resolve(bitmap as unknown as ImageBitmap);
  };
  /** Finishes the pending reads of `name` (all pending reads if omitted). */
  const load = async (name?: string) => {
    for (const read of reads.splice(0)) {
      if (name === undefined || read.file === name) read.resolve();
      else reads.push(read);
    }
    await flush();
  };
  const fail = async (name: string, cause: unknown = new Error(name)) => {
    for (const read of reads.splice(0)) {
      if (read.file === name) read.reject(cause);
      else reads.push(read);
    }
    await flush();
  };
  const open = (name: string) =>
    bitmaps.filter((b) => b.file === name && !b.closed).length;

  // Renderer.
  const frames: Frame[] = [];
  const violations: string[] = [];
  const sizes: [number, number, number][] = [];
  const renderer: Renderer = {
    resize(viewport, pixelRatio) {
      sizes.push([viewport.width, viewport.height, pixelRatio]);
    },
    render(frame, images: ImageLookup) {
      frames.push(frame);
      for (const layer of frame.layers) {
        for (const name of layer.view.files) {
          const image = images(name) as unknown as FakeBitmap | undefined;
          if (image?.closed) violations.push(`closed bitmap of ${name}`);
        }
      }
      onRender?.();
    },
  };

  const events: PlayerEvent[] = [];
  const player = new Player({
    canvas: {} as HTMLCanvasElement,
    walkthrough: makeWalkthrough(cellCounts, transitionMs),
    source,
    renderer,
    decode,
    clock,
    onEvent: (event) => events.push(event),
    ...playerOptions,
  });
  const types = () => events.map((e) => e.type);
  const steps = () =>
    events.flatMap((e) => (e.type === "step" ? [e.index] : []));
  const errors = () =>
    events.flatMap((e) => (e.type === "error" ? [e.viewIndex] : []));
  const loadings = () =>
    events.flatMap((e) => (e.type === "loading" ? [e.loading] : []));
  const last = () => frames[frames.length - 1]!;
  return {
    player,
    events,
    types,
    steps,
    errors,
    loadings,
    frames,
    last,
    violations,
    sizes,
    reads,
    readLog,
    bitmaps,
    decodes,
    open,
    load,
    fail,
    advance,
    runFrames,
    scheduled,
    clockStats,
    now: () => time,
  };
}

type Harness = ReturnType<typeof harness>;

/** Sizes the canvas and loads the first step's pages, so playback rests. */
async function start(h: Harness, width = 400, height = 800) {
  h.player.resize(width, height, 1);
  await h.load();
  await h.load();
}

/** Checks two frames match, numbers to a tolerance, views by identity. */
function expectClose(a: unknown, b: unknown, path = "frame"): void {
  if (typeof a === "number" && typeof b === "number") {
    expect(a, path).toBeCloseTo(b, 6);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    expect(a.length, path).toBe(b.length);
    a.forEach((x, i) => expectClose(x, b[i], `${path}[${i}]`));
  } else if (typeof a === "object" && a && typeof b === "object" && b) {
    for (const key of Object.keys(a)) {
      const x = (a as Record<string, unknown>)[key];
      const y = (b as Record<string, unknown>)[key];
      if (key === "view") expect(x, path).toBe(y);
      else expectClose(x, y, `${path}.${key}`);
    }
  } else {
    expect(a, path).toBe(b);
  }
}

describe("before the first size", () => {
  it("loads and draws nothing, and navigation picks the starting step", async () => {
    const h = harness();
    h.player.next();
    h.player.next();
    h.player.previous();
    await flush();
    expect(h.readLog).toEqual([]);
    expect(h.frames).toEqual([]);
    expect(h.events).toEqual([]);
    expect(h.player.index).toBeNull();
    expect(h.player.loading).toBe(false);

    h.player.resize(400, 800, 2);
    expect(h.sizes).toEqual([[400, 800, 2]]);
    expect(h.readLog).toContain(file(0));
    expect(h.player.loading).toBe(true);
    await h.load();
    await h.load();
    expect(h.steps()).toEqual([1]);
    expect(h.player.index).toBe(1);
  });

  it("honours startIndex and rejects a bad one", async () => {
    const h = harness({ startIndex: 4 });
    await start(h);
    expect(h.steps()).toEqual([4]);
    expect(() => harness({ startIndex: 6 })).toThrow(RangeError);
    expect(() => harness({ startIndex: -1 })).toThrow(RangeError);
  });

  it("shows the first step at rest, after drawing its background", async () => {
    const h = harness();
    h.player.resize(400, 800, 1);
    expect(h.frames).toHaveLength(1);
    expect(h.last().layers).toEqual([]);
    expect(h.last().background).toBe("#102030");
    expect(h.types()).toEqual(["loading"]);
    await h.load();
    expect(h.last().layers).toHaveLength(1);
    expect(h.types()).toEqual(["loading", "loading", "step", "camera-settled"]);
    expect(h.loadings()).toEqual([true, false]);
    expect(h.scheduled.size).toBe(0);
    expect(h.clockStats.requested).toBe(0);
  });

  it("emits boundary while still unsized", () => {
    const h = harness();
    h.player.previous();
    expect(h.events).toEqual([{ type: "boundary", edge: "start" }]);
  });
});

describe("navigation", () => {
  it("adds up quick taps while loading; the latest target wins", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.events.length = 0;
    h.player.next();
    h.player.next();
    h.player.next();
    // The first tap stays inside view 0 and starts at once.
    expect(h.player.index).toBe(1);
    expect(h.loadings()).toEqual([true]);
    h.player.previous();
    expect(h.loadings()).toEqual([true]);
    await h.load();
    await h.load();
    expect(h.steps()).toEqual([1, 2]);
    expect(h.loadings()).toEqual([true, false]);
    const loading = h.events.find((e) => e.type === "loading");
    expect(loading).toEqual({ type: "loading", loading: true, index: 2 });
  });

  it("cancels the pending target when it equals the current step", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.events.length = 0;
    h.player.goTo(4);
    expect(h.player.loading).toBe(true);
    h.player.goTo(0);
    expect(h.player.loading).toBe(false);
    expect(h.events).toEqual([
      { type: "loading", loading: true, index: 4 },
      { type: "loading", loading: false, index: 4 },
    ]);
    await h.load();
    expect(h.steps()).toEqual([]);
    expect(h.player.index).toBe(0);
  });

  it("emits boundary past either end and changes nothing", async () => {
    const h = harness({ startIndex: 5 });
    await start(h);
    h.events.length = 0;
    h.player.next();
    expect(h.events).toEqual([{ type: "boundary", edge: "end" }]);
    h.player.goTo(0);
    h.player.goTo(5);
    h.events.length = 0;
    h.player.goTo(0);
    h.player.previous();
    expect(h.events.filter((e) => e.type === "boundary")).toEqual([
      { type: "boundary", edge: "start" },
    ]);
    expect(h.player.index).toBe(5);
  });

  it("goTo throws RangeError for a bad index", async () => {
    const h = harness();
    await start(h);
    for (const bad of [-1, 6, 1.5, NaN, Infinity]) {
      expect(() => h.player.goTo(bad)).toThrow(RangeError);
    }
    expect(h.player.index).toBe(0);
  });

  it("moves between steps with a transition driven by the clock", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.events.length = 0;
    h.player.next();
    expect(h.steps()).toEqual([1]);
    expect(h.player.index).toBe(1);
    expect(h.scheduled.size).toBe(1);
    const before = h.frames.length;
    h.advance(200);
    h.advance(100);
    expect(h.frames.length).toBe(before + 2);
    h.advance(100);
    expect(h.scheduled.size).toBe(0);
    const rest = h.last();
    expect(rest.layers).toHaveLength(1);
    expect(h.clockStats.maxScheduled).toBe(1);
  });

  it("does not request frames at rest", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    expect(h.clockStats.requested).toBe(0);
    h.player.resize(300, 500, 1);
    h.player.next();
    h.runFrames();
    const requested = h.clockStats.requested;
    expect(requested).toBeGreaterThan(0);
    await flush();
    h.advance(1000);
    expect(h.clockStats.requested).toBe(requested);
  });
});

describe("retargeting mid-flight", () => {
  it("continues from the frame on screen", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.goTo(2);
    h.advance(150);
    const before = h.last();
    h.player.next();
    h.advance(0);
    expectClose(h.last(), before);
    // And it then runs on to the new target.
    h.runFrames();
    expect(h.player.index).toBe(3);
    expect(h.scheduled.size).toBe(0);
  });

  it("continues from the frame on screen when going back", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.goTo(1);
    h.advance(120);
    const before = h.last();
    h.player.goTo(0);
    h.advance(0);
    expectClose(h.last(), before);
    h.runFrames();
    expect(h.steps()).toEqual([0, 1, 0]);
  });
});

describe("waiting for pages during a transition", () => {
  it("lets the transition finish, then starts when the pages arrive", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.player.goTo(2);
    await h.load();
    h.runFrames(100);
    h.player.goTo(4);
    expect(h.player.loading).toBe(true);
    expect(h.player.index).toBe(2);
    h.runFrames();
    expect(h.scheduled.size).toBe(0);
    expect(h.player.index).toBe(2);
    h.events.length = 0;
    await h.load();
    expect(h.steps()).toEqual([4]);
    expect(h.loadings()).toEqual([false]);
    expect(h.scheduled.size).toBe(1);
  });

  it("starts mid-flight when the pages arrive before the end", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.player.goTo(2);
    await h.load();
    h.advance(100);
    h.player.goTo(4);
    h.advance(50);
    const before = h.last();
    h.events.length = 0;
    await h.load();
    expect(h.steps()).toEqual([4]);
    h.advance(0);
    expectClose(h.last(), before);
  });
});

describe("failed pages", () => {
  it("skips a failed view going forward and emits error once", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.events.length = 0;
    h.player.goTo(2);
    const cause = new Error("bad");
    await h.fail(file(1), cause);
    expect(h.events.find((e) => e.type === "error")).toEqual({
      type: "error",
      viewIndex: 1,
      file: file(1),
      cause,
    });
    expect(h.player.loading).toBe(true);
    await h.load();
    expect(h.errors()).toEqual([1]);
    // Entered at the first step of view 2.
    expect(h.steps()).toEqual([4]);
  });

  it("skips going backward and enters at the last step of the view", async () => {
    const h = harness({ neighbours: 0, startIndex: 4 });
    await start(h);
    h.events.length = 0;
    h.player.previous();
    await h.fail(file(1));
    await h.load();
    expect(h.errors()).toEqual([1]);
    expect(h.steps()).toEqual([1]);
    expect(h.player.index).toBe(1);
  });

  it("drops the target when no view is left, at the end", async () => {
    const h = harness({ neighbours: 0, startIndex: 4 });
    await start(h);
    h.events.length = 0;
    h.player.next();
    await h.fail(file(3));
    expect(h.errors()).toEqual([3]);
    expect(h.loadings()).toEqual([true, false]);
    expect(h.steps()).toEqual([]);
    expect(h.events).toContainEqual({ type: "boundary", edge: "end" });
    expect(h.player.index).toBe(4);
    expect(h.player.loading).toBe(false);
  });

  it("drops the target when no view is left, at the start", async () => {
    const h = harness({ neighbours: 0, startIndex: 2 });
    await start(h);
    h.events.length = 0;
    h.player.goTo(1);
    await h.fail(file(0));
    expect(h.errors()).toEqual([0]);
    expect(h.events).toContainEqual({ type: "boundary", edge: "start" });
    expect(h.player.index).toBe(2);
    expect(h.loadings()).toEqual([true, false]);
  });

  it("emits no loading events when the view after a failed one is ready", async () => {
    const h = harness({ neighbours: 2 });
    h.player.resize(400, 800, 1);
    await h.fail(file(1));
    await h.load();
    await h.load();
    h.events.length = 0;
    h.player.goTo(2);
    expect(h.types()).toEqual(["error", "step", "camera-moving"]);
    expect(h.player.index).toBe(4);
  });

  it("does not emit for a failing neighbour until the reader goes there", async () => {
    const h = harness();
    h.player.resize(400, 800, 1);
    await h.load(file(0));
    await h.fail(file(1));
    await h.load();
    expect(h.steps()).toEqual([0]);
    expect(h.errors()).toEqual([]);
    h.player.goTo(2);
    expect(h.errors()).toEqual([1]);
    await h.load();
    expect(h.steps()).toEqual([0, 4]);
  });

  it("can retry a failed view when the reader comes back later", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.player.goTo(2);
    await h.fail(file(1));
    await h.load();
    expect(h.steps()).toEqual([0, 4]);
    h.runFrames();
    const reads = h.readLog.filter((f) => f === file(1)).length;
    h.player.goTo(2);
    expect(h.readLog.filter((f) => f === file(1)).length).toBe(reads + 1);
    await h.load();
    expect(h.errors()).toEqual([1]);
    expect(h.player.index).toBe(2);
  });

  it("tries forward then backward for the first step", async () => {
    const h = harness({ neighbours: 0, startIndex: 2 });
    h.player.resize(400, 800, 1);
    await h.fail(file(1));
    await h.fail(file(2));
    await h.fail(file(3));
    await h.load();
    expect(h.errors()).toEqual([1, 2, 3]);
    // Backward from the start: the last step of view 0.
    expect(h.steps()).toEqual([1]);
    expect(h.loadings()).toEqual([true, false]);
  });

  it("stays empty and stops when no view is playable", async () => {
    const h = harness({ neighbours: 0, startIndex: 2 });
    h.player.resize(400, 800, 1);
    for (let i = 0; i < 10; i++) {
      for (let v = 0; v < 4; v++) await h.fail(file(v));
    }
    expect(h.errors().sort()).toEqual([0, 1, 2, 3]);
    expect(h.player.index).toBeNull();
    expect(h.player.loading).toBe(false);
    expect(h.types()).not.toContain("boundary");
    expect(h.steps()).toEqual([]);
    expect(h.reads).toEqual([]);
    const reads = h.readLog.length;
    await flush();
    h.player.resize(300, 600, 1);
    await flush();
    expect(h.readLog.length).toBe(reads + 0);
  });

  it("does not retry by itself, only on user input", async () => {
    const h = harness({ neighbours: 1 });
    h.player.resize(400, 800, 1);
    for (let i = 0; i < 5; i++) {
      for (let v = 0; v < 4; v++) await h.fail(file(v));
    }
    expect(h.player.index).toBeNull();
    const reads = h.readLog.length;
    expect(reads).toBeLessThanOrEqual(8);
    h.player.next();
    expect(h.readLog.length).toBeGreaterThan(reads);
  });
});

describe("page lifetime", () => {
  it("keeps the pages of a fading view until the fade ends", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.player.goTo(2);
    await h.load();
    expect(h.player.index).toBe(2);
    h.advance(100);
    expect(h.open(file(0))).toBe(1);
    expect(h.open(file(1))).toBe(1);
    h.runFrames();
    expect(h.open(file(0))).toBe(0);
    expect(h.open(file(1))).toBe(1);
    expect(h.violations).toEqual([]);
  });

  it("keeps the old view while a pending target is unready at rest", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.player.goTo(4);
    expect(h.open(file(0))).toBe(1);
    await h.load();
    expect(h.open(file(0))).toBe(1);
    h.runFrames();
    expect(h.open(file(0))).toBe(0);
  });

  it("redraws a visible page replaced by a sharper bitmap", async () => {
    const h = harness();
    await start(h);
    const count = h.frames.length;
    h.player.resize(800, 1600, 1);
    expect(h.frames.length).toBe(count + 1);
    await h.load();
    expect(h.frames.length).toBeGreaterThan(count + 1);
    expect(h.open(file(0))).toBe(1);
    expect(h.scheduled.size).toBe(0);
  });
});

describe("rapid navigation", () => {
  it.each([5, 16, 50, 120])(
    "bounds layers and bitmaps with a tap every %i ms",
    async (interval) => {
      const views = 24;
      const h = harness({
        cellCounts: Array.from({ length: views }, () => 1),
        transitionMs: 1000,
        auto: true,
      });
      await start(h);
      let most = 0;
      let mostOpen = 0;
      for (let i = 1; i < views; i++) {
        h.player.next();
        await flush();
        h.advance(interval);
        await flush();
        most = Math.max(most, h.last().layers.length);
        mostOpen = Math.max(
          mostOpen,
          h.bitmaps.filter((b) => !b.closed).length,
        );
      }
      expect(h.player.index).toBe(views - 1);
      expect(MAX_TRANSITION_LAYERS).toBe(4);
      expect(most).toBeLessThanOrEqual(4);
      // The layers, the target's neighbour, and the planned pages overlap.
      expect(mostOpen).toBeLessThanOrEqual(7);

      for (let i = 0; i < 5; i++) {
        h.runFrames();
        await flush();
      }
      const planned = [views - 2, views - 1].map(file);
      const open = h.bitmaps.filter((b) => !b.closed).map((b) => b.file);
      expect(new Set(open)).toEqual(new Set(planned));
      expect(open).toHaveLength(planned.length);
      expect(h.violations).toEqual([]);
    },
  );
});

describe("resize", () => {
  it("redraws synchronously at rest", async () => {
    const h = harness();
    await start(h);
    const count = h.frames.length;
    h.player.resize(300, 500, 2);
    expect(h.frames.length).toBe(count + 1);
    expect(h.sizes[h.sizes.length - 1]).toEqual([300, 500, 2]);
    expect(h.scheduled.size).toBe(0);
  });

  it("adapts a running transition and redraws", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.goTo(2);
    h.advance(100);
    const count = h.frames.length;
    h.player.resize(200, 300, 1);
    expect(h.frames.length).toBe(count + 1);
    h.runFrames();
    expectClose(
      h.last(),
      stepFrame(h.player.steps[2]!, { width: 200, height: 300 }),
    );
    expect(h.clockStats.maxScheduled).toBe(1);
  });

  it("redraws the background while the first step loads", async () => {
    const h = harness();
    h.player.resize(400, 800, 1);
    const count = h.frames.length;
    h.player.resize(300, 500, 1);
    expect(h.frames.length).toBe(count + 1);
    expect(h.last().layers).toEqual([]);
    expect(h.loadings()).toEqual([true]);
  });

  it("treats a bad size as hidden, and recovers", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.next();
    expect(h.scheduled.size).toBe(1);
    const count = h.frames.length;
    for (const bad of [0, -5, NaN, Infinity]) h.player.resize(bad, 100, 1);
    h.player.resize(100, 0, 1);
    h.player.resize(100, 100, NaN);
    expect(h.scheduled.size).toBe(0);
    expect(h.frames.length).toBe(count);
    expect(() => {
      h.player.next();
      h.player.previous();
      h.player.goTo(3);
    }).not.toThrow();
    h.advance(1000);
    expect(h.frames.length).toBe(count);
    expect(h.player.index).toBe(1);
    h.player.resize(400, 800, 1);
    expect(h.frames.length).toBe(count + 1);
    await flush();
    h.runFrames();
    expect(h.player.index).toBe(3);
    expect(h.scheduled.size).toBe(0);
    expect(h.violations).toEqual([]);
  });

  it("recovers the loading state after being hidden", async () => {
    const h = harness();
    h.player.resize(400, 800, 1);
    h.player.resize(0, 0, 1);
    expect(h.loadings()).toEqual([true, false]);
    h.player.resize(400, 800, 1);
    expect(h.loadings()).toEqual([true, false, true]);
    await h.load();
    await h.load();
    expect(h.player.index).toBe(0);
  });
});

describe("padding", () => {
  const viewport = { width: 400, height: 800 };

  it("refits the resting step at once, with no step event", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    const steps = h.steps().length;
    expect(h.player.padding).toBe(0.04);
    h.player.padding = 0;
    expect(h.player.padding).toBe(0);
    expectClose(
      h.last(),
      stepFrame(h.player.steps[0]!, viewport, { padding: 0 }),
    );
    // The cell is 0.3 x 0.2 page heights: its width reaches both edges.
    expect(h.last().camera.zoom * 0.3).toBeCloseTo(400);
    expect(h.player.index).toBe(0);
    expect(h.steps()).toHaveLength(steps);
    expect(h.scheduled.size).toBe(0);
    expect(h.events.at(-1)).toEqual({ type: "camera-settled" });
  });

  it("lets a running move go on to the new fit", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.goTo(2);
    h.advance(100);
    h.player.padding = 0;
    expect(h.scheduled.size).toBe(1);
    h.advance(299);
    expect(h.scheduled.size).toBe(1);
    h.advance(1);
    expect(h.scheduled.size).toBe(0);
    expect(h.player.index).toBe(2);
    expectClose(
      h.last(),
      stepFrame(h.player.steps[2]!, viewport, { padding: 0 }),
    );
  });

  it("drops the zoom, but only if the value is new", async () => {
    const h = harness();
    await start(h);
    h.player.zoomAt(100, 100, 2);
    h.player.padding = 0.04;
    expect(h.player.zoom).toBeCloseTo(2);
    h.player.padding = 0;
    expect(h.player.zoom).toBe(1);
    expect(h.events).toContainEqual({ type: "zoom", factor: 1 });
  });

  it("decodes the page again when it is drawn larger", async () => {
    const h = harness({ auto: true, padding: 0.4 });
    await start(h);
    await flush();
    const heights = () =>
      h.decodes.filter((d) => d.file === "p0.jpg").map((d) => d.height);
    const before = heights().length;
    const largest = Math.max(...heights());
    h.player.padding = 0;
    await flush();
    expect(heights().length).toBeGreaterThan(before);
    expect(heights().at(-1)).toBeGreaterThan(largest);
    expect(h.violations).toEqual([]);
  });

  it("can be set before the first size and while hidden", async () => {
    const h = harness({ auto: true });
    h.player.padding = 0.1;
    await start(h);
    await flush();
    h.player.resize(0, 0, 1);
    h.player.padding = 0;
    h.player.resize(400, 800, 1);
    expectClose(
      h.last(),
      stepFrame(h.player.steps[0]!, viewport, { padding: 0 }),
    );
  });

  it("reaches a move that was running when the canvas was hidden", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.goTo(2);
    h.advance(100);
    h.player.resize(0, 0, 1);
    h.player.padding = 0;
    // The move's time runs out meanwhile: the next frame is its last.
    h.advance(1000);
    const count = h.frames.length;
    h.player.resize(400, 800, 1);
    expectClose(
      h.frames[count],
      stepFrame(h.player.steps[2]!, viewport, { padding: 0 }),
    );
  });

  it("rejects a value that leaves no room, and keeps the old one", async () => {
    const h = harness();
    await start(h);
    for (const bad of [-0.1, 0.5, NaN, Infinity]) {
      expect(() => (h.player.padding = bad)).toThrow(RangeError);
    }
    expect(h.player.padding).toBe(0.04);
  });
});

describe("events and reentrancy", () => {
  it("lets a callback call next from the step event", async () => {
    const seen: number[] = [];
    const h = harness({
      auto: true,
      onEvent(event) {
        if (event.type === "step") {
          seen.push(event.index);
          if (event.index < 3) h.player.next();
        }
      },
    });
    h.player.resize(400, 800, 1);
    await flush();
    await flush();
    h.runFrames();
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(h.player.index).toBe(3);
  });

  it("lets a callback destroy the player; no events follow", async () => {
    const events: PlayerEvent[] = [];
    const h = harness({
      onEvent(event) {
        events.push(event);
        if (event.type === "loading") h.player.destroy();
      },
    });
    h.player.resize(400, 800, 1);
    await h.load();
    await flush();
    expect(events).toEqual([{ type: "loading", loading: true, index: 0 }]);
    expect(h.bitmaps.every((b) => b.closed)).toBe(true);
  });

  it("keeps its state when a callback throws, and rethrows", async () => {
    let throwing = false;
    const h = harness({
      auto: true,
      onEvent(event) {
        if (event.type === "step" && throwing) throw new Error("boom");
      },
    });
    await start(h);
    await flush();
    throwing = true;
    expect(() => h.player.next()).toThrow("boom");
    expect(h.player.index).toBe(1);
    expect(h.scheduled.size).toBe(1);
    throwing = false;
    h.player.next();
    expect(h.player.index).toBe(2);
    h.runFrames();
    expect(h.scheduled.size).toBe(0);
  });

  it("rethrows from the method that triggered the callback", async () => {
    const h = harness({
      auto: true,
      onEvent(event) {
        if (event.type === "boundary") throw new Error("boom");
      },
    });
    await start(h);
    expect(() => h.player.previous()).toThrow("boom");
    expect(h.player.index).toBe(0);
    expect(h.player.loading).toBe(false);
  });

  it("emits events in order for one skip and start", async () => {
    const h = harness({ neighbours: 0 });
    await start(h);
    h.events.length = 0;
    h.player.goTo(2);
    await h.fail(file(1));
    await h.load();
    expect(h.types()).toEqual([
      "loading",
      "error",
      "loading",
      "step",
      "camera-moving",
    ]);
  });
});

describe("transitionMs 0", () => {
  it("jumps with no frame loop", async () => {
    const h = harness({ auto: true, transitionMs: 0 });
    await start(h);
    await flush();
    const count = h.frames.length;
    h.player.next();
    expect(h.player.index).toBe(1);
    expect(h.clockStats.requested).toBe(0);
    expect(h.frames.length).toBe(count + 1);
    h.player.goTo(5);
    await flush();
    await flush();
    expect(h.clockStats.requested).toBe(0);
    expect(h.player.index).toBe(5);
    expect(h.last().layers).toHaveLength(1);
  });
});

describe("animate and stepMs", () => {
  /** How long the move to the next step takes, to 10 ms. */
  function timeNext(h: Harness): number {
    h.player.next();
    let ms = 0;
    for (; h.scheduled.size > 0 && ms < 5000; ms += 10) h.advance(10);
    return ms;
  }

  it("replaces the walkthrough's own times, from the next move", async () => {
    const h = harness({ auto: true, transitionMs: 600 });
    await start(h);
    await flush();
    expect(timeNext(h)).toBe(600);
    h.player.stepMs = 300;
    expect(timeNext(h)).toBe(300);
    await flush();
    h.player.next();
    h.advance(100);
    h.player.stepMs = 1200;
    h.advance(200);
    expect(h.scheduled.size).toBe(0);
  });

  it("goes back to the walkthrough's own times with null", async () => {
    const h = harness({ auto: true, transitionMs: 600, stepMs: 300 });
    await start(h);
    await flush();
    expect(timeNext(h)).toBe(300);
    h.player.stepMs = null;
    expect(timeNext(h)).toBe(600);
  });

  it("cuts with stepMs 0 or animate off, whatever stepMs says", async () => {
    for (const options of [{ stepMs: 0 }, { animate: false, stepMs: 300 }]) {
      const h = harness({ auto: true, ...options });
      await start(h);
      await flush();
      expect(timeNext(h)).toBe(0);
      expect(h.player.index).toBe(1);
    }
  });

  it("animates an authored cut when given a time", async () => {
    const h = harness({ auto: true, transitionMs: 0 });
    await start(h);
    await flush();
    expect(timeNext(h)).toBe(0);
    h.player.stepMs = 300;
    expect(timeNext(h)).toBe(300);
  });
});

describe("a walkthrough with no playable steps", () => {
  it("makes every method a no-op", async () => {
    const h = harness({
      missingFiles: new Set([0, 1, 2, 3].map(file)),
    });
    expect(h.player.steps).toEqual([]);
    h.player.resize(400, 800, 1);
    h.player.next();
    h.player.previous();
    h.player.goTo(0);
    h.player.resize(0, 0, 1);
    h.player.destroy();
    await flush();
    expect(h.events).toEqual([]);
    expect(h.frames).toEqual([]);
    expect(h.readLog).toEqual([]);
    expect(h.player.index).toBeNull();
    expect(h.player.loading).toBe(false);
  });
});

describe("destroy", () => {
  it("is harmless before the first size", async () => {
    const h = harness();
    h.player.destroy();
    h.player.resize(400, 800, 1);
    h.player.next();
    expect(() => h.player.goTo(99)).not.toThrow();
    await flush();
    expect(h.readLog).toEqual([]);
    expect(h.events).toEqual([]);
  });

  it("closes late loads while waiting", async () => {
    const h = harness();
    h.player.resize(400, 800, 1);
    h.events.length = 0;
    h.player.destroy();
    await h.load();
    await h.load();
    expect(h.bitmaps.length).toBeGreaterThan(0);
    expect(h.bitmaps.every((b) => b.closed)).toBe(true);
    expect(h.events).toEqual([]);
    expect(h.frames.length).toBe(1);
  });

  it("cancels the frame and closes pages mid-transition", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.next();
    expect(h.scheduled.size).toBe(1);
    h.events.length = 0;
    h.player.destroy();
    expect(h.scheduled.size).toBe(0);
    expect(h.bitmaps.every((b) => b.closed)).toBe(true);
    h.player.next();
    h.player.resize(10, 10, 1);
    await flush();
    expect(h.events).toEqual([]);
  });

  it("is harmless at rest and when called twice", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.destroy();
    h.player.destroy();
    expect(h.bitmaps.every((b) => b.closed)).toBe(true);
    expect(h.clockStats.requested).toBe(0);
  });
});

/** Small seeded generator (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("random sequences", () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))(
    "seed %i keeps its invariants and ends at rest on the target",
    async (seed) => {
      const rand = seeded(seed);
      const int = (n: number) => Math.floor(rand() * n);
      const neighbours = int(3);
      const h = harness({
        neighbours,
        cellCounts: [2, 3, 1, 2, 1, 2],
        transitionMs: [0, 100, 400][int(3)],
      });
      const last = h.player.steps.length - 1;
      let target = 0;
      const sizes: [number, number][] = [
        [400, 800],
        [300, 500],
        [0, 0],
        [800, 400],
        [NaN, 100],
      ];
      for (let n = 0; n < 150; n++) {
        const roll = rand();
        if (roll < 0.2) {
          h.player.next();
          target = Math.min(target + 1, last);
        } else if (roll < 0.35) {
          h.player.previous();
          target = Math.max(target - 1, 0);
        } else if (roll < 0.42) {
          target = int(last + 1);
          h.player.goTo(target);
        } else if (roll < 0.52) {
          const [w, hh] = sizes[int(sizes.length)]!;
          h.player.resize(w, hh, 1 + int(2));
        } else if (roll < 0.8) {
          // Finish one pending read, or all.
          const read = h.reads[int(Math.max(h.reads.length, 1))];
          await h.load(rand() < 0.5 ? read?.file : undefined);
        } else {
          h.advance(int(300));
        }
        expect(h.clockStats.maxScheduled).toBeLessThanOrEqual(1);
        expect(h.scheduled.size).toBeLessThanOrEqual(1);
      }
      expect(h.violations).toEqual([]);

      if (rand() < 0.25) {
        // Destroy in the middle of things.
        h.player.destroy();
        const events = h.events.length;
        for (let i = 0; i < 5; i++) await h.load();
        expect(h.events.length).toBe(events);
        expect(h.scheduled.size).toBe(0);
        expect(h.bitmaps.every((b) => b.closed)).toBe(true);
        expect(h.violations).toEqual([]);
        return;
      }

      // Let everything finish.
      h.player.resize(400, 800, 1);
      for (let i = 0; i < 20; i++) {
        await h.load();
        h.runFrames();
        await flush();
      }
      expect(h.reads).toEqual([]);
      expect(h.scheduled.size).toBe(0);
      expect(h.player.loading).toBe(false);
      expect(h.player.index).toBe(target);
      const step = h.player.steps[target]!;
      expect(h.last().layers).toHaveLength(1);
      expect(h.last().layers[0]!.view).toBe(step.view);
      expect(h.last().mask).toEqual(step.mask);
      expect(h.violations).toEqual([]);
      expect(h.clockStats.maxScheduled).toBeLessThanOrEqual(1);
      // Loading events alternate.
      const loadings = h.loadings();
      loadings.forEach((value, i) => expect(value).toBe(i % 2 === 0));
      for (const event of h.events) {
        if (event.type === "step") {
          expect(h.player.steps[event.index]).toBe(event.step);
        }
      }

      h.player.destroy();
      expect(h.bitmaps.every((b) => b.closed)).toBe(true);
      expect(h.scheduled.size).toBe(0);
    },
  );

  it.each(Array.from({ length: 20 }, (_, i) => i + 100))(
    "seed %i survives failing pages without looping",
    async (seed) => {
      const rand = seeded(seed);
      const int = (n: number) => Math.floor(rand() * n);
      const h = harness({ neighbours: int(2), startIndex: int(6) });
      h.player.resize(400, 800, 1);
      for (let n = 0; n < 120; n++) {
        const roll = rand();
        if (roll < 0.25) h.player.next();
        else if (roll < 0.45) h.player.previous();
        else if (roll < 0.5) h.player.goTo(int(6));
        else if (roll < 0.55) h.player.resize(300 + int(200), 600, 1);
        else if (roll < 0.8) await h.load(file(int(4)));
        else if (roll < 0.9) await h.fail(file(int(4)));
        else h.advance(int(300));
        expect(h.clockStats.maxScheduled).toBeLessThanOrEqual(1);
      }
      // Without more input, everything settles.
      for (let i = 0; i < 10; i++) {
        await h.load();
        h.runFrames();
      }
      expect(h.scheduled.size).toBe(0);
      expect(h.violations).toEqual([]);
      const reads = h.readLog.length;
      await h.fail("none");
      h.advance(1000);
      await flush();
      expect(h.readLog.length).toBe(reads);
      const loadings = h.loadings();
      loadings.forEach((value, i) => expect(value).toBe(i % 2 === 0));
      h.player.destroy();
      for (let i = 0; i < 3; i++) await h.load();
      expect(h.bitmaps.every((b) => b.closed)).toBe(true);
    },
  );
});

describe("target", () => {
  it("is where playback is heading: the pending step, else the one shown", async () => {
    const h = harness({ neighbours: 0 });
    // The starting step, before it is shown.
    expect(h.player.target).toBe(0);
    expect(h.player.index).toBeNull();
    h.player.resize(400, 800, 1);
    await h.load();
    await h.load();
    expect(h.player.index).toBe(0);
    expect(h.player.target).toBe(0);
    h.player.goTo(4);
    expect(h.player.index).toBe(0);
    expect(h.player.target).toBe(4);
    await h.load();
    await h.load();
    expect(h.player.target).toBe(4);
  });

  it("is null when every candidate for the first step failed", async () => {
    const h = harness({ neighbours: 0 });
    h.player.resize(400, 800, 1);
    for (let i = 0; i < 4; i++) await h.fail(file(i));
    expect(h.errors()).toEqual([0, 1, 2, 3]);
    expect(h.player.index).toBeNull();
    expect(h.player.target).toBeNull();
  });
});

describe("zoom", () => {
  const fitOf = (h: Harness, index: number, w = 400, hh = 800) =>
    stepFrame(h.player.steps[index]!, { width: w, height: hh }).camera;

  it("sends the zoomed camera to the renderer, and only draws on change", async () => {
    const h = harness();
    await start(h);
    const fit = fitOf(h, 0);
    const count = h.frames.length;
    h.player.zoomAt(200, 400, 2);
    expect(h.frames.length).toBe(count + 1);
    expect(h.last().camera.zoom).toBeCloseTo(fit.zoom * 2, 6);
    expect(h.last().mask).toEqual(
      stepFrame(h.player.steps[0]!, { width: 400, height: 800 }).mask,
    );
    expect(h.player.zoom).toBeCloseTo(2, 6);
    expect(h.scheduled.size).toBe(0);
    h.player.zoomAt(200, 400, 1);
    expect(h.frames.length).toBe(count + 1 + 1);
  });

  describe("screenToView", () => {
    it("maps through the fit camera, then the zoomed one", async () => {
      const h = harness();
      await start(h);
      const fit = fitOf(h, 0);
      const at = (p: [number, number]) => [
        fit.center[0] + (p[0] - 200) / fit.zoom,
        fit.center[1] + (p[1] - 400) / fit.zoom,
      ];
      expect(h.player.screenToView([200, 400])).toEqual(fit.center);
      expect(h.player.screenToView([50, 90])).toEqual(at([50, 90]));
      h.player.zoomAt(50, 90, 2);
      // The point under the zoom's anchor stays put.
      const [x, y] = h.player.screenToView([50, 90])!;
      expect(x).toBeCloseTo(at([50, 90])[0]!, 9);
      expect(y).toBeCloseTo(at([50, 90])[1]!, 9);
      expect(h.player.screenToView([200, 400])).not.toEqual(fit.center);
    });

    it("is null while a transition runs, and with nothing shown", async () => {
      const h = harness();
      expect(h.player.screenToView([1, 1])).toBeNull();
      await start(h);
      h.player.goTo(1);
      await flush();
      h.advance(10);
      expect(h.player.screenToView([200, 400])).toBeNull();
    });
  });

  it("clamps zooming to 5x and pans inside the fit area", async () => {
    const h = harness();
    await start(h);
    const fit = fitOf(h, 0);
    h.player.zoomAt(200, 400, 100);
    expect(h.player.zoom).toBeCloseTo(5, 6);
    h.player.panBy(1e6, 1e6);
    const { camera } = h.last();
    const halfW = 400 / camera.zoom / 2;
    const halfH = 800 / camera.zoom / 2;
    const w = 400 / fit.zoom;
    const hh = 800 / fit.zoom;
    expect(camera.center[0] - halfW).toBeCloseTo(fit.center[0] - w / 2, 6);
    expect(camera.center[1] - halfH).toBeCloseTo(fit.center[1] - hh / 2, 6);
    h.player.zoomAt(200, 400, 1e-6);
    expect(h.player.zoom).toBe(1);
    expect(h.last().camera).toEqual(fit);
  });

  it("emits zoom events when the factor changes, including on reset", async () => {
    const h = harness();
    await start(h);
    const factors = () =>
      h.events.flatMap((e) => (e.type === "zoom" ? [e.factor] : []));
    h.player.zoomAt(200, 400, 2);
    h.player.panBy(5, 5);
    h.player.zoomAt(200, 400, 1.5);
    expect(factors().map((f) => +f.toFixed(6))).toEqual([2, 3]);
    h.player.resetZoom();
    expect(factors()[2]).toBe(1);
    expect(h.player.zoom).toBe(1);
    const count = h.frames.length;
    h.player.resetZoom();
    expect(factors().length).toBe(3);
    expect(h.frames.length).toBe(count + 1);
  });

  it("resetZoom draws the fit camera", async () => {
    const h = harness();
    await start(h);
    h.player.zoomAt(100, 100, 3);
    h.player.resetZoom();
    expect(h.last().camera).toEqual(fitOf(h, 0));
  });

  describe("resetZoom with a duration", () => {
    const zoomedHarness = async () => {
      const h = harness({ auto: true });
      await start(h);
      await flush();
      h.player.zoomAt(100, 300, 3);
      h.events.length = 0;
      return h;
    };

    it("eases from the zoomed camera to the fit, with no step event", async () => {
      const h = await zoomedHarness();
      const zoomed = h.last().camera;
      const fit = fitOf(h, 0);
      h.player.resetZoom(300);
      expect(h.player.zoom).toBe(1);
      expect(h.types()).toEqual(["zoom", "camera-moving"]);
      expect(h.last().camera.zoom).toBeCloseTo(zoomed.zoom, 4);
      expect(h.last().camera.center[0]).toBeCloseTo(zoomed.center[0], 4);
      h.advance(150);
      const mid = h.last().camera;
      expect(mid.zoom).toBeLessThan(zoomed.zoom);
      expect(mid.zoom).toBeGreaterThan(fit.zoom);
      h.runFrames();
      expectClose(h.last().camera, fit);
      expect(h.types()).toEqual(["zoom", "camera-moving", "camera-settled"]);
      expect(h.steps()).toEqual([]);
      expect(h.player.index).toBe(0);
      expect(h.scheduled.size).toBe(0);
    });

    it("is instant with no duration or 0, and a no-op when not zoomed", async () => {
      for (const reset of [
        (p: Player) => p.resetZoom(),
        (p: Player) => p.resetZoom(0),
      ]) {
        const h = await zoomedHarness();
        reset(h.player);
        expect(h.last().camera).toEqual(fitOf(h, 0));
        expect(h.scheduled.size).toBe(0);
        expect(h.types()).toEqual(["zoom", "camera-settled"]);
      }
      const h = await zoomedHarness();
      h.player.resetZoom(0);
      h.events.length = 0;
      h.player.resetZoom(300);
      expect(h.types()).toEqual([]);
      expect(h.scheduled.size).toBe(0);
    });

    it("retargets from the frame in flight on next()", async () => {
      const h = await zoomedHarness();
      h.player.resetZoom(300);
      h.advance(150);
      const mid = h.last().camera;
      h.player.next();
      expect(h.steps()).toEqual([1]);
      expectClose(h.last().camera, mid);
      h.runFrames();
      expectClose(h.last().camera, fitOf(h, 1));
    });

    it("eases to the fit of the slice when resting on an exitTo", async () => {
      const h = harness({ auto: true });
      await start(h);
      await h.load();
      const to = pageSliceStep(
        buildSteps(makeWalkthrough())[0]!.view,
        file(0),
      )!;
      await h.player.exitTo(to, 0);
      h.player.zoomAt(100, 300, 3);
      h.events.length = 0;
      h.player.resetZoom(300);
      h.advance(100);
      expect(h.last().camera.zoom).toBeGreaterThan(
        stepFrame(to, { width: 400, height: 800 }).camera.zoom,
      );
      h.runFrames();
      expectClose(
        h.last().camera,
        stepFrame(to, { width: 400, height: 800 }).camera,
      );
      expect(h.steps()).toEqual([]);
    });
  });

  it("is reset on next, previous and goTo, and the transition starts from the zoomed camera", async () => {
    for (const move of [(p: Player) => p.next(), (p: Player) => p.goTo(2)]) {
      const h = harness({ auto: true });
      await start(h);
      await flush();
      h.player.zoomAt(100, 300, 3);
      const zoomed = h.last().camera;
      move(h.player);
      expect(h.player.zoom).toBe(1);
      expect(h.events.some((e) => e.type === "zoom" && e.factor === 1)).toBe(
        true,
      );
      h.advance(0);
      expect(h.last().camera.zoom).toBeCloseTo(zoomed.zoom, 4);
      expect(h.last().camera.center[0]).toBeCloseTo(zoomed.center[0], 4);
      h.runFrames();
      expectClose(
        h.last(),
        stepFrame(h.player.steps[h.player.index!]!, {
          width: 400,
          height: 800,
        }),
      );
    }
  });

  it("previous resets the zoom", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.next();
    h.runFrames();
    h.player.zoomAt(100, 300, 3);
    h.player.previous();
    expect(h.player.zoom).toBe(1);
    h.runFrames();
    expect(h.player.index).toBe(0);
  });

  it("ignores zoom and pan during a transition", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.goTo(2);
    h.advance(50);
    const count = h.frames.length;
    h.player.zoomAt(100, 100, 2);
    h.player.panBy(10, 10);
    expect(h.frames.length).toBe(count);
    expect(h.player.zoom).toBe(1);
    expect(h.events.some((e) => e.type === "zoom")).toBe(false);
  });

  it("is reset on resize", async () => {
    const h = harness();
    await start(h);
    h.player.zoomAt(100, 100, 2);
    h.player.resize(300, 500, 1);
    expect(h.player.zoom).toBe(1);
    expectClose(
      h.last().camera,
      stepFrame(h.player.steps[0]!, { width: 300, height: 500 }).camera,
    );
    const zooms = h.events.flatMap((e) =>
      e.type === "zoom" ? [e.factor] : [],
    );
    expect(zooms[zooms.length - 1]).toBe(1);
  });

  it("is kept when resize repeats the same size", async () => {
    const h = harness();
    await start(h);
    h.player.zoomAt(100, 100, 2);
    h.player.resize(400, 800, 1);
    expect(h.player.zoom).toBeCloseTo(2);
  });

  it("does nothing before a size or after destroy", async () => {
    const h = harness();
    h.player.zoomAt(1, 1, 2);
    h.player.panBy(1, 1);
    expect(h.frames.length).toBe(0);
    await start(h);
    h.player.destroy();
    const count = h.frames.length;
    h.player.zoomAt(1, 1, 2);
    expect(h.frames.length).toBe(count);
  });

  it("asks for larger pages only when the zoom settles", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    const before = h.decodes.length;
    const base = Math.max(
      ...h.decodes.filter((d) => d.file === "p0.jpg").map((d) => d.height),
    );
    h.player.zoomAt(200, 400, 1.5);
    await flush();
    expect(h.decodes.length).toBe(before);
    h.player.settleZoom();
    await flush();
    const after = h.decodes.filter((d) => d.file === "p0.jpg");
    expect(Math.max(...after.map((d) => d.height))).toBeGreaterThan(base * 1.4);
    // Neighbours are unchanged.
    const p1 = h.decodes.filter((d) => d.file === "p1.jpg");
    expect(p1.length).toBe(1);
  });

  describe("setCamera", () => {
    it("goes past the reading limits, out and in", async () => {
      const h = harness();
      await start(h);
      const fit = fitOf(h, 0);
      for (const factor of [0.2, 20]) {
        const camera = {
          center: [3, -2] as [number, number],
          zoom: fit.zoom * factor,
        };
        h.player.setCamera(camera);
        expect(h.last().camera).toEqual(camera);
        expect(h.player.zoom).toBeCloseTo(factor, 6);
      }
    });

    it("keeps a pan at exactly the fit zoom, until reset", async () => {
      const h = harness();
      await start(h);
      const fit = fitOf(h, 0);
      h.events.length = 0;
      h.player.setCamera({ center: [2, 2], zoom: fit.zoom });
      expect(h.last().camera).toEqual({ center: [2, 2], zoom: fit.zoom });
      expect(h.player.restingTransform()!.viewToScreen([2, 2])).toEqual([
        200, 400,
      ]);
      // The factor is still 1, so only the camera moved.
      expect(h.types()).toEqual(["camera-settled"]);
      h.player.resetZoom();
      expect(h.last().camera).toEqual(fit);
    });

    it("leaves the limits of zoomAt and panBy as they were", async () => {
      const h = harness();
      await start(h);
      const fit = fitOf(h, 0);
      h.player.setCamera({ center: [9, 9], zoom: fit.zoom * 0.1 });
      h.player.panBy(1, 1);
      expect(h.last().camera).toEqual(fit);
      h.player.setCamera({ center: [9, 9], zoom: fit.zoom * 50 });
      h.player.zoomAt(200, 400, 1);
      expect(h.player.zoom).toBeCloseTo(5, 6);
    });

    it("is dropped by replaceWalkthrough and can be put back", async () => {
      const h = harness();
      await start(h);
      const camera = { center: [1, 1] as [number, number], zoom: 123 };
      h.player.setCamera(camera);
      h.player.replaceWalkthrough(makeWalkthrough(), 0);
      expect(h.last().camera).toEqual(fitOf(h, 0));
      h.player.setCamera(camera);
      expect(h.last().camera).toEqual(camera);
    });

    it("ignores a bad camera, and any during a transition", async () => {
      const h = harness({ auto: true });
      await start(h);
      await flush();
      let count = h.frames.length;
      h.player.setCamera({ center: [0, 0], zoom: 0 });
      h.player.setCamera({ center: [NaN, 0], zoom: 1 });
      expect(h.frames.length).toBe(count);
      h.player.goTo(2);
      h.advance(50);
      count = h.frames.length;
      h.player.setCamera({ center: [0, 0], zoom: 100 });
      expect(h.frames.length).toBe(count);
    });

    it("keeps the decoded detail when zoomed out", async () => {
      const h = harness({ auto: true });
      await start(h);
      await flush();
      const before = h.decodes.length;
      h.player.setCamera({ center: [0, 0], zoom: fitOf(h, 0).zoom * 0.1 });
      h.player.settleZoom();
      await flush();
      expect(h.decodes.length).toBe(before);
    });
  });
});

describe("restingTransform and camera events", () => {
  const cameraTypes = (h: Harness) =>
    h.types().filter((t) => t.startsWith("camera-"));
  const near = (a: readonly number[], b: readonly number[]) => {
    expect(a[0]).toBeCloseTo(b[0]!, 6);
    expect(a[1]).toBeCloseTo(b[1]!, 6);
  };

  it("is null before load and during motion, non-null at rest", async () => {
    const h = harness({ auto: true });
    expect(h.player.restingTransform()).toBeNull();
    await start(h);
    await flush();
    expect(h.player.restingTransform()).not.toBeNull();
    h.player.next();
    expect(h.player.restingTransform()).toBeNull();
    h.runFrames();
    expect(h.player.restingTransform()).not.toBeNull();
  });

  it("round-trips and matches the fitted step camera", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    const t = h.player.restingTransform() as ViewTransform;
    const fit = stepFrame(h.player.steps[0]!, {
      width: 400,
      height: 800,
    }).camera;
    expect(t.zoom).toBeCloseTo(fit.zoom, 9);
    near(t.viewToScreen(fit.center), [200, 400]);
    near(t.screenToView([200, 400]), fit.center);
    near(t.screenToView(t.viewToScreen([0.3, 0.7])), [0.3, 0.7]);
    near(t.screenToView([50, 90]), h.player.screenToView([50, 90])!);
  });

  it("follows the zoomed camera", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    const fitZoom = h.player.restingTransform()!.zoom;
    h.events.length = 0;
    h.player.zoomAt(50, 90, 2);
    const t = h.player.restingTransform()!;
    expect(t.zoom).toBeCloseTo(fitZoom * 2, 6);
    near(t.screenToView([10, 20]), h.player.screenToView([10, 20])!);
    expect(cameraTypes(h)).toEqual(["camera-settled"]);
  });

  it("emits settled after load, then moving and settled around a transition", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    expect(cameraTypes(h)).toEqual(["camera-settled"]);
    h.events.length = 0;
    h.player.next();
    expect(cameraTypes(h)).toEqual(["camera-moving"]);
    h.advance(100);
    expect(cameraTypes(h)).toEqual(["camera-moving"]);
    h.runFrames();
    expect(cameraTypes(h)).toEqual(["camera-moving", "camera-settled"]);
  });

  it("emits settled after a resize, and not for a repeated size", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.events.length = 0;
    h.player.resize(400, 800, 1);
    expect(cameraTypes(h)).toEqual([]);
    h.player.resize(300, 600, 1);
    expect(cameraTypes(h)).toEqual(["camera-settled"]);
  });

  it("replaceWalkthrough keeps the step, uses the new bounds, no transition", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.next();
    h.runFrames();
    expect(h.player.index).toBe(1);
    const reads = h.readLog.length;
    const oldBounds = h.player.steps[1]!.bounds;
    h.events.length = 0;
    const requested = h.clockStats.requested;
    const next = makeWalkthrough(undefined, undefined, 2);
    h.player.replaceWalkthrough(next, 1);
    await flush();
    expect(h.player.index).toBe(1);
    expect(cameraTypes(h)).toEqual(["camera-settled"]);
    expect(h.clockStats.requested).toBe(requested);
    expect(h.scheduled.size).toBe(0);
    expect(h.readLog.length).toBe(reads);
    const step = h.player.steps[1]!;
    expect(step.bounds).not.toEqual(oldBounds);
    const fit = stepFrame(step, { width: 400, height: 800 }).camera;
    expect(h.last().camera.zoom).toBeCloseTo(fit.zoom, 9);
    near(h.last().camera.center, fit.center);
    near(h.player.restingTransform()!.viewToScreen(fit.center), [200, 400]);
    expect(h.violations).toEqual([]);
  });

  it("replaceWalkthrough mid-transition snaps to the step and drops zoom", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    h.player.next();
    h.advance(100);
    h.player.replaceWalkthrough(makeWalkthrough(), 2);
    expect(h.scheduled.size).toBe(0);
    expect(h.player.index).toBe(2);
    expect(h.player.restingTransform()).not.toBeNull();
    expect(h.player.zoom).toBe(1);
  });

  it("replaceWalkthrough rejects a bad index and changes nothing", async () => {
    const h = harness({ auto: true });
    await start(h);
    await flush();
    const before = h.player.steps;
    for (const bad of [-1, 6, 0.5, NaN]) {
      expect(() => h.player.replaceWalkthrough(makeWalkthrough(), bad)).toThrow(
        RangeError,
      );
    }
    expect(h.player.steps).toBe(before);
  });
});

describe("enterFrom and exitTo", () => {
  /** A full-page slice of view `v`, as the Reader would pass. */
  const slice = (v: number) => {
    const view =
      buildSteps(makeWalkthrough())[v * 2 - (v > 1 ? v - 1 : 0)]!.view;
    return pageSliceStep(view, file(v))!;
  };
  const viewport = { width: 400, height: 800 };
  const fit = (step: Parameters<typeof stepFrame>[0]) =>
    stepFrame(step, viewport);

  it("draws the from-step first and reaches the start step", async () => {
    const from = slice(1);
    const h = harness({
      auto: true,
      startIndex: 0,
      enterFrom: { step: from, durationMs: 400 },
    });
    h.player.resize(400, 800, 1);
    await h.load();
    await h.load();
    await h.load();
    const start = h.player.steps[0]!;
    expect(h.steps()).toEqual([0]);
    expect(h.player.index).toBe(0);
    expect(h.scheduled.size).toBe(1);
    expectClose(h.last().camera, fit(from).camera);
    expectClose(h.last().mask, fit(from).mask);
    h.advance(200);
    const mid = h.last();
    expect(mid.camera.zoom).toBeGreaterThan(
      Math.min(fit(from).camera.zoom, fit(start).camera.zoom) - 1e-9,
    );
    expect(mid.camera.zoom).not.toBeCloseTo(fit(from).camera.zoom, 6);
    expect(mid.camera.zoom).not.toBeCloseTo(fit(start).camera.zoom, 6);
    h.advance(200);
    expect(h.scheduled.size).toBe(0);
    expectClose(h.last().camera, fit(start).camera);
    expectClose(h.last().mask, fit(start).mask);
    expect(h.violations).toEqual([]);
  });

  it("starts from fromCamera instead of the from-step's fit", async () => {
    const from = slice(1);
    const fromCamera = {
      center: [0.1, 0.3] as const,
      zoom: fit(from).camera.zoom * 2,
    };
    const h = harness({
      auto: true,
      startIndex: 0,
      enterFrom: { step: from, durationMs: 400, fromCamera },
    });
    h.player.resize(400, 800, 1);
    await h.load();
    await h.load();
    await h.load();
    expectClose(h.last().camera, fromCamera);
    h.advance(400);
    expectClose(h.last().camera, fit(h.player.steps[0]!).camera);
  });

  it("shows the first step at once if the walkthrough is replaced before it shows", async () => {
    const h = harness({
      auto: true,
      startIndex: 0,
      enterFrom: { step: slice(1), durationMs: 400 },
    });
    h.player.resize(400, 800, 1);
    h.player.replaceWalkthrough(makeWalkthrough(), 0);
    await h.load();
    await h.load();
    await h.load();
    expect(h.steps()).toEqual([0]);
    expect(h.scheduled.size).toBe(0);
    expectClose(h.last().camera, fit(h.player.steps[0]!).camera);
  });

  it("waits for the pages of the from-step too", async () => {
    const h = harness({
      startIndex: 0,
      enterFrom: { step: slice(1), durationMs: 400 },
    });
    h.player.resize(400, 800, 1);
    await h.load(file(0));
    await h.load(file(0));
    expect(h.steps()).toEqual([]);
    expect(h.player.loading).toBe(true);
    await h.load();
    await h.load();
    expect(h.steps()).toEqual([0]);
    expect(h.scheduled.size).toBe(1);
  });

  it("opens without a transition if the from-step's pages fail", async () => {
    const h = harness({ enterFrom: { step: slice(1), durationMs: 400 } });
    h.player.resize(400, 800, 1);
    await h.load(file(0));
    await h.fail(file(1));
    await h.load();
    expect(h.steps()).toEqual([0]);
    expect(h.errors()).toEqual([]);
    expect(h.scheduled.size).toBe(0);
  });

  it("starts as usual with an enterFrom duration of 0", async () => {
    const plain = harness({ auto: true });
    await start(plain);
    const h = harness({
      auto: true,
      enterFrom: { step: slice(1), durationMs: 0 },
    });
    await start(h);
    expect(h.types()).toEqual(plain.types());
    expect(h.scheduled.size).toBe(0);
    expectClose(h.last().camera, plain.last().camera);
    expectClose(h.last().mask, plain.last().mask);
  });

  it("retargets from the frame in flight on next()", async () => {
    const from = slice(1);
    const h = harness({
      auto: true,
      enterFrom: { step: from, durationMs: 400 },
    });
    await start(h);
    await h.load();
    h.advance(200);
    const mid = h.last();
    h.player.next();
    expect(h.steps()).toEqual([0, 1]);
    expectClose(h.last().camera, mid.camera);
    h.runFrames();
    expectClose(h.last().camera, fit(h.player.steps[1]!).camera);
  });

  it("exitTo resolves true after the duration, resting on the slice", async () => {
    const h = harness({ auto: true });
    await start(h);
    await h.load();
    h.events.length = 0;
    const to = slice(0);
    let result: boolean | undefined;
    void h.player.exitTo(to, 300).then((r) => (result = r));
    await h.load();
    expect(result).toBeUndefined();
    h.advance(150);
    expect(result).toBeUndefined();
    h.advance(150);
    await h.load();
    expect(result).toBe(true);
    expectClose(h.last(), fit(to));
    expect(h.steps()).toEqual([]);
    expect(h.player.index).toBe(0);
    expect(h.scheduled.size).toBe(0);
    // Terminal state: next() moves on from the slice.
    h.player.next();
    expect(h.steps()).toEqual([1]);
  });

  it("goTo of the step left transitions back from the slice", async () => {
    const h = harness({ auto: true });
    await start(h);
    await h.player.exitTo(slice(0), 0);
    h.player.goTo(0);
    expect(h.steps()).toEqual([0, 0]);
    expect(h.scheduled.size).toBe(1);
  });

  it("exitTo resolves false when superseded by next()", async () => {
    const h = harness({ auto: true });
    await start(h);
    let result: boolean | undefined;
    void h.player.exitTo(slice(0), 300).then((r) => (result = r));
    h.advance(100);
    h.player.next();
    await h.load();
    expect(result).toBe(false);
    h.runFrames();
    expectClose(h.last().camera, fit(h.player.steps[1]!).camera);
  });

  it("exitTo resolves false when superseded by another exitTo", async () => {
    const h = harness({ auto: true });
    await start(h);
    const first = h.player.exitTo(slice(0), 300);
    h.advance(100);
    const second = h.player.exitTo(slice(0), 300);
    expect(await first).toBe(false);
    h.runFrames();
    expect(await second).toBe(true);
  });

  it("exitTo resolves false when the player is destroyed", async () => {
    const h = harness({ auto: true });
    await start(h);
    const exit = h.player.exitTo(slice(0), 300);
    h.player.destroy();
    expect(await exit).toBe(false);
    expect(await h.player.exitTo(slice(0), 0)).toBe(false);
  });

  it("exitTo from a zoomed camera starts at the zoomed camera", async () => {
    const h = harness({ auto: true });
    await start(h);
    h.player.zoomAt(200, 400, 2);
    const zoomed = h.last().camera;
    const exit = h.player.exitTo(slice(0), 300);
    expectClose(h.last().camera, zoomed);
    expect(h.player.zoom).toBe(1);
    h.runFrames();
    expect(await exit).toBe(true);
  });

  it("exitTo with 0 resolves true at once", async () => {
    const h = harness({ auto: true });
    await start(h);
    const to = slice(0);
    expect(await h.player.exitTo(to, 0)).toBe(true);
    expectClose(h.last(), fit(to));
    expect(h.scheduled.size).toBe(0);
  });

  it.each([300, 0])(
    "keeps the pages of a far slice while resting on it (%i ms)",
    async (durationMs) => {
      const h = harness({ auto: true });
      await start(h);
      await h.load();
      // The last view: far from the one shown, so its pages are not planned.
      const view = buildSteps(makeWalkthrough()).at(-1)!.view;
      const name = file(3);
      const to = pageSliceStep(view, name)!;
      const exit = h.player.exitTo(to, durationMs);
      await h.load();
      h.runFrames();
      expect(await exit).toBe(true);
      await h.load();
      h.runFrames();
      await h.load();
      expect(h.open(name)).toBeGreaterThan(0);
      expectClose(h.last(), fit(to));
      expect(h.last().layers.map((l) => l.view.files)).toEqual([to.view.files]);
      expect(h.violations).toEqual([]);
    },
  );
});

describe("unmeasured pages", () => {
  const files = [0, 1, 2, 3, 4, 5].map(file);
  const real = { width: 3000, height: 2000 };
  const pages = (measured: string[], options: HarnessOptions = {}) => {
    const h = harness({
      walkthrough: buildPageWalkthrough(
        files.map((name) => ({ file: name, width: 2, height: 3 })),
      ),
      unmeasured: files.filter((name) => !measured.includes(name)),
      auto: true,
      ...options,
    });
    for (const name of measured) h.player.setPageSize(name, real);
    return h;
  };

  it("loads a page only once its size is known", async () => {
    const h = pages([]);
    h.player.resize(400, 400, 1);
    await flush();
    expect(h.readLog).toEqual([]);
    expect(h.player.loading).toBe(true);
    h.player.setPageSize(file(0), real);
    await flush();
    expect(h.readLog).toEqual([file(0)]);
    expect(h.steps()).toEqual([0]);
    expect(h.player.steps[0]!.bounds.w).toBe(1.5);
    expect(h.decodes[0]!.width / h.decodes[0]!.height).toBeCloseTo(1.5);
  });

  it("waits for the target page only", async () => {
    const h = pages([]);
    h.player.resize(400, 400, 1);
    h.player.setPageSize(file(0), real);
    await flush();
    h.player.goTo(4);
    expect(h.player.loading).toBe(true);
    h.player.setPageSize(file(4), real);
    await flush();
    h.runFrames();
    expect(h.player.index).toBe(4);
    expect(h.player.loading).toBe(false);
    expect(h.readLog).toEqual([file(0), file(4)]);
  });

  it("keeps the zoom and tells the host nothing when others arrive", async () => {
    const h = pages([]);
    h.player.resize(400, 400, 1);
    h.player.setPageSize(file(0), real);
    await flush();
    h.player.zoomAt(200, 200, 2);
    const transform = h.player.restingTransform()!.viewToScreen([0.2, 0.3]);
    const events = h.events.length;
    for (const name of files.slice(1)) h.player.setPageSize(name, real);
    await flush();
    expect(h.player.zoom).toBeCloseTo(2);
    expect(h.player.restingTransform()!.viewToScreen([0.2, 0.3])).toEqual(
      transform,
    );
    expect(h.events).toHaveLength(events);
  });

  it("does not disturb a running transition", async () => {
    const h = pages([]);
    h.player.resize(400, 400, 1);
    h.player.setPageSize(file(0), real);
    h.player.setPageSize(file(1), real);
    await flush();
    h.player.next();
    h.advance(100);
    h.player.setPageSize(file(2), real);
    h.player.setPageSize(file(5), real);
    expect(h.player.restingTransform()).toBeNull();
    h.runFrames();
    expect(h.steps()).toEqual([0, 1]);
    expect(h.player.restingTransform()).not.toBeNull();
    expect(h.violations).toEqual([]);
  });

  it("skips a page without a usable size, without reading it", async () => {
    const h = pages([]);
    const cause = new Error("damaged");
    h.player.resize(400, 400, 1);
    h.player.setPageSize(file(0), real);
    h.player.setPageSize(file(2), real);
    await flush();
    h.player.next();
    expect(h.errors()).toEqual([]);
    h.player.failPage(file(1), cause);
    await flush();
    h.runFrames();
    expect(h.events).toContainEqual({
      type: "error",
      viewIndex: 1,
      file: file(1),
      cause,
    });
    expect(h.player.index).toBe(2);
    expect(h.readLog).not.toContain(file(1));
    // Turning back skips it as well.
    h.player.previous();
    await flush();
    h.runFrames();
    expect(h.player.index).toBe(0);
  });

  it("says nothing about a failed page until it is turned to", async () => {
    const h = pages([]);
    h.player.resize(400, 400, 1);
    h.player.setPageSize(file(0), real);
    await flush();
    h.player.failPage(file(1), undefined);
    h.player.failPage(file(4), undefined);
    expect(h.errors()).toEqual([]);
  });
});
