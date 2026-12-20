import { describe, expect, it } from "vitest";
import { FrameMonitor, type FrameScheduler } from "./frame-monitor.js";

/** A scheduler that runs frames when the test says so. */
function fakeScheduler() {
  let nextId = 1;
  const queue = new Map<number, (timestamp: number) => void>();
  const scheduler: FrameScheduler = {
    requestAnimationFrame: (callback) => {
      queue.set(nextId, callback);
      return nextId++;
    },
    cancelAnimationFrame: (id) => void queue.delete(id),
    now: () => 0,
  };
  return {
    scheduler,
    get waiting() {
      return queue.size;
    },
    fire(timestamp: number) {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(timestamp);
    },
  };
}

describe("FrameMonitor", () => {
  it("records deltas while the callbacks keep requesting frames", () => {
    const fake = fakeScheduler();
    const monitor = new FrameMonitor(fake.scheduler);
    let left = 3;
    const tick = (): void => {
      if (--left > 0) monitor.clock.requestFrame(tick);
    };
    monitor.clock.requestFrame(tick);
    expect(monitor.running).toBe(true);
    fake.fire(1000);
    fake.fire(1016);
    fake.fire(1033);
    expect(monitor.recorder.deltas).toEqual([16, 17]);
    expect(monitor.running).toBe(false);
  });

  it("calls onIdle once when the last callback asks for nothing", () => {
    const fake = fakeScheduler();
    const monitor = new FrameMonitor(fake.scheduler);
    let idle = 0;
    monitor.onIdle = () => idle++;
    let left = 2;
    const tick = (): void => {
      if (--left > 0) monitor.clock.requestFrame(tick);
    };
    monitor.clock.requestFrame(tick);
    fake.fire(0);
    expect(idle).toBe(0);
    fake.fire(16);
    expect(idle).toBe(1);
  });

  it("leaves the idle time between transitions out of the deltas", () => {
    const fake = fakeScheduler();
    const monitor = new FrameMonitor(fake.scheduler);
    const once = (): void => {};
    monitor.clock.requestFrame(once);
    fake.fire(0);
    monitor.clock.requestFrame(once);
    fake.fire(9000);
    expect(monitor.recorder.deltas).toEqual([]);
    expect(monitor.recorder.runs).toBe(2);
  });

  it("goes idle when the pending frame is cancelled", () => {
    const fake = fakeScheduler();
    const monitor = new FrameMonitor(fake.scheduler);
    let idle = 0;
    monitor.onIdle = () => idle++;
    const id = monitor.clock.requestFrame(() => {});
    expect(monitor.running).toBe(true);
    monitor.clock.cancelFrame(id);
    expect(monitor.running).toBe(false);
    expect(idle).toBe(1);
    expect(fake.waiting).toBe(0);
  });

  it("goes idle even if the callback throws", () => {
    const fake = fakeScheduler();
    const monitor = new FrameMonitor(fake.scheduler);
    let idle = 0;
    monitor.onIdle = () => idle++;
    monitor.clock.requestFrame(() => {
      throw new Error("boom");
    });
    expect(() => fake.fire(0)).toThrow("boom");
    expect(idle).toBe(1);
    expect(monitor.running).toBe(false);
  });
});
