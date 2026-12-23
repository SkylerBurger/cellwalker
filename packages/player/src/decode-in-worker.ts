import { decodeWithResize, type DecodePage } from "./decode.js";
import type { PageRequest } from "./page-plan.js";

export interface DecodeTask {
  id: number;
  blob: Blob;
  request: PageRequest;
}

export interface DecodeReply {
  id: number;
  /** Null if the worker could not decode the page. */
  bitmap: ImageBitmap | null;
}

interface Waiting extends DecodeTask {
  resolve(bitmap: ImageBitmap | Promise<ImageBitmap>): void;
}

/**
 * A `DecodePage` that sends pages to one worker, started on first use. If the
 * worker cannot start or breaks, the pages it still owes and all later ones go
 * to `fallback`. So does a single page the worker cannot decode: the fallback
 * then decides whether the image is bad, and its error is the one reported.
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
        task.resolve(data.bitmap ?? fallback(task.blob, task.request));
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
    return new Promise((resolve) => {
      const task: DecodeTask = { id: nextId++, blob, request };
      // Throws if the task cannot be cloned, which rejects this promise.
      target.postMessage(task);
      waiting.set(task.id, { ...task, resolve });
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
