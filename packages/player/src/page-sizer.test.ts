import { describe, expect, it } from "vitest";
import { measureRank, PageSizer, type PixelSize } from "./page-sizer.js";

/** Let promise callbacks run. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

interface Pending<T> {
  index: number;
  resolve(value: T): void;
  reject(cause: unknown): void;
}

function harness(count: number) {
  const reads: Pending<PixelSize | undefined>[] = [];
  const decodes: Pending<PixelSize>[] = [];
  const settled: number[] = [];
  const track =
    <T>(list: Pending<T>[]) =>
    (file: string) =>
      new Promise<T>((resolve, reject) => {
        list.push({ index: Number(file), resolve, reject });
      });
  const sizer = new PageSizer({
    files: Array.from({ length: count }, (_, i) => String(i)),
    readSize: track(reads),
    decodeSize: track(decodes),
    onSettled: (index) => settled.push(index),
  });
  return {
    sizer,
    reads,
    decodes,
    settled,
    started: () => reads.map((r) => r.index),
  };
}

const size = { width: 100, height: 150 };

describe("measureRank", () => {
  it("goes outward, two pages ahead for every one behind", () => {
    const order = Array.from({ length: 10 }, (_, i) => i).sort(
      (a, b) => measureRank(a, 3) - measureRank(b, 3),
    );
    expect(order).toEqual([3, 4, 5, 2, 6, 7, 1, 8, 9, 0]);
  });
});

describe("PageSizer", () => {
  it("does nothing until aimed, then reads six at a time", async () => {
    const h = harness(20);
    await flush();
    expect(h.started()).toEqual([]);
    h.sizer.aim(10);
    expect(h.started()).toEqual([10, 11, 12, 9, 13, 14]);
    h.reads[0]!.resolve(size);
    await flush();
    expect(h.started().slice(6)).toEqual([8]);
    expect(h.settled).toEqual([10]);
    expect(h.sizer.state(10)).toEqual({ status: "known", size });
    expect(h.sizer.state(11)).toEqual({ status: "unknown" });
  });

  it("moves to the new place when aimed elsewhere", async () => {
    const h = harness(100);
    h.sizer.aim(0);
    h.sizer.aim(50);
    expect(h.started()).toHaveLength(6);
    h.reads[0]!.resolve(size);
    h.reads[1]!.resolve(size);
    await flush();
    expect(h.started().slice(6)).toEqual([50, 51]);
  });

  it("measures every page exactly once", async () => {
    const h = harness(15);
    h.sizer.aim(7);
    for (let i = 0; i < h.reads.length; i++) {
      h.reads[i]!.resolve(size);
      if (i === 4) h.sizer.aim(0);
      await flush();
    }
    const inOrder = (list: number[]) => [...list].sort((a, b) => a - b);
    const all = Array.from({ length: 15 }, (_, i) => i);
    expect(inOrder(h.started())).toEqual(all);
    expect(inOrder(h.settled)).toEqual(all);
  });

  it("records a failed read and carries on", async () => {
    const h = harness(8);
    const cause = new Error("damaged");
    h.sizer.aim(0);
    h.reads[0]!.reject(cause);
    await flush();
    expect(h.sizer.state(0)).toEqual({ status: "failed", cause });
    expect(h.settled).toEqual([0]);
    expect(h.started()).toHaveLength(7);
  });

  it("decodes pages without a header size, nearest first, two at a time", async () => {
    const h = harness(6);
    h.sizer.aim(0);
    for (const i of [5, 4, 3, 2, 1]) h.reads[i]!.resolve(undefined);
    await flush();
    expect(h.settled).toEqual([]);
    expect(h.decodes).toHaveLength(2);
    h.decodes[0]!.resolve(size);
    await flush();
    expect(h.decodes[2]!.index).toBe(1);
    h.decodes[2]!.resolve({ width: 0, height: 10 });
    await flush();
    expect(h.sizer.state(1)).toEqual({ status: "failed", cause: undefined });
  });

  it("starts and reports nothing after stop", async () => {
    const h = harness(20);
    h.sizer.aim(0);
    h.sizer.stop();
    h.reads[0]!.resolve(size);
    h.reads[1]!.resolve(undefined);
    await flush();
    expect(h.started()).toHaveLength(6);
    expect(h.decodes).toHaveLength(0);
    expect(h.settled).toEqual([]);
  });
});
