import type { Clock } from "@panelwalker/player";
import { FrameRecorder } from "./frame-stats.js";

/** The animation frame functions the monitor wraps; the browser's by default. */
export interface FrameScheduler {
  requestAnimationFrame(callback: (timestamp: number) => void): number;
  cancelAnimationFrame(id: number): void;
  now(): number;
}

const browserScheduler: FrameScheduler = {
  requestAnimationFrame: (callback) => requestAnimationFrame(callback),
  cancelAnimationFrame: (id) => cancelAnimationFrame(id),
  now: () => performance.now(),
};

/**
 * A `Clock` for the player that records frame timing without changing it.
 *
 * The player asks for a frame only while a transition runs, and stops asking
 * when it ends (or is cancelled). So a run is the stretch of frames in which
 * each callback requests the next one. The deltas come from the
 * `requestAnimationFrame` timestamps, not from the player's own clock.
 */
export class FrameMonitor {
  readonly recorder = new FrameRecorder();
  readonly clock: Clock;
  /** Called when a run ends: no frame is waiting any more. */
  onIdle: (() => void) | undefined;

  private readonly scheduler: FrameScheduler;
  private readonly pending = new Set<number>();
  private requests = 0;
  private inCallback = false;

  constructor(scheduler: FrameScheduler = browserScheduler) {
    this.scheduler = scheduler;
    this.clock = {
      now: () => scheduler.now(),
      requestFrame: (callback) => this.request(callback),
      cancelFrame: (id) => this.cancel(id),
    };
  }

  /** Whether a frame is waiting or being drawn. */
  get running(): boolean {
    return this.inCallback || this.pending.size > 0;
  }

  private request(callback: () => void): number {
    this.requests++;
    const id = this.scheduler.requestAnimationFrame((timestamp) => {
      this.pending.delete(id);
      this.recorder.frame(timestamp);
      const before = this.requests;
      this.inCallback = true;
      try {
        callback();
      } finally {
        this.inCallback = false;
        if (this.requests === before) this.settle();
      }
    });
    this.pending.add(id);
    return id;
  }

  private cancel(id: number): void {
    this.scheduler.cancelAnimationFrame(id);
    if (this.pending.delete(id)) this.settle();
  }

  private settle(): void {
    if (this.pending.size > 0) return;
    this.recorder.endRun();
    this.onIdle?.();
  }
}
