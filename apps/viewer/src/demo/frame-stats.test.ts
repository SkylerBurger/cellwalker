import { describe, expect, it } from "vitest";
import {
  computeFrameStats,
  estimateRefreshHz,
  FrameRecorder,
  measureRefreshHz,
} from "./frame-stats.js";

const repeat = (value: number, count: number): number[] =>
  Array.from({ length: count }, () => value);

describe("estimateRefreshHz", () => {
  it("is null without deltas", () => {
    expect(estimateRefreshHz([])).toBeNull();
    expect(estimateRefreshHz([0, NaN, -3])).toBeNull();
  });

  it("snaps jittery deltas to 60 Hz", () => {
    const deltas = [16.2, 16.9, 16.5, 16.7, 16.8, 33.3, 16.6, 16.7, 17, 16.4];
    expect(estimateRefreshHz(deltas)).toBe(60);
  });

  it("snaps to 120 Hz", () => {
    expect(estimateRefreshHz(repeat(8.33, 50))).toBe(120);
  });

  it("keeps a late frame from lowering the estimate", () => {
    expect(estimateRefreshHz([...repeat(8.33, 40), 50, 60])).toBe(120);
  });

  it("returns an unusual rate unrounded to the tenth", () => {
    expect(estimateRefreshHz(repeat(1000 / 80, 10))).toBe(80);
    expect(estimateRefreshHz(repeat(1000 / 33, 10))).toBe(33);
  });
});

describe("measureRefreshHz", () => {
  /** `count` timestamps `interval` ms apart, from `start`. */
  const ticks = (interval: number, count = 61, start = 1000) =>
    Array.from({ length: count }, (_, i) => start + i * interval);

  it("measures 60 Hz and 120 Hz from idle ticks", () => {
    expect(measureRefreshHz(ticks(1000 / 60))).toBe(60);
    expect(measureRefreshHz(ticks(1000 / 120))).toBe(120);
  });

  it("is not fooled by a few late ticks", () => {
    const timestamps = ticks(1000 / 60);
    for (let i = 5; i < timestamps.length; i += 12) {
      for (let j = i; j < timestamps.length; j++) timestamps[j]! += 50;
    }
    expect(measureRefreshHz(timestamps)).toBe(60);
  });

  it("is null without enough usable intervals", () => {
    expect(measureRefreshHz([])).toBeNull();
    expect(measureRefreshHz(ticks(16.7, 5))).toBeNull();
    expect(measureRefreshHz(ticks(0, 61))).toBeNull();
  });

  it("is null for an implausible rate", () => {
    expect(measureRefreshHz(ticks(200))).toBeNull();
    expect(measureRefreshHz(ticks(0.5))).toBeNull();
  });

  it("makes a steady 30 fps run on a 60 Hz display show its drops", () => {
    const deltas = repeat(33.3, 30);
    const estimated = computeFrameStats(deltas)!;
    expect(estimated.refreshHz).toBe(30);
    expect(estimated.refreshSource).toBe("estimated");
    expect(estimated.droppedFrames).toBe(0);
    const measured = computeFrameStats(
      deltas,
      measureRefreshHz(ticks(1000 / 60))!,
    )!;
    expect(measured.refreshHz).toBe(60);
    expect(measured.refreshSource).toBe("measured");
    expect(measured.droppedFrames).toBe(30);
    expect(measured.droppedPercent).toBeCloseTo(50);
  });
});

describe("computeFrameStats", () => {
  it("is null without deltas", () => {
    expect(computeFrameStats([])).toBeNull();
  });

  it("reports a perfect 60 Hz run", () => {
    const stats = computeFrameStats(repeat(1000 / 60, 60))!;
    expect(stats.frames).toBe(60);
    expect(stats.avgFps).toBeCloseTo(60);
    expect(stats.medianMs).toBeCloseTo(16.667);
    expect(stats.p95Ms).toBeCloseTo(16.667);
    expect(stats.worstMs).toBeCloseTo(16.667);
    expect(stats.refreshHz).toBe(60);
    expect(stats.droppedFrames).toBe(0);
    expect(stats.droppedPercent).toBe(0);
  });

  it("counts a late frame as the intervals it missed", () => {
    // 59 on time plus one frame of 3 intervals: 2 missed of 62 intervals.
    const stats = computeFrameStats([...repeat(1000 / 60, 59), 50])!;
    expect(stats.droppedFrames).toBe(2);
    expect(stats.droppedPercent).toBeCloseTo((2 / 62) * 100);
    expect(stats.worstMs).toBe(50);
  });

  it("does not count a frame under 1.5 intervals", () => {
    const stats = computeFrameStats([...repeat(1000 / 60, 20), 24], 60)!;
    expect(stats.droppedFrames).toBe(0);
  });

  it("counts a frame just over 1.5 intervals as one missed", () => {
    const stats = computeFrameStats([...repeat(1000 / 60, 20), 26], 60)!;
    expect(stats.droppedFrames).toBe(1);
  });

  it("uses 120 Hz intervals on a 120 Hz display", () => {
    // 16.7 ms is fine at 60 Hz but is a missed interval at 120 Hz.
    const stats = computeFrameStats([...repeat(1000 / 120, 100), 16.7])!;
    expect(stats.refreshHz).toBe(120);
    expect(stats.droppedFrames).toBe(1);
    expect(stats.droppedPercent).toBeCloseTo((1 / 102) * 100);
  });

  it("reports a steady 30 fps on a 60 Hz display as half dropped", () => {
    const stats = computeFrameStats(repeat(33.3, 30), 60)!;
    expect(stats.avgFps).toBeCloseTo(30.03, 1);
    expect(stats.droppedFrames).toBe(30);
    expect(stats.droppedPercent).toBeCloseTo(50);
  });

  it("takes percentiles by nearest rank", () => {
    const deltas = Array.from({ length: 100 }, (_, i) => i + 1);
    const stats = computeFrameStats(deltas, 60)!;
    expect(stats.medianMs).toBe(50);
    expect(stats.p95Ms).toBe(95);
    expect(stats.worstMs).toBe(100);
  });

  it("ignores unusable deltas and does not modify the input", () => {
    const deltas = [16, NaN, 0, 17];
    const stats = computeFrameStats(deltas, 60)!;
    expect(stats.frames).toBe(2);
    expect(deltas).toEqual([16, NaN, 0, 17]);
  });
});

describe("FrameRecorder", () => {
  it("records no delta for the first frame of a run", () => {
    const recorder = new FrameRecorder();
    recorder.frame(1000);
    expect(recorder.deltas).toEqual([]);
    recorder.frame(1016);
    recorder.frame(1033);
    expect(recorder.deltas).toEqual([16, 17]);
    expect(recorder.runs).toBe(1);
  });

  it("leaves out idle time between runs", () => {
    const recorder = new FrameRecorder();
    recorder.frame(0);
    recorder.frame(16);
    recorder.endRun();
    recorder.frame(5000);
    recorder.frame(5017);
    expect(recorder.deltas).toEqual([16, 17]);
    expect(recorder.runs).toBe(2);
  });

  it("resets", () => {
    const recorder = new FrameRecorder();
    recorder.frame(0);
    recorder.frame(16);
    recorder.reset();
    expect(recorder.deltas).toEqual([]);
    expect(recorder.runs).toBe(0);
    expect(recorder.stats()).toBeNull();
    recorder.frame(100);
    recorder.frame(116);
    expect(recorder.deltas).toEqual([16]);
  });

  it("summarises its deltas", () => {
    const recorder = new FrameRecorder();
    for (let i = 0; i < 31; i++) recorder.frame(i * (1000 / 120));
    expect(recorder.stats()?.refreshHz).toBe(120);
  });
});
