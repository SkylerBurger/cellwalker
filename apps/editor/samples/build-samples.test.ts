import {
  FORMAT_ID,
  FORMAT_VERSION,
  WritableWalkthroughSchema,
} from "@cellwalker/format";
import { beforeAll, describe, expect, it } from "vitest";
import { loadBook, type LoadedBook } from "../src/book/load-book.js";
import { makeZip } from "../src/book/test-cbz.js";
import {
  PANELS,
  SAMPLE_FORMAT_ID,
  SAMPLE_FORMAT_VERSION,
  buildSamples,
  type Sample,
} from "./build-samples.js";

let samples: Sample[];
const books = new Map<string, LoadedBook>();

const walkthroughOf = (sample: Sample) => {
  const entry = sample.entries.find((e) => e.path === "walkthrough.json");
  return entry ? JSON.parse(entry.data as string) : undefined;
};

beforeAll(async () => {
  samples = await buildSamples();
  for (const sample of samples) {
    books.set(
      sample.fileName,
      await loadBook(makeZip(sample.entries), sample.fileName),
    );
  }
}, 60_000);

const book = (name: string) => books.get(name)!;
const sample = (name: string) => samples.find((s) => s.fileName === name)!;

describe("sample comics", () => {
  it("uses the real format constants", () => {
    expect(SAMPLE_FORMAT_ID).toBe(FORMAT_ID);
    expect(SAMPLE_FORMAT_VERSION).toBe(FORMAT_VERSION);
  });

  it("is deterministic", async () => {
    const again = await buildSamples();
    expect(again.map((s) => s.fileName)).toEqual(
      samples.map((s) => s.fileName),
    );
    expect(again[0]!.entries).toEqual(samples[0]!.entries);
  });

  it.each(["sample-walkthrough.cbz", "sample-rtl.cbz"])(
    "%s loads cleanly with five views",
    (name) => {
      const loaded = book(name);
      expect(loaded.pages).toHaveLength(8);
      expect(loaded.walkthroughSource).toBe("archive");
      expect(loaded.walkthrough.views).toHaveLength(5);
      expect(loaded.walkthrough.pages).toHaveLength(7);
      expect(loaded.notices).toEqual([]);
      expect(loaded.sizes.get("007.png")).toEqual({
        width: 1600,
        height: 1200,
      });
      expect(
        WritableWalkthroughSchema.safeParse(walkthroughOf(sample(name)))
          .success,
      ).toBe(true);
    },
  );

  it("sample-quirky.cbz gives exactly the four notices", () => {
    const loaded = book("sample-quirky.cbz");
    expect(loaded.pages).toHaveLength(8);
    expect(loaded.walkthroughSource).toBe("archive");
    expect(loaded.walkthrough.views).toHaveLength(6);
    expect(loaded.notices).toEqual([
      "1 part of the walkthrough in this file could not be used and was ignored. Saving will drop it.",
      "The walkthrough in this file repeats 1 id or page, which may stop it from being saved.",
      "1 page listed in the walkthrough is missing from this file. Views that use it cannot be shown correctly.",
      "1 page has a different size from the walkthrough, so cells may be misaligned.",
    ]);
  });

  it("sample-plain.cbz has no walkthrough", () => {
    const loaded = book("sample-plain.cbz");
    expect(walkthroughOf(sample("sample-plain.cbz"))).toBeUndefined();
    expect(loaded.pages).toHaveLength(8);
    expect(loaded.walkthroughSource).toBe("new");
    expect(loaded.walkthrough.views).toHaveLength(8);
    expect(loaded.notices).toEqual([]);
  });

  it("puts spread cells on the intended side, in reading order", () => {
    const view = (name: string, id: string) =>
      book(name).walkthrough.views.find((v) => v.id === id)!;
    const xs = (name: string, prefix: string) =>
      view(name, "v2")
        .cells.filter((c) => c.id?.startsWith(prefix))
        .map((c) => (c.shape as { x: number }).x);
    const pageW = 800 / 1200;
    const panelXs = PANELS.map((p) => p[0]);

    // ltr: 002 on the left, panels run left to right.
    expect(view("sample-walkthrough.cbz", "v2").pages).toEqual([
      "002.png",
      "003.png",
    ]);
    expect(xs("sample-walkthrough.cbz", "p2")).toEqual(
      [0, 1, 2, 3].map((i) => panelXs[i]!),
    );
    expect(xs("sample-walkthrough.cbz", "p3")[0]).toBeCloseTo(pageW + 0.03, 4);

    // rtl: 002 is read first but sits on the right, panels run right to left.
    expect(view("sample-rtl.cbz", "v2").pages).toEqual(["002.png", "003.png"]);
    const first = xs("sample-rtl.cbz", "p2");
    expect(first.every((x) => x >= pageW)).toBe(true);
    expect(first[0]).toBeCloseTo(pageW + 0.35, 4);
    expect(first[1]).toBeCloseTo(pageW + 0.03, 4);
    expect(first[2]).toBeCloseTo(pageW + 0.35, 4);
    const second = xs("sample-rtl.cbz", "p3");
    expect(second.every((x) => x + 0.29 <= pageW)).toBe(true);
    expect(second[0]).toBeCloseTo(0.35, 4);
    expect(second[1]).toBeCloseTo(0.03, 4);

    // The crossing cell straddles the gutter in both.
    for (const name of ["sample-walkthrough.cbz", "sample-rtl.cbz"]) {
      const cross = view(name, "v2").cells.find((c) => c.id === "cross")!
        .shape as { x: number; w: number };
      expect(cross.x).toBeLessThan(pageW);
      expect(cross.x + cross.w).toBeGreaterThan(pageW);
    }
  });
});
