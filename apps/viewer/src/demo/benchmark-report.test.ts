import { describe, expect, it } from "vitest";
import { formatBenchmark, type BenchmarkInfo } from "./benchmark-report.js";

const info: BenchmarkInfo = {
  content: "Sample book",
  stepsPlayed: 24,
  stepCount: 25,
  transitions: 24,
  canvasWidth: 390,
  canvasHeight: 700,
  pixelRatio: 3,
  overrideMs: null,
  durationsMs: [500, 900, 0],
  userAgent: "TestAgent/1.0",
  stats: {
    frames: 600,
    avgFps: 59.84,
    medianMs: 16.7,
    p95Ms: 18.1,
    worstMs: 33.4,
    refreshHz: 60,
    refreshSource: "measured",
    droppedFrames: 3,
    droppedPercent: 0.5,
  },
};

describe("formatBenchmark", () => {
  it("lists every measurement", () => {
    const text = formatBenchmark(info);
    expect(text).toContain("Content: Sample book");
    expect(text).toContain("Steps played: 24 transitions of 25 steps");
    expect(text).toContain("390 x 700 CSS px at 3.00x (1170 x 2100 device px)");
    expect(text).toContain("0 to 900 ms, as authored");
    expect(text).toContain("Average: 59.8 fps");
    expect(text).toContain(
      "median 16.7 ms, 95th percentile 18.1 ms, worst 33.4 ms",
    );
    expect(text).toContain("Display refresh (measured while idle): 60 Hz");
    expect(text).toContain("the average fps is the number to trust");
    expect(text).toContain("Dropped frames: 3 (0.5%)");
    expect(text).toContain("User agent: TestAgent/1.0");
  });

  it("says when the refresh rate was only estimated", () => {
    const text = formatBenchmark({
      ...info,
      stats: { ...info.stats!, refreshSource: "estimated" },
    });
    expect(text).toContain(
      "Display refresh (estimated from the benchmark frames, because the idle measurement failed): 60 Hz",
    );
  });

  it("shows an override", () => {
    expect(formatBenchmark({ ...info, overrideMs: 250 })).toContain(
      "250 ms for every step",
    );
  });

  it("copes with no frames", () => {
    expect(formatBenchmark({ ...info, stats: null })).toContain(
      "Frames: none measured",
    );
  });
});
