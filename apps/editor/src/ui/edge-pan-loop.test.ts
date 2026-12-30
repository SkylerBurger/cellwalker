import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Point } from "@panelwalker/geometry";
import {
  EDGE_PAN_HELD_MS,
  EDGE_PAN_HELD_SPEED,
  EDGE_PAN_MIN_SPEED,
} from "../canvas/edge-pan.js";
import { createEdgePanLoop, MAX_FRAME_MS } from "./edge-pan-loop.js";

const INSIDE: Point = [400, 300];
const LEFT_EDGE: Point = [0, 300];

/** How far a pointer touching the edge pans in its first `ms`. */
const distance = (ms: number) => {
  const gain = (EDGE_PAN_HELD_SPEED - EDGE_PAN_MIN_SPEED) / EDGE_PAN_HELD_MS;
  return (EDGE_PAN_MIN_SPEED * ms + (gain * ms * ms) / 2) / 1000;
};

let queued: Map<number, FrameRequestCallback>;
let nextId: number;

/** Runs the frame that is waiting, if any, at time `now`. */
function frame(now: number) {
  const callbacks = [...queued.values()];
  queued.clear();
  for (const callback of callbacks) callback(now);
}

beforeEach(() => {
  queued = new Map();
  nextId = 1;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    queued.set(nextId, callback);
    return nextId++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => queued.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

function setup({ delay = 0 } = {}) {
  const state = { pointer: LEFT_EDGE as Point | null, atLimit: false };
  const pans: Point[] = [];
  const loop = createEdgePanLoop({
    pointer: () => state.pointer,
    viewport: () => ({ width: 800, height: 600 }),
    panBy: (dx, dy) => {
      pans.push([dx, dy]);
      return !state.atLimit;
    },
    delay: () => delay,
  });
  const total = () => pans.reduce((sum, [dx]) => sum + dx, 0);
  return { state, pans, loop, total };
}

describe("createEdgePanLoop", () => {
  it("keeps panning while the pointer is still", () => {
    const { loop, pans } = setup();
    loop.update();
    for (const now of [1000, 1010, 1020, 1030]) frame(now);
    expect(pans).toHaveLength(3);
    expect(queued.size).toBe(1);
  });

  it("covers the same distance at any frame rate", () => {
    const slow = setup();
    slow.loop.update();
    for (let now = 0; now <= 400; now += 40) frame(now);
    slow.loop.stop();
    const fast = setup();
    fast.loop.update();
    for (let now = 0; now <= 400; now += 5) frame(now);
    expect(slow.total()).toBeCloseTo(distance(400));
    expect(fast.total()).toBeCloseTo(slow.total());
  });

  it("does not jump after a long frame", () => {
    const { loop, total } = setup();
    loop.update();
    frame(0);
    frame(5000);
    expect(total()).toBeCloseTo(distance(MAX_FRAME_MS));
  });

  it("starts slowly again on an axis that joins in, or after a break", () => {
    const { loop, state, pans } = setup();
    loop.update();
    for (let now = 0; now <= 1000; now += 10) frame(now);
    state.pointer = [0, 0]; // From the left edge into the corner.
    frame(1010);
    const [dx, dy] = pans.at(-1)!;
    expect(dx).toBeCloseTo(EDGE_PAN_HELD_SPEED / 100);
    expect(dy).toBeCloseTo(distance(10));
    state.pointer = INSIDE;
    frame(1020);
    state.pointer = LEFT_EDGE;
    loop.update();
    frame(1030);
    frame(1040);
    expect(pans.at(-1)![0]).toBeCloseTo(distance(10));
  });

  it("does not start with the pointer inside, or with no drag", () => {
    const { loop, state } = setup();
    state.pointer = INSIDE;
    loop.update();
    state.pointer = null;
    loop.update();
    expect(queued.size).toBe(0);
  });

  it.each([
    ["the pointer comes back in", INSIDE],
    ["the drag ends", null],
  ])("stops when %s", (_, pointer) => {
    const { loop, state, pans } = setup();
    loop.update();
    frame(0);
    state.pointer = pointer;
    frame(10);
    expect(pans).toEqual([]);
    expect(queued.size).toBe(0);
  });

  it("stops at the pan limit, and can start again", () => {
    const { loop, state } = setup();
    state.atLimit = true;
    loop.update();
    frame(0);
    frame(10);
    expect(queued.size).toBe(0);
    loop.update();
    expect(queued.size).toBe(1);
  });

  it("waits for the delay, again each time the pointer returns", () => {
    const { loop, state, pans } = setup({ delay: 150 });
    loop.update();
    frame(0);
    frame(100);
    state.pointer = INSIDE;
    frame(140);
    state.pointer = LEFT_EDGE;
    loop.update();
    frame(160);
    frame(300);
    expect(pans).toEqual([]);
    frame(310);
    expect(pans).toHaveLength(1);
  });

  it("runs one loop however often it is updated, until stopped", () => {
    const { loop } = setup();
    loop.update();
    loop.update();
    expect(queued.size).toBe(1);
    loop.stop();
    expect(queued.size).toBe(0);
  });
});
