import type { WritableCbz } from "@panelwalker/cbz";
import type { Walkthrough } from "@panelwalker/format";
import { describe, expect, it, vi } from "vitest";
import type { LoadedBook } from "../book/load-book.js";
import {
  makeDoc,
  narrow,
  rect,
  square,
  view,
  wide,
} from "../model/test-helpers.js";
import { createEditorStore } from "./editor-store.js";
import {
  PAIR_REASONS,
  applyPlan,
  firstSlotOfView,
  pageSlotCount,
  pairAvailability,
  parseLeadingSingles,
  planAutoPair,
  planDirection,
  planPair,
  planSplit,
  primaryAction,
  rememberLeadingSingles,
  rememberedLeadingSingles,
  stepCount,
  viewOfSlot,
} from "./view-actions.js";

function bookOf(walkthrough: Walkthrough, paths: string[]): LoadedBook {
  return {
    cbz: { close: vi.fn(() => Promise.resolve()) } as unknown as WritableCbz,
    fileName: "b.cbz",
    file: new Blob(),
    pages: paths.map((path, index) => ({
      path,
      index,
      mimeType: "image/png",
      uncompressedSize: 1,
    })),
    sizes: new Map(),
    walkthrough,
    walkthroughSource: "archive",
    notices: [],
  };
}

async function opened(doc: Walkthrough, selected = 0) {
  const store = createEditorStore({
    // A new walkthrough object per open, as a real book has.
    loadBook: () =>
      Promise.resolve(
        bookOf(
          { ...doc },
          doc.pages.map((p) => p.file),
        ),
      ),
  });
  await store.getState().open({ name: "b.cbz" } as File);
  store.getState().selectView(selected);
  return store;
}

const files = (doc: Walkthrough) => doc.views.map((v) => v.pages.join("+"));
const four = () =>
  makeDoc(
    ["a", "b", "c", "d", "e", "f"].map(narrow),
    [["a"], ["b"], ["c"], ["d"], ["e"], ["f"]].map((p) => view(p)),
  );

describe("slots", () => {
  it("counts flat positions across views", () => {
    const doc = makeDoc(["a", "b", "c"].map(narrow), [
      view(["a"]),
      view(["b", "c"]),
    ]);
    expect(firstSlotOfView(doc, 0)).toBe(0);
    expect(firstSlotOfView(doc, 1)).toBe(1);
    expect(firstSlotOfView(doc, 2)).toBe(3);
    expect([0, 1, 2, 3, 9].map((s) => viewOfSlot(doc, s))).toEqual([
      0, 1, 1, 1, 1,
    ]);
    expect(pageSlotCount(doc)).toBe(3);
  });
});

describe("selection follows the artwork", () => {
  it("pairing selects the pair that now holds the selected page", async () => {
    const store = await opened(four(), 1);
    const plan = planPair(store.getState().walkthrough!, 1)!;
    expect(files(plan.result.walkthrough)).toEqual(["a", "b+c", "d", "e", "f"]);
    expect(applyPlan(store, plan)).toBe("applied");
    expect(store.getState().selectedView).toBe(1);
  });

  it("splitting: selection goes to the first page's view", () => {
    const doc = makeDoc(["a", "b", "c", "d"].map(narrow), [
      view(["a"]),
      view(["b", "c"]),
      view(["d"]),
    ]);
    const plan = planSplit(doc, 1)!;
    expect(files(plan.result.walkthrough)).toEqual(["a", "b", "c", "d"]);
    expect(plan.select).toBe(1);
  });

  it("auto-pair: selected before, inside and after the changed region", () => {
    const doc = four(); // a b c d e f, all single
    const after = (selected: number) => {
      const r = planAutoPair(doc, selected, 1);
      if (!r.ok) throw new Error("plan");
      return r.plan;
    };
    // leading 1: a | b+c | d+e | f
    expect(files(after(0).result.walkthrough)).toEqual([
      "a",
      "b+c",
      "d+e",
      "f",
    ]);
    expect(after(0).select).toBe(0); // a
    expect(after(1).select).toBe(1); // b -> b+c
    expect(after(2).select).toBe(1); // c -> b+c
    expect(after(3).select).toBe(2); // d -> d+e
    expect(after(4).select).toBe(2); // e -> d+e
    expect(after(5).select).toBe(3); // f
  });

  it("auto-pair selects by slot when views before the selection merge", () => {
    const doc = four();
    const r = planAutoPair(doc, 5, 0);
    expect(r.ok && r.plan.select).toBe(2); // a+b | c+d | e+f
  });

  it("auto-pair on spreads re-pairs and follows the first slot", () => {
    const doc = makeDoc(["a", "b", "c", "d"].map(narrow), [
      view(["a", "b"]),
      view(["c", "d"]),
    ]);
    const r = planAutoPair(doc, 1, 1);
    expect(r.ok && files(r.plan.result.walkthrough)).toEqual(["a", "b+c", "d"]);
    expect(r.ok && r.plan.select).toBe(1); // c is in b+c
  });

  it("repeated pages are followed by slot, not by name", () => {
    const doc = makeDoc(["a", "b"].map(narrow), [
      view(["a"]),
      view(["b"]),
      view(["a"]),
      view(["b"]),
    ]);
    const r = planAutoPair(doc, 2, 0); // a+b | a+b
    expect(r.ok && files(r.plan.result.walkthrough)).toEqual(["a+b", "a+b"]);
    expect(r.ok && r.plan.select).toBe(1);
    const p = planPair(doc, 2)!; // view 2 (a) with view 3 (b)
    expect(p.select).toBe(2);
  });

  it("unused pages do not matter: only views' slots count", () => {
    const doc = makeDoc(["a", "b", "c", "unused"].map(narrow), [
      view(["a"]),
      view(["b"]),
      view(["c"]),
    ]);
    const r = planAutoPair(doc, 2, 1); // a | b+c
    expect(r.ok && r.plan.select).toBe(1);
  });

  it("direction changes keep the index", () => {
    const doc = makeDoc(["a", "b", "c"].map(narrow), [
      view(["a"]),
      view(["b", "c"]),
    ]);
    const plan = planDirection(doc, 1, "rtl");
    expect(plan.select).toBe(1);
    expect(plan.result.walkthrough.readingDirection).toBe("rtl");
  });
});

describe("planning", () => {
  it("returns null when pairing or splitting is not possible", () => {
    const doc = makeDoc(["a", "b", "c"].map(narrow), [
      view(["a"]),
      view(["b", "c"]),
    ]);
    expect(planPair(doc, 1)).toBeNull();
    expect(planPair(doc, 0)).toBeNull(); // next is a spread
    expect(planSplit(doc, 0)).toBeNull();
    expect(planSplit(doc, 7)).toBeNull();
    expect(planPair(doc, -1)).toBeNull();
  });

  it("reports removed cells from the model", () => {
    const doc = makeDoc(["a", "b"].map(narrow), [
      view(["a", "b"], [rect(0.25, 0, 0.5, 1)]),
    ]);
    const plan = planSplit(doc, 0)!;
    expect(plan.result.removedCells).toBe(1);
  });

  it("auto-pair reports a broken walkthrough instead of throwing", () => {
    const doc = makeDoc([narrow("a")], [view(["a"]), view(["zz"])]);
    const r = planAutoPair(doc, 0, 1);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/can't be re-paired/);
  });

  it("auto-pair of an invalid count is reported, not thrown", () => {
    const r = planAutoPair(four(), 0, -1);
    expect(r.ok).toBe(false);
  });

  it("an auto-pair that changes nothing is the same walkthrough", () => {
    const doc = makeDoc(["a", "b"].map(narrow), [view(["a"]), view(["b"])]);
    const r = planAutoPair(doc, 0, 5);
    expect(r.ok && r.plan.result.walkthrough).toBe(doc);
  });

  it("wide pages stay single", () => {
    const doc = makeDoc(
      [narrow("a"), wide("w"), square("c")],
      [view(["a"]), view(["w"]), view(["c"])],
    );
    const r = planAutoPair(doc, 0, 0);
    expect(r.ok && files(r.plan.result.walkthrough)).toEqual(["a", "w", "c"]);
  });
});

describe("applyPlan", () => {
  it("applies and marks the book edited", async () => {
    const store = await opened(four(), 3);
    const r = planAutoPair(store.getState().walkthrough!, 3, 1);
    if (!r.ok) throw new Error("plan");
    expect(applyPlan(store, r.plan)).toBe("applied");
    const s = store.getState();
    expect(s.edited).toBe(true);
    expect(files(s.walkthrough!)).toEqual(["a", "b+c", "d+e", "f"]);
    expect(s.selectedView).toBe(2);
  });

  it("a no-op does not mark the book edited or move the selection", async () => {
    const store = await opened(four(), 2);
    const doc = store.getState().walkthrough!;
    const r = planAutoPair(doc, 2, 100);
    if (!r.ok) throw new Error("plan");
    expect(applyPlan(store, r.plan)).toBe("unchanged");
    expect(store.getState().edited).toBe(false);
    expect(store.getState().walkthrough).toBe(doc);
    const same = planDirection(doc, 2, "ltr");
    expect(applyPlan(store, same)).toBe("unchanged");
    expect(store.getState().edited).toBe(false);
  });

  it("refuses a plan after the walkthrough changed", async () => {
    const store = await opened(four(), 0);
    const doc = store.getState().walkthrough!;
    const stale = planPair(doc, 0)!;
    expect(applyPlan(store, planDirection(doc, 0, "rtl"))).toBe("applied");
    const after = store.getState().walkthrough;
    expect(applyPlan(store, stale)).toBe("stale");
    expect(store.getState().walkthrough).toBe(after);
  });

  it("refuses a plan after the selection moved", async () => {
    const store = await opened(four(), 0);
    const plan = planPair(store.getState().walkthrough!, 0)!;
    store.getState().selectView(3);
    expect(applyPlan(store, plan)).toBe("stale");
    expect(store.getState().edited).toBe(false);
  });

  it("refuses a plan after another book was opened", async () => {
    const store = await opened(four(), 0);
    const plan = planPair(store.getState().walkthrough!, 0)!;
    await store.getState().open({ name: "other.cbz" } as File);
    expect(applyPlan(store, plan)).toBe("stale");
    expect(store.getState().edited).toBe(false);
  });

  it("refuses when no book is open", () => {
    const store = createEditorStore({ loadBook: () => Promise.reject() });
    expect(applyPlan(store, planDirection(four(), 0, "rtl"))).toBe("stale");
  });
});

describe("cell ids after edits", () => {
  const allIds = (store: Awaited<ReturnType<typeof opened>>) =>
    store
      .getState()
      .walkthrough!.views.flatMap((v) => v.cells)
      .map((c) => c.id);
  const expectUniqueIds = (ids: (string | undefined)[]) => {
    expect(ids.every((id) => typeof id === "string" && id !== "")).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  };

  it("pairing a view with cells and one without leaves every cell an id", async () => {
    const doc = makeDoc(["a", "b", "c"].map(narrow), [
      view(["a"], [rect(0, 0, 0.5, 0.5, { id: "x" })]),
      view(["b"]),
      view(["c"]),
    ]);
    const store = await opened(doc, 0);
    const plan = planPair(store.getState().walkthrough!, 0)!;
    expect(applyPlan(store, plan)).toBe("applied");
    expect(
      store.getState().walkthrough!.views[0]!.cells.length,
    ).toBeGreaterThan(1);
    expectUniqueIds(allIds(store));
  });

  it("splitting a pair with a full cell leaves every cell an id", async () => {
    const doc = makeDoc(["a", "b", "c"].map(narrow), [
      view(["a", "b"], [{ id: "f", shape: { type: "full" } }]),
      view(["c"]),
    ]);
    const store = await opened(doc, 0);
    const plan = planSplit(store.getState().walkthrough!, 0)!;
    expect(applyPlan(store, plan)).toBe("applied");
    expect(store.getState().walkthrough!.views[1]!.cells.length).toBe(1);
    expectUniqueIds(allIds(store));
  });

  it("an edit whose cells all have ids keeps its walkthrough reference", async () => {
    const store = await opened(four(), 0);
    const next = makeDoc(["a"].map(narrow), [
      view(["a"], [rect(0, 0, 1, 1, { id: "k" })]),
    ]);
    store
      .getState()
      .applyEdit({ walkthrough: next, removedCells: 0, droppedSettings: 0 });
    expect(store.getState().walkthrough).toBe(next);
  });
});

describe("pairAvailability", () => {
  const doc = makeDoc(["a", "b", "c", "d", "e"].map(narrow), [
    view(["a"]),
    view(["b", "c"]),
    view(["d"]),
    view(["e"]),
  ]);

  it("is ok for two different single pages", () => {
    expect(pairAvailability(doc, 2)).toEqual({ ok: true });
  });

  it("explains each way it fails", () => {
    expect(pairAvailability(doc, 3)).toMatchObject({
      reason: PAIR_REASONS.last,
    });
    const next = pairAvailability(doc, 0);
    expect(next).toMatchObject({ reason: PAIR_REASONS.nextSpread });
    expect(next.ok === false && next.suggestSplit).toBe(true);
    expect(PAIR_REASONS.nextSpread).toMatch(/Split it first/);
    expect(pairAvailability(doc, 1)).toMatchObject({
      reason: PAIR_REASONS.notSingle,
    });
    const same = makeDoc([narrow("a")], [view(["a"]), view(["a"])]);
    expect(pairAvailability(same, 0)).toMatchObject({
      reason: PAIR_REASONS.samePage,
    });
    expect(pairAvailability(doc, 9)).toMatchObject({
      reason: PAIR_REASONS.noView,
    });
  });

  it("picks the button by view type", () => {
    expect(primaryAction(doc, 1)).toBe("split");
    expect(primaryAction(doc, 0)).toBe("pair");
  });
});

describe("parseLeadingSingles", () => {
  const ok = (v: number) => ({ ok: true, value: v });
  it("accepts whole numbers in range", () => {
    expect(parseLeadingSingles("0", 8)).toEqual(ok(0));
    expect(parseLeadingSingles(" 1 ", 8)).toEqual(ok(1));
    expect(parseLeadingSingles("8", 8)).toEqual(ok(8));
    expect(parseLeadingSingles("007", 8)).toEqual(ok(7));
  });

  it("rejects the rest with a message and never throws", () => {
    for (const bad of [
      "",
      "  ",
      "1.5",
      "1.",
      "-1",
      "-0.5",
      "9",
      "1e2",
      "abc",
      "NaN",
      "Infinity",
      "99999999999999999999999",
      "١",
    ]) {
      const r = parseLeadingSingles(bad, 8);
      expect(r.ok, bad).toBe(false);
      expect(!r.ok && r.message.length).toBeGreaterThan(0);
    }
  });

  it("gives the right message for each case", () => {
    const msg = (t: string, max = 8) => {
      const r = parseLeadingSingles(t, max);
      return r.ok ? "" : r.message;
    };
    expect(msg("")).toBe("Enter a number.");
    expect(msg("1.5")).toBe("Enter a whole number, such as 1.");
    expect(msg("-2")).toBe("The number can't be negative.");
    expect(msg("9")).toBe(
      "The number can't be more than 8, the number of pages in the views.",
    );
    expect(msg("2", 1)).toBe(
      "The number can't be more than 1, the number of pages in the views.",
    );
    expect(msg("1", 0)).toMatch(/more than 0/);
  });

  it("steps within bounds", () => {
    expect(stepCount(0, -1, 8)).toBe(0);
    expect(stepCount(8, 1, 8)).toBe(8);
    expect(stepCount(3, 1, 8)).toBe(4);
    expect(stepCount(3, -1, 8)).toBe(2);
    expect(stepCount(1, 1, 0)).toBe(0);
  });
});

describe("remembered count", () => {
  it("is per book and defaults to 1", () => {
    const a = {};
    const b = {};
    expect(rememberedLeadingSingles(a)).toBe(1);
    rememberLeadingSingles(a, 2);
    expect(rememberedLeadingSingles(a)).toBe(2);
    expect(rememberedLeadingSingles(b)).toBe(1);
  });
});
