import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import type { Camera, Point } from "@panelwalker/geometry";
import {
  buildSteps,
  frameAt,
  isDone,
  MAX_TRANSITION_LAYERS,
  resizeTransition,
  startTransition,
  stepFrame,
  type Frame,
  type Step,
  type Transition,
} from "./index.js";

const VIEWPORT = { width: 800, height: 600 };
const linear = (t: number) => t;

const concave = [
  [0.1, 0.1],
  [0.5, 0.1],
  [0.5, 0.5],
  [0.3, 0.3],
  [0.1, 0.5],
];

/** Real steps: view 0 has four cells, view 1 and view 2 one each. */
function makeSteps(overrides: { transitionMs?: number } = {}): Step[] {
  const result = parseWalkthrough({
    format: "cellwalker-walkthrough",
    version: "0.1",
    pages: [
      { file: "a.jpg", width: 1000, height: 2000 },
      { file: "b.jpg", width: 1200, height: 1800 },
      { file: "c.jpg", width: 1000, height: 1000 },
    ],
    views: [
      {
        pages: ["a.jpg"],
        background: "#1A2B3C",
        cells: [
          { shape: { type: "rect", x: 0.0, y: 0.0, w: 0.5, h: 0.4 } },
          { shape: { type: "rect", x: 0.1, y: 0.5, w: 0.2, h: 0.1 } },
          {
            shape: { type: "polygon", points: concave },
            background: "#ffffff",
          },
          { shape: { type: "rect", x: 0.2, y: 0.6, w: 0.1, h: 0.1 } },
        ],
      },
      {
        pages: ["b.jpg"],
        cells: [{ shape: { type: "rect", x: 0, y: 0, w: 0.4, h: 0.3 } }],
      },
      { pages: ["c.jpg"], background: "#00ff00", cells: [] },
    ],
    defaults: { transitionMs: overrides.transitionMs ?? 1000 },
  });
  if (!result.ok) throw new Error("test walkthrough failed to parse");
  return buildSteps(result.walkthrough);
}

const steps = makeSteps();
const [a0, a1, a2, a3, b0, c0] = steps as [Step, Step, Step, Step, Step, Step];

const run = (from: Step, to: Step, options = {}) =>
  startTransition(from, to, VIEWPORT, { easing: linear, ...options });

function expectFramesMatch(actual: Frame, expected: Frame) {
  expect(actual.camera.center[0]).toBeCloseTo(expected.camera.center[0], 9);
  expect(actual.camera.center[1]).toBeCloseTo(expected.camera.center[1], 9);
  expect(actual.camera.zoom).toBeCloseTo(expected.camera.zoom, 6);
  expect(actual.background).toBe(expected.background);
  expect(actual.layers).toEqual(expected.layers);
}

/** Signed area of a polygon, to compare outlines regardless of vertex count. */
function area(points: readonly Point[]): number {
  let sum = 0;
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]!;
    sum += x * ny - nx * y;
  });
  return sum / 2;
}

/** Whether `p` lies on the outline of `polygon`. */
function onOutline(p: Point, polygon: readonly Point[]): boolean {
  return polygon.some((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return false;
    const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    if (along < -1e-9 || along > 1 + 1e-9) return false;
    const cross = Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx);
    return cross / Math.sqrt(len2) < 1e-9;
  });
}

function expectSameOutline(
  actual: readonly Point[],
  expected: readonly Point[],
) {
  expect(Math.abs(area(actual))).toBeCloseTo(Math.abs(area(expected)), 9);
  for (const p of actual) expect(onOutline(p, expected)).toBe(true);
  for (const p of expected) expect(onOutline(p, actual)).toBe(true);
}

function visible(camera: Camera, viewport = VIEWPORT) {
  const hw = viewport.width / (2 * camera.zoom);
  const hh = viewport.height / (2 * camera.zoom);
  return {
    x0: camera.center[0] - hw,
    x1: camera.center[0] + hw,
    y0: camera.center[1] - hh,
    y1: camera.center[1] + hh,
  };
}

const times = Array.from({ length: 41 }, (_, i) => (i / 40) * 1000);

describe("stepFrame", () => {
  it("shows the step at rest", () => {
    const frame = stepFrame(a0, VIEWPORT);
    expect(frame.mask).toEqual(a0.mask);
    expect(frame.layers).toEqual([{ view: a0.view, alpha: 1 }]);
    expect(frame.background).toBe("#1a2b3c");
    // 4% of the shorter side (600) is 24 px of padding.
    expect(frame.camera.zoom).toBeCloseTo(
      Math.min(752 / a0.bounds.w, 552 / a0.bounds.h),
      9,
    );
  });

  it("takes padding from options", () => {
    const tight = stepFrame(a0, VIEWPORT, { padding: 0 }).camera.zoom;
    const loose = stepFrame(a0, VIEWPORT, { padding: 0.2 }).camera.zoom;
    expect(tight).toBeCloseTo(Math.min(800 / a0.bounds.w, 600 / a0.bounds.h));
    expect(loose).toBeLessThan(tight);
  });

  it("does not mutate or alias the step", () => {
    const before = structuredClone(a2.mask);
    const frame = stepFrame(a2, VIEWPORT);
    (frame.mask[0] as unknown as number[])[0] = 99;
    expect(a2.mask).toEqual(before);
  });
});

describe("defaults and duration", () => {
  it("uses ease-in-out cubic", () => {
    const t = startTransition(a0, a1, VIEWPORT);
    const mid = frameAt(t, 500);
    const quarter = frameAt(t, 250);
    // Cubic ease-in at t = 0.25 is 4 * 0.25^3 = 0.0625.
    const z0 = stepFrame(a0, VIEWPORT).camera.zoom;
    const z1 = stepFrame(a1, VIEWPORT).camera.zoom;
    expect(quarter.camera.zoom).toBeCloseTo(z0 * (z1 / z0) ** 0.0625, 6);
    expect(mid.camera.zoom).toBeCloseTo(Math.sqrt(z0 * z1), 6);
  });

  it("lasts the target's transitionMs", () => {
    const t = run(a0, a1);
    expect(t.durationMs).toBe(1000);
    expect(isDone(t, 999)).toBe(false);
    expect(isDone(t, 1000)).toBe(true);
  });

  it("takes an explicit durationMs over the target's transitionMs", () => {
    const t = run(a0, a1, { durationMs: 250 });
    expect(t.durationMs).toBe(250);
    expect(isDone(t, 249)).toBe(false);
    expect(isDone(t, 250)).toBe(true);
  });

  it("is done at once with a durationMs of 0", () => {
    expect(isDone(run(a0, a1, { durationMs: 0 }), 0)).toBe(true);
  });

  it("treats times before the start as 0", () => {
    const t = run(a0, a1);
    expectFramesMatch(frameAt(t, -50), frameAt(t, 0));
    expectFramesMatch(frameAt(t, Number.NaN), frameAt(t, 0));
  });

  it("clamps an overshooting easing", () => {
    const t = run(a0, a1, { easing: (x: number) => x * 3 - 0.5 });
    for (const ms of times) {
      const frame = frameAt(t, ms);
      const z0 = frameAt(t, 0).camera.zoom;
      const z1 = stepFrame(a1, VIEWPORT).camera.zoom;
      expect(frame.camera.zoom).toBeGreaterThanOrEqual(Math.min(z0, z1) - 1e-6);
      expect(frame.camera.zoom).toBeLessThanOrEqual(Math.max(z0, z1) + 1e-6);
      expect(frame.mask.every((p) => p.every(Number.isFinite))).toBe(true);
      expect(frame.background).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(frameAt(t, 100).background).toBe(frameAt(t, 0).background);
  });
});

describe("transitionMs 0", () => {
  const instant = makeSteps({ transitionMs: 0 });

  it("is done immediately and shows the target", () => {
    const t = startTransition(instant[0]!, instant[1]!, VIEWPORT);
    expect(isDone(t, 0)).toBe(true);
    expect(frameAt(t, 0)).toEqual(stepFrame(instant[1]!, VIEWPORT));
  });

  it("cuts across views", () => {
    const t = startTransition(instant[0]!, instant[4]!, VIEWPORT);
    expect(frameAt(t, 0).layers).toEqual([
      { view: instant[4]!.view, alpha: 1 },
    ]);
  });
});

describe("zoom", () => {
  it("blends by ratio: 1x to 4x is 2x halfway", () => {
    const t = run(a0, a1);
    const tweaked: Transition = {
      ...t,
      fromCamera: { center: [0, 0], zoom: 100 },
      toCamera: { center: [1, 1], zoom: 400 },
    };
    expect(frameAt(tweaked, 500).camera.zoom).toBeCloseTo(200, 9);
  });

  it("does not produce NaN when the zooms are equal or nearly equal", () => {
    const t = run(a0, a1);
    for (const toZoom of [100, 100 * (1 + 1e-12), 100 * (1 + 1e-7)]) {
      const same: Transition = {
        ...t,
        fromCamera: { center: [0, 0], zoom: 100 },
        toCamera: { center: [2, 4], zoom: toZoom },
      };
      for (const ms of times.slice(0, -1)) {
        const { camera, mask } = frameAt(same, ms);
        expect(Number.isFinite(camera.zoom)).toBe(true);
        expect(camera.center.every(Number.isFinite)).toBe(true);
        expect(mask.every((p) => p.every(Number.isFinite))).toBe(true);
      }
      // With equal zooms the center moves with eased progress.
      expect(frameAt(same, 500).camera.center[0]).toBeCloseTo(1, 6);
    }
  });

  it("matches the target at the end of the path", () => {
    const t = run(a0, a1);
    const near = frameAt(t, 999.999);
    const end = stepFrame(a1, VIEWPORT);
    expect(near.camera.zoom).toBeCloseTo(end.camera.zoom, 2);
    expect(near.camera.center[0]).toBeCloseTo(end.camera.center[0], 4);
  });
});

describe("mask containment", () => {
  const pairs: [Step, Step][] = [
    [a0, a1],
    [a1, a0],
    [a0, a2],
    [a2, a3],
    [a3, a0],
    [a1, a3],
    [a0, b0],
    [b0, c0],
  ];
  const viewports = [VIEWPORT, { width: 300, height: 900 }];

  it.each(pairs.map(([f, t], i) => [i, f, t] as const))(
    "pair %i stays inside the visible rectangle",
    (_i, from, to) => {
      for (const viewport of viewports) {
        const t = startTransition(from, to, viewport, {
          easing: linear,
        });
        for (const ms of times) {
          const frame = frameAt(t, ms);
          const v = visible(frame.camera, viewport);
          for (const [x, y] of frame.mask) {
            expect(x).toBeGreaterThanOrEqual(v.x0 - 1e-9);
            expect(x).toBeLessThanOrEqual(v.x1 + 1e-9);
            expect(y).toBeGreaterThanOrEqual(v.y0 - 1e-9);
            expect(y).toBeLessThanOrEqual(v.y1 + 1e-9);
          }
        }
      }
    },
  );

  it("moves the visible rectangle's corners in straight lines", () => {
    const t = run(a0, a1);
    const v0 = visible(frameAt(t, 0).camera);
    const v1 = visible(stepFrame(a1, VIEWPORT).camera);
    for (const ms of times.slice(1, -1)) {
      const s = ms / 1000;
      const v = visible(frameAt(t, ms).camera);
      // Linear easing: every corner is a linear blend, at the same fraction
      // as the mask points (which reach s = e only when zoom is equal).
      const f = (v.x0 - v0.x0) / (v1.x0 - v0.x0);
      expect((v.x1 - v0.x1) / (v1.x1 - v0.x1)).toBeCloseTo(f, 6);
      expect((v.y0 - v0.y0) / (v1.y0 - v0.y0)).toBeCloseTo(f, 6);
      expect((v.y1 - v0.y1) / (v1.y1 - v0.y1)).toBeCloseTo(f, 6);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(s).toBeGreaterThan(0);
    }
  });
});

describe("background", () => {
  it("blends per channel in sRGB, ignoring hex case", () => {
    const t = run(a0, a2); // #1A2B3C -> #ffffff
    expect(frameAt(t, 0).background).toBe("#1a2b3c");
    expect(frameAt(t, 500).background).toBe("#8d959e");
    expect(frameAt(t, 1000).background).toBe("#ffffff");
  });
});

describe("layers", () => {
  const viewOf = (s: Step) => s.view;

  it("does not cross-fade within a view", () => {
    const t = run(a0, a1);
    for (const ms of times) {
      expect(frameAt(t, ms).layers).toEqual([{ view: viewOf(a0), alpha: 1 }]);
    }
  });

  it("cross-fades into another view with the eased value", () => {
    const t = run(a0, b0);
    expect(frameAt(t, 0).layers).toEqual([{ view: viewOf(a0), alpha: 1 }]);
    expect(frameAt(t, 250).layers).toEqual([
      { view: viewOf(a0), alpha: 1 },
      { view: viewOf(b0), alpha: 0.25 },
    ]);
    expect(frameAt(t, 1000).layers).toEqual([{ view: viewOf(b0), alpha: 1 }]);
  });

  it("continues a partly transparent top layer to 1 within its view", () => {
    const first = run(a0, b0);
    const second = startTransition(
      { transition: first, elapsedMs: 400 },
      b0,
      VIEWPORT,
      { easing: linear },
    );
    expect(frameAt(second, 0).layers).toEqual([
      { view: viewOf(a0), alpha: 1 },
      { view: viewOf(b0), alpha: 0.4 },
    ]);
    expect(frameAt(second, 500).layers[1]!.alpha).toBeCloseTo(0.7, 9);
    expect(frameAt(second, 1000).layers).toEqual([
      { view: viewOf(b0), alpha: 1 },
    ]);
  });

  it("stacks a third view above a fading one", () => {
    const first = run(a0, b0);
    const second = startTransition(
      { transition: first, elapsedMs: 500 },
      c0,
      VIEWPORT,
      { easing: linear },
    );
    const layers = frameAt(second, 500).layers;
    expect(layers.map((l) => l.view)).toEqual([
      viewOf(a0),
      viewOf(b0),
      viewOf(c0),
    ]);
    expect(layers.map((l) => l.alpha)).toEqual([1, 0.5, 0.5]);
  });

  it("allows the same view twice when going back mid-fade", () => {
    const first = run(a0, b0);
    const back = startTransition(
      { transition: first, elapsedMs: 500 },
      a1,
      VIEWPORT,
      { easing: linear },
    );
    const layers = frameAt(back, 500).layers;
    expect(layers.map((l) => l.view)).toEqual([
      viewOf(a0),
      viewOf(b0),
      viewOf(a1),
    ]);
    expect(frameAt(back, 1000).layers).toEqual([
      { view: viewOf(a1), alpha: 1 },
    ]);
  });

  it("drops layers below an opaque one", () => {
    const first = run(a0, b0);
    const second = startTransition(
      { transition: first, elapsedMs: 1000 },
      c0,
      VIEWPORT,
      { easing: linear },
    );
    for (const ms of times) {
      const layers = frameAt(second, ms).layers;
      expect(layers.slice(1).every((l) => l.alpha < 1)).toBe(true);
      expect(layers[0]!.alpha).toBe(1);
      expect(layers.length).toBeLessThanOrEqual(2);
    }
  });
});

describe("layer limit", () => {
  const A = a0.view;
  const B = b0.view;
  const C = c0.view;

  /** A running transition whose frame at 0 shows exactly `layers`. */
  function showing(layers: { view: Step["view"]; alpha: number }[]) {
    const last = layers[layers.length - 1]!.view;
    const target = last === A ? a0 : last === B ? b0 : c0;
    return { ...run(a0, target), fromLayers: layers };
  }

  it("allows four layers including the target", () => {
    expect(MAX_TRANSITION_LAYERS).toBe(4);
  });

  it("never stacks more than the limit across many interruptions", () => {
    const cycle = [b0, c0, a0];
    let t = run(a0, b0);
    for (let i = 0; i < 30; i++) {
      t = startTransition(
        { transition: t, elapsedMs: 100 },
        cycle[i % 3]!,
        VIEWPORT,
        { easing: linear },
      );
      expect(t.fromLayers.length).toBeLessThanOrEqual(4);
      for (const ms of [0, 100, 500, 999]) {
        expect(frameAt(t, ms).layers.length).toBeLessThanOrEqual(4);
      }
    }
  });

  it("leaves a stack within the limit alone", () => {
    const t = showing([
      { view: A, alpha: 1 },
      { view: B, alpha: 0.5 },
      { view: C, alpha: 0.5 },
    ]);
    const next = startTransition({ transition: t, elapsedMs: 0 }, a0, VIEWPORT);
    expect(next.fromLayers.map((l) => l.alpha)).toEqual([1, 0.5, 0.5]);
  });

  it("removes the least visible layer, and makes a new bottom opaque", () => {
    // Visibility, bottom to top: 0.008, 0.072, 0.02, 0.4, 0.5. After the
    // bottom goes (the new bottom becomes opaque): 0.08, 0.02, 0.4, 0.5, so
    // the third layer, now second from the bottom, goes next.
    const t = showing([
      { view: A, alpha: 1 },
      { view: B, alpha: 0.9 },
      { view: C, alpha: 0.2 },
      { view: A, alpha: 0.8 },
      { view: B, alpha: 0.5 },
    ]);
    const next = startTransition({ transition: t, elapsedMs: 0 }, c0, VIEWPORT);
    expect(next.fromLayers).toEqual([
      { view: B, alpha: 1 },
      { view: A, alpha: 0.8 },
      { view: B, alpha: 0.5 },
    ]);
    expect(frameAt(next, 500).layers).toHaveLength(4);
  });

  it("removes a middle layer and keeps the bottom opaque", () => {
    const t = showing([
      { view: A, alpha: 1 },
      { view: B, alpha: 0.01 },
      { view: C, alpha: 0.5 },
      { view: A, alpha: 0.5 },
    ]);
    const next = startTransition({ transition: t, elapsedMs: 0 }, c0, VIEWPORT);
    expect(next.fromLayers).toEqual([
      { view: A, alpha: 1 },
      { view: C, alpha: 0.5 },
      { view: A, alpha: 0.5 },
    ]);
  });

  it("never removes the top layer when the target continues it", () => {
    // The top layer is the least visible, but the target continues it.
    const t = showing([
      { view: A, alpha: 1 },
      { view: B, alpha: 0.3 },
      { view: C, alpha: 0.6 },
      { view: A, alpha: 0.5 },
      { view: B, alpha: 0.001 },
    ]);
    const next = startTransition({ transition: t, elapsedMs: 0 }, b0, VIEWPORT);
    expect(next.fromLayers).toEqual([
      { view: A, alpha: 1 },
      { view: C, alpha: 0.6 },
      { view: A, alpha: 0.5 },
      { view: B, alpha: 0.001 },
    ]);
  });
});

describe("retargeting", () => {
  function expectContinuous(old: Transition, ms: number, next: Step) {
    const onScreen = frameAt(old, ms);
    const t = startTransition(
      { transition: old, elapsedMs: ms },
      next,
      VIEWPORT,
      {
        easing: linear,
      },
    );
    const start = frameAt(t, 0);
    expectFramesMatch(start, onScreen);
    expectSameOutline(start.mask, onScreen.mask);
    return t;
  }

  it("starts exactly at the frame on screen", () => {
    for (const ms of [0, 100, 333, 500, 900]) {
      expectContinuous(run(a0, a1), ms, a2);
    }
  });

  it("holds through repeated retargets", () => {
    const sequence = [a1, a0, a3, a2, a1, a3, a0, a2, a1, a0];
    let current = run(a3, a0);
    let ms = 137;
    for (const next of sequence) {
      current = expectContinuous(current, ms, next);
      ms = (ms * 7 + 91) % 800;
    }
  });

  it("holds when retargeting during a cross-fade to a third view", () => {
    expectContinuous(run(a0, b0), 300, c0);
    const stacked = expectContinuous(run(a0, b0), 300, c0);
    expectContinuous(stacked, 400, a2);
  });

  it("holds when going back to the first view mid-fade", () => {
    const back = expectContinuous(run(a0, b0), 600, a0);
    expect(frameAt(back, 0).layers).toHaveLength(2);
    expect(frameAt(back, 500).layers).toHaveLength(3);
  });

  it("matches a settled step when the old transition has finished", () => {
    const old = run(a0, a1);
    const t = startTransition(
      { transition: old, elapsedMs: 5000 },
      a2,
      VIEWPORT,
    );
    expectSameOutline(frameAt(t, 0).mask, a1.mask);
  });

  it("does not mutate the old transition or the steps", () => {
    const old = run(a0, a1);
    const maskBefore = structuredClone(old.fromMask);
    const stepBefore = structuredClone(a2);
    expectContinuous(old, 400, a2);
    expect(old.fromMask).toEqual(maskBefore);
    expect(a2).toEqual(stepBefore);
  });
});

describe("end of transition", () => {
  it("returns exactly the target's step frame", () => {
    for (const [from, to] of [
      [a0, a2],
      [a2, a3],
      [a0, b0],
    ] as const) {
      const t = run(from, to);
      for (const ms of [1000, 1500, 1e9]) {
        expect(frameAt(t, ms)).toEqual(stepFrame(to, VIEWPORT));
      }
      expect(frameAt(t, 1000).mask).toEqual(to.mask);
    }
  });

  it("shows the origin step at time 0", () => {
    for (const [from, to] of [
      [a0, a2],
      [a2, b0],
    ] as const) {
      const start = frameAt(run(from, to), 0);
      const rest = stepFrame(from, VIEWPORT);
      expectFramesMatch(start, rest);
      expectSameOutline(start.mask, rest.mask);
    }
  });

  it("runs the alignment once per transition", () => {
    const t = run(a0, a2);
    const mask = t.fromMask;
    frameAt(t, 100);
    frameAt(t, 200);
    expect(t.fromMask).toBe(mask);
    expect(resizeTransition(t, { width: 500, height: 500 }).fromMask).toBe(
      mask,
    );
  });
});

describe("resize", () => {
  const small = { width: 400, height: 300 };

  it("keeps duration and progress, and refits at rest", () => {
    const t = run(a0, a2);
    const r = resizeTransition(t, small);
    expect(r.durationMs).toBe(t.durationMs);
    expect(isDone(r, 999)).toBe(false);
    expect(isDone(r, 1000)).toBe(true);
    expect(frameAt(r, 0).camera.zoom).toBeCloseTo(
      stepFrame(a0, small).camera.zoom,
      9,
    );
    expect(frameAt(r, 1000)).toEqual(stepFrame(a2, small));
    // The same progress gives the same relative zoom position.
    expect(frameAt(r, 500).camera.zoom).toBeCloseTo(
      frameAt(t, 500).camera.zoom / 2,
      6,
    );
  });

  it("scales a captured starting camera by the smaller ratio", () => {
    const t = run(a0, a1);
    const mid = frameAt(t, 400);
    const retargeted = startTransition(
      { transition: t, elapsedMs: 400 },
      a2,
      VIEWPORT,
      { easing: linear },
    );
    const r = resizeTransition(retargeted, { width: 400, height: 150 });
    const start = frameAt(r, 0).camera;
    expect(start.center).toEqual(mid.camera.center);
    expect(start.zoom).toBeCloseTo(mid.camera.zoom * 0.25, 9);
    expect(frameAt(r, 1000)).toEqual(
      stepFrame(a2, { width: 400, height: 150 }),
    );
  });

  it("retargets from a resized transition at the new size", () => {
    const r = resizeTransition(run(a0, a1), small);
    const onScreen = frameAt(r, 300);
    const t = startTransition({ transition: r, elapsedMs: 300 }, a2, small, {
      easing: linear,
    });
    expectFramesMatch(frameAt(t, 0), onScreen);
  });

  it("keeps the mask inside the view after a mid-flight resize", () => {
    const t = run(a0, a1);
    const r = resizeTransition(t, { width: 400, height: 300 });
    for (const ms of times) {
      const frame = frameAt(r, ms);
      const v = visible(frame.camera, { width: 400, height: 300 });
      for (const [x, y] of frame.mask) {
        expect(x).toBeGreaterThanOrEqual(v.x0 - 1e-9);
        expect(x).toBeLessThanOrEqual(v.x1 + 1e-9);
        expect(y).toBeGreaterThanOrEqual(v.y0 - 1e-9);
        expect(y).toBeLessThanOrEqual(v.y1 + 1e-9);
      }
    }
  });
});
