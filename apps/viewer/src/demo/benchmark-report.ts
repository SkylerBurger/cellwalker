import type { FrameStats } from "./frame-stats.js";

export interface BenchmarkInfo {
  content: string;
  stepsPlayed: number;
  stepCount: number;
  transitions: number;
  /** CSS pixels. */
  canvasWidth: number;
  canvasHeight: number;
  pixelRatio: number;
  /** The override in ms, or null when the walkthrough's own durations play. */
  overrideMs: number | null;
  /** Durations of the transitions played, in ms. */
  durationsMs: readonly number[];
  userAgent: string;
  stats: FrameStats | null;
}

const fixed = (value: number, digits = 1): string => value.toFixed(digits);

function durationText(info: BenchmarkInfo): string {
  if (info.overrideMs !== null) return `${info.overrideMs} ms for every step`;
  if (info.durationsMs.length === 0) return "as authored";
  const min = Math.min(...info.durationsMs);
  const max = Math.max(...info.durationsMs);
  return min === max
    ? `${min} ms, as authored`
    : `${min} to ${max} ms, as authored`;
}

function refreshLabel(stats: FrameStats): string {
  return stats.refreshSource === "measured"
    ? "measured while idle"
    : "estimated from the benchmark frames, because the idle measurement failed";
}

/** The benchmark result as plain text, ready to paste somewhere. */
export function formatBenchmark(info: BenchmarkInfo): string {
  const device = (n: number) => Math.round(n * info.pixelRatio);
  const lines = [
    "panelwalker player benchmark",
    `Content: ${info.content}`,
    `Steps played: ${info.stepsPlayed} transitions of ${info.stepCount} steps`,
    `Canvas: ${fixed(info.canvasWidth, 0)} x ${fixed(info.canvasHeight, 0)} CSS px at ${fixed(info.pixelRatio, 2)}x (${device(info.canvasWidth)} x ${device(info.canvasHeight)} device px)`,
    `Transition duration: ${durationText(info)}`,
  ];
  const { stats } = info;
  if (!stats) {
    lines.push("Frames: none measured");
  } else {
    lines.push(
      `Frames measured: ${stats.frames} in ${info.transitions} transitions`,
      `Average: ${fixed(stats.avgFps)} fps`,
      `Frame time: median ${fixed(stats.medianMs)} ms, 95th percentile ${fixed(stats.p95Ms)} ms, worst ${fixed(stats.worstMs)} ms`,
      `Display refresh (${refreshLabel(stats)}): ${fixed(stats.refreshHz, Number.isInteger(stats.refreshHz) ? 0 : 1)} Hz`,
      `Dropped frames: ${stats.droppedFrames} (${fixed(stats.droppedPercent)}%), counting the intervals missed by frames later than 1.5 refresh intervals`,
      "Note: a display may switch to a different rate while animating, so the average fps is the number to trust.",
    );
  }
  lines.push(`User agent: ${info.userAgent}`);
  return lines.join("\n");
}
