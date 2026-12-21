import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPositionSaver } from "./position-saver.js";

describe("createPositionSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces to the latest position", () => {
    const write = vi.fn();
    const saver = createPositionSaver(write, 500);
    saver.begin("fp");
    saver.record({ mode: "page", index: 1 });
    vi.advanceTimersByTime(400);
    saver.record({ mode: "page", index: 2 });
    vi.advanceTimersByTime(400);
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(write).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledWith("fp", { mode: "page", index: 2 });
  });

  it("ignores positions before begin and after suspend", () => {
    const write = vi.fn();
    const saver = createPositionSaver(write);
    saver.record({ mode: "page", index: 0 });
    saver.begin("fp");
    saver.suspend();
    saver.record({ mode: "page", index: 1 });
    vi.advanceTimersByTime(5000);
    expect(write).not.toHaveBeenCalled();
  });

  it("flushes now, once", () => {
    const write = vi.fn();
    const saver = createPositionSaver(write);
    saver.begin("fp");
    saver.record({ mode: "guided", index: 7 });
    saver.flush();
    saver.flush();
    vi.advanceTimersByTime(5000);
    expect(write).toHaveBeenCalledOnce();
  });

  it("writes the old book's pending position when switching books", () => {
    const write = vi.fn();
    const saver = createPositionSaver(write);
    saver.begin("a");
    saver.record({ mode: "page", index: 3 });
    saver.suspend();
    saver.begin("b");
    expect(write).toHaveBeenCalledWith("a", { mode: "page", index: 3 });
    expect(write).toHaveBeenCalledOnce();
  });
});
