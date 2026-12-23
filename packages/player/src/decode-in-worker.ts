import { decodeWithResize, type DecodePage } from "./decode.js";
import type { PageRequest } from "./page-plan.js";

export interface DecodeTask {
  id: number;
  blob: Blob;
  request: PageRequest;
}

export type DecodeReply =
  { id: number; bitmap: ImageBitmap } | { id: number; error: string };

interface Waiting extends DecodeTask {
  resolve(bitmap: ImageBitmap | Promise<ImageBitmap>): void;
  reject(cause: unknown): void;
}

/**
 * A `DecodePage` that sends pages to one worker, started on first use. If the
 * worker cannot start or breaks, the pages it still owes and all later ones go
 * to `fallback`. An image the worker cannot decode only fails that page.
 */
export function workerDecode(
  startWorker: () => Worker,
  fallback: DecodePage,
): DecodePage {
  /** Undefined until first used; null once given up on. */
  let worker: Worker | null | undefined;
  let nextId = 0;
  const waiting = new Map<number, Waiting>();

  const giveUp = (): void => {
    worker?.terminate();
    worker = null;
    const owed = [...waiting.values()];
    waiting.clear();
    for (const { blob, request, resolve } of owed) {
      resolve(fallback(blob, request));
    }
  };

  const start = (): Worker | null => {
    try {
      const started = startWorker();
      started.onmessage = ({ data }: MessageEvent<DecodeReply>) => {
        const task = waiting.get(data.id);
        if (!task) return;
        waiting.delete(data.id);
        if ("bitmap" in data) task.resolve(data.bitmap);
        else task.reject(new Error(data.error));
      };
      started.onerror = giveUp;
      started.onmessageerror = giveUp;
      return started;
    } catch {
      return null;
    }
  };

  return (blob, request) => {
    if (worker === undefined) worker = start();
    const target = worker;
    if (!target) return fallback(blob, request);
    return new Promise((resolve, reject) => {
      const task: DecodeTask = { id: nextId++, blob, request };
      // Throws if the task cannot be cloned, which rejects this promise.
      target.postMessage(task);
      waiting.set(task.id, { ...task, resolve, reject });
    });
  };
}

/**
 * Decodes like `decodeWithResize`, but in a worker that all players share:
 * resizing on the main thread blocks it long enough to drop frames. Falls back
 * to the main thread where workers are missing or fail.
 */
export const decodeInWorker: DecodePage = workerDecode(
  // Bundlers find the worker's file by this exact form; keep it in one piece.
  () =>
    new Worker(new URL("./decode-worker.js", import.meta.url), {
      type: "module",
    }),
  decodeWithResize,
);
