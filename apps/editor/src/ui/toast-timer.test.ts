import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startToastTimer, TOAST_MS } from "./toast-timer.js";

describe("startToastTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("finishes the toast once its time is up", () => {
    const onFinish = vi.fn();
    startToastTimer(onFinish);
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(onFinish).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("finishes a toast that is cut short, and stops its timer", () => {
    const onFinish = vi.fn();
    const end = startToastTimer(onFinish);
    end();
    expect(onFinish).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(TOAST_MS);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});
