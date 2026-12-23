import { describe, expect, it, vi } from "vitest";

import {
  workerDecode,
  type DecodeReply,
  type DecodeTask,
} from "./decode-in-worker.js";
import type { DecodePage } from "./decode.js";

class FakeWorker {
  onmessage: ((event: { data: DecodeReply }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly tasks: DecodeTask[] = [];
  readonly terminate = vi.fn();

  postMessage(task: DecodeTask): void {
    this.tasks.push(task);
  }

  reply(data: DecodeReply): void {
    this.onmessage?.({ data });
  }
}

const bitmap = (name: string) => ({ name }) as unknown as ImageBitmap;
const blob = new Blob(["x"]);
const req = (file: string) => ({ file, width: 50, height: 100 });

function setup() {
  const worker = new FakeWorker();
  const start = vi.fn(() => worker as unknown as Worker);
  const local = bitmap("local");
  const fallback = vi.fn<DecodePage>(() => Promise.resolve(local));
  return {
    worker,
    start,
    local,
    fallback,
    decode: workerDecode(start, fallback),
  };
}

describe("workerDecode", () => {
  it("starts one worker, on the first decode", () => {
    const h = setup();
    expect(h.start).not.toHaveBeenCalled();
    void h.decode(blob, req("a"));
    void h.decode(blob, req("b"));
    expect(h.start).toHaveBeenCalledTimes(1);
    expect(h.worker.tasks.map((t) => t.request)).toEqual([req("a"), req("b")]);
    expect(h.worker.tasks[0]!.blob).toBe(blob);
  });

  it("matches replies that arrive out of order", async () => {
    const h = setup();
    const a = h.decode(blob, req("a"));
    const b = h.decode(blob, req("b"));
    const [first, second] = h.worker.tasks;
    const [bitmapA, bitmapB] = [bitmap("a"), bitmap("b")];
    h.worker.reply({ id: second!.id, bitmap: bitmapB });
    h.worker.reply({ id: first!.id, bitmap: bitmapA });
    expect(await a).toBe(bitmapA);
    expect(await b).toBe(bitmapB);
    expect(h.fallback).not.toHaveBeenCalled();
  });

  it("tries the fallback for a page the worker cannot decode", async () => {
    const h = setup();
    const a = h.decode(blob, req("a"));
    h.worker.reply({ id: h.worker.tasks[0]!.id, bitmap: null });
    expect(await a).toBe(h.local);
    expect(h.fallback.mock.calls).toEqual([[blob, req("a")]]);

    // Later pages still go to the worker.
    const b = h.decode(blob, req("b"));
    const good = bitmap("b");
    h.worker.reply({ id: h.worker.tasks[1]!.id, bitmap: good });
    expect(await b).toBe(good);
    expect(h.fallback).toHaveBeenCalledTimes(1);
  });

  it("fails a bad image with the fallback's error", async () => {
    const h = setup();
    const cause = new Error("bad image");
    h.fallback.mockRejectedValue(cause);
    const a = h.decode(blob, req("a"));
    h.worker.reply({ id: h.worker.tasks[0]!.id, bitmap: null });
    await expect(a).rejects.toBe(cause);
    expect(h.worker.terminate).not.toHaveBeenCalled();
  });

  it("falls back for good if the worker cannot start", async () => {
    const h = setup();
    h.start.mockImplementation(() => {
      throw new ReferenceError("Worker is not defined");
    });
    expect(await h.decode(blob, req("a"))).toBe(h.local);
    expect(await h.decode(blob, req("b"))).toBe(h.local);
    expect(h.start).toHaveBeenCalledTimes(1);
    expect(h.fallback).toHaveBeenLastCalledWith(blob, req("b"));
  });

  it.each(["onerror", "onmessageerror"] as const)(
    "decodes owed and later pages with the fallback after %s",
    async (event) => {
      const h = setup();
      const a = h.decode(blob, req("a"));
      const b = h.decode(blob, req("b"));
      const done = bitmap("a");
      h.worker.reply({ id: h.worker.tasks[0]!.id, bitmap: done });
      h.worker[event]!();
      expect(await a).toBe(done);
      expect(await b).toBe(h.local);
      expect(h.worker.terminate).toHaveBeenCalledTimes(1);
      expect(await h.decode(blob, req("c"))).toBe(h.local);
      expect(h.fallback.mock.calls.map(([, r]) => r.file)).toEqual(["b", "c"]);
      expect(h.start).toHaveBeenCalledTimes(1);
      expect(h.worker.tasks).toHaveLength(2);
    },
  );

  it("rejects when the fallback fails too", async () => {
    const h = setup();
    const cause = new Error("bad image");
    h.fallback.mockRejectedValue(cause);
    const a = h.decode(blob, req("a"));
    h.worker.onerror!();
    await expect(a).rejects.toBe(cause);
  });
});
