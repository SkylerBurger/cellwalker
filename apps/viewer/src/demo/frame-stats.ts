// Frame timing maths for the player demo. Pure: no DOM, no timers.

/** Refresh rates (Hz) that displays commonly run at. */
const COMMON_RATES = [48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
/** An estimate this close (relative) to a common rate snaps to it. */
const SNAP_TOLERANCE = 0.05;
/** A frame later than this many refresh intervals counts as dropped. */
export const DROP_THRESHOLD = 1.5;

export interface FrameStats {
  /** Number of frame deltas measured. */
  frames: number;
  avgFps: number;
  medianMs: number;
  p95Ms: number;
  worstMs: number;
  /** Refresh rate used for the dropped-frame count, in Hz. */
  refreshHz: number;
  /** Missed refresh intervals: a late frame counts as the intervals it spans, less one. */
  droppedFrames: number;
  /** Missed intervals as a share of all intervals, 0 to 100. */
  droppedPercent: number;
}

/** Nearest-rank percentile of an ascending array; `p` is 0 to 100. */
function percentile(sorted: readonly number[], p: number): number {
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

function ascending(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

/**
 * Estimates the display's refresh rate from frame deltas in ms. Takes a fast
 * frame (the 10th percentile, which ignores a few early ones) and snaps it to
 * a common rate when close. Null without any usable delta.
 */
export function estimateRefreshHz(deltas: readonly number[]): number | null {
  const usable = deltas.filter((d) => Number.isFinite(d) && d > 0);
  if (usable.length === 0) return null;
  const fast = percentile(ascending(usable), 10);
  const hz = 1000 / fast;
  let best = hz;
  let bestError = Infinity;
  for (const rate of COMMON_RATES) {
    const error = Math.abs(hz - rate) / rate;
    if (error < bestError) {
      best = rate;
      bestError = error;
    }
  }
  return bestError <= SNAP_TOLERANCE ? best : Math.round(hz * 10) / 10;
}

/**
 * Summarises frame deltas (ms between animation frame timestamps). Null
 * without any usable delta. `refreshHz` overrides the estimate.
 */
export function computeFrameStats(
  deltas: readonly number[],
  refreshHz?: number,
): FrameStats | null {
  const usable = deltas.filter((d) => Number.isFinite(d) && d > 0);
  const hz = refreshHz ?? estimateRefreshHz(usable);
  if (usable.length === 0 || hz === null || !(hz > 0)) return null;
  const sorted = ascending(usable);
  const total = usable.reduce((sum, d) => sum + d, 0);
  const interval = 1000 / hz;
  let dropped = 0;
  let intervals = 0;
  for (const d of usable) {
    const spanned = Math.max(1, Math.round(d / interval));
    intervals += spanned;
    if (d > DROP_THRESHOLD * interval) dropped += spanned - 1;
  }
  return {
    frames: usable.length,
    avgFps: (usable.length / total) * 1000,
    medianMs: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    worstMs: sorted[sorted.length - 1]!,
    refreshHz: hz,
    droppedFrames: dropped,
    droppedPercent: (dropped / intervals) * 100,
  };
}

/**
 * Collects frame deltas while a transition runs. Timestamps come from
 * `requestAnimationFrame`. The first frame of a run only sets the baseline,
 * so the idle time before it never becomes a delta.
 */
export class FrameRecorder {
  private readonly all: number[] = [];
  private last: number | null = null;
  private runCount = 0;

  get deltas(): readonly number[] {
    return this.all;
  }

  /** Number of runs that produced a frame. */
  get runs(): number {
    return this.runCount;
  }

  /** Records one frame's timestamp, in ms. */
  frame(timestamp: number): void {
    if (this.last === null) {
      this.runCount++;
    } else {
      this.all.push(timestamp - this.last);
    }
    this.last = timestamp;
  }

  /** Ends the current run: the next frame starts a new baseline. */
  endRun(): void {
    this.last = null;
  }

  reset(): void {
    this.all.length = 0;
    this.last = null;
    this.runCount = 0;
  }

  stats(refreshHz?: number): FrameStats | null {
    return computeFrameStats(this.all, refreshHz);
  }
}
