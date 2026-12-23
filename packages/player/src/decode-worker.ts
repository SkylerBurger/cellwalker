// Runs in a worker, started by decode-in-worker.ts.

import type { DecodeReply, DecodeTask } from "./decode-in-worker.js";
import { decodeWithResize } from "./decode.js";

self.onmessage = async ({ data }: MessageEvent<DecodeTask>) => {
  const { id, blob, request } = data;
  let reply: DecodeReply;
  const transfer: Transferable[] = [];
  try {
    const bitmap = await decodeWithResize(blob, request);
    reply = { id, bitmap };
    transfer.push(bitmap);
  } catch (cause) {
    reply = { id, error: cause instanceof Error ? cause.message : `${cause}` };
  }
  // Transferring hands the pixels over instead of copying them.
  self.postMessage(reply, { transfer });
};
