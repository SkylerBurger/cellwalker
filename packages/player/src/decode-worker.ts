// Runs in a worker, started by decode-in-worker.ts.

import type { DecodeReply, DecodeTask } from "./decode-in-worker.js";
import { decodeWithResize } from "./decode.js";

async function answer({ id, blob, request }: DecodeTask): Promise<void> {
  const bitmap = await decodeWithResize(blob, request).catch(() => null);
  const reply: DecodeReply = { id, bitmap };
  // Transferring hands the pixels over instead of copying them.
  self.postMessage(reply, { transfer: bitmap ? [bitmap] : [] });
}

// The page that started the worker only hears of errors thrown outside a
// promise. Without one, a task that gets no reply would wait forever.
self.onmessage = ({ data }: MessageEvent<DecodeTask>) => {
  answer(data).catch((cause: unknown) => {
    setTimeout(() => {
      throw cause;
    });
  });
};
self.onmessageerror = () => {
  throw new Error("The decode worker could not read a task");
};
