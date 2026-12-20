import { beforeAll, describe, expect, it } from "vitest";
import { loadBook, type LoadedBook } from "../src/book/load-book.js";
import { makeZip } from "../src/book/test-cbz.js";
import { createEditorStore } from "../src/state/editor-store.js";
import {
  applyPlan,
  planAutoPair,
  planDirection,
  planSplit,
} from "../src/state/view-actions.js";
import { describeLayout } from "../src/state/view-text.js";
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

const archive = (book: LoadedBook) => book.pages.map((p) => p.path);

describe("view actions on the sample comics", () => {
  it("sample-plain.cbz: one leading single gives 1 · 2+3 · 4+5 · 6 · 7 · 8", () => {
    const book = books.get("sample-plain.cbz")!;
    const r = planAutoPair(book.walkthrough, 0, 1);
    if (!r.ok) throw new Error(r.message);
    expect(r.plan.result.removedCells).toBe(0);
    expect(describeLayout(r.plan.result.walkthrough, archive(book)).text).toBe(
      "1 · 2+3 · 4+5 · 6 · 7 (wide) · 8",
    );
  });

  it("sample-plain.cbz: plain page numbers, as the ticket words them", () => {
    const book = books.get("sample-plain.cbz")!;
    const r = planAutoPair(book.walkthrough, 0, 1);
    if (!r.ok) throw new Error(r.message);
    const text = describeLayout(r.plan.result.walkthrough, archive(book)).text;
    expect(text.replace(" (wide)", "")).toBe("1 · 2+3 · 4+5 · 6 · 7 · 8");
  });

  it("sample-walkthrough.cbz: splitting spread 2+3 removes the gutter cell", () => {
    const book = books.get("sample-walkthrough.cbz")!;
    const plan = planSplit(book.walkthrough, 1);
    expect(plan).not.toBeNull();
    expect(plan!.result.removedCells).toBe(1);
    expect(plan!.select).toBe(1);
  });

  it("sample-walkthrough.cbz: applying a plan through the store", async () => {
    const book = books.get("sample-walkthrough.cbz")!;
    const store = createEditorStore({ loadBook: () => Promise.resolve(book) });
    await store.getState().open({ name: "x" } as File);
    store.getState().selectView(1);
    const plan = planSplit(store.getState().walkthrough!, 1)!;
    expect(applyPlan(store, plan)).toBe("applied");
    expect(store.getState().walkthrough!.views.length).toBe(6);
    expect(store.getState().edited).toBe(true);
  });

  it("sample-rtl.cbz: switching to ltr removes the gutter cells", () => {
    const book = books.get("sample-rtl.cbz")!;
    const plan = planDirection(book.walkthrough, 1, "ltr");
    expect(plan.result.removedCells).toBeGreaterThan(0);
    expect(plan.select).toBe(1);
  });
});
