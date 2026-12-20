import { beforeAll, describe, expect, it } from "vitest";
import { loadBook, type LoadedBook } from "../src/book/load-book.js";
import { makeZip } from "../src/book/test-cbz.js";
import { buildStrip } from "../src/model/index.js";
import { buildSamples } from "./build-samples.js";

const books = new Map<string, LoadedBook>();

beforeAll(async () => {
  for (const sample of await buildSamples()) {
    books.set(
      sample.fileName,
      await loadBook(makeZip(sample.entries), sample.fileName),
    );
  }
}, 60_000);

const stripOf = (name: string) => {
  const book = books.get(name)!;
  return buildStrip({
    walkthrough: book.walkthrough,
    archiveOrder: book.pages.map((p) => p.path),
    sizes: book.sizes,
  });
};

const label = (items: ReturnType<typeof stripOf>) =>
  items.map((i) =>
    i.kind === "view"
      ? i.pages.map((p) => p.number).join("+")
      : `unused ${i.page.number}`,
  );

describe("strip of the sample comics", () => {
  it("sample-walkthrough.cbz: page 4 is unused, between views 2 and 3", () => {
    expect(label(stripOf("sample-walkthrough.cbz"))).toEqual([
      "1",
      "2+3",
      "unused 4",
      "5+6",
      "7",
      "8",
    ]);
  });

  it("sample-rtl.cbz: spreads show the first-read page on the right", () => {
    expect(label(stripOf("sample-rtl.cbz"))).toEqual([
      "1",
      "3+2",
      "unused 4",
      "6+5",
      "7",
      "8",
    ]);
  });

  it("sample-quirky.cbz: the missing page is flagged, page 4 is addable", () => {
    const items = stripOf("sample-quirky.cbz");
    const missing = items.at(-1)!;
    expect(missing).toMatchObject({
      kind: "view",
      pages: [{ file: "099.png", number: null, exists: false }],
    });
    expect(items.find((i) => i.kind === "unused")).toMatchObject({
      page: { number: 4 },
      size: { width: 800, height: 1200 },
    });
  });

  it("sample-plain.cbz: every page is its own view", () => {
    const items = stripOf("sample-plain.cbz");
    expect(items.every((i) => i.kind === "view")).toBe(true);
    expect(items).toHaveLength(8);
  });
});
