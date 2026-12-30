import type { PageSize } from "@panelwalker/cbz";
import { describe, expect, it } from "vitest";
import { buildStrip, createStripBuilder, knownPageSize } from "./strip.js";
import { addPageAsView } from "./walkthrough.js";
import {
  deepFreeze,
  makeDoc,
  narrow,
  rect,
  square,
  view,
} from "./test-helpers.js";

const order = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const sizes = (...files: string[]) =>
  new Map<string, PageSize>(files.map((f) => [f, { width: 100, height: 200 }]));

/** "v2" for view index 2, "u:p3" for unused p3 (or "u:p3!" if it can't be added). */
function shape(items: ReturnType<typeof buildStrip>) {
  return items.map((i) =>
    i.kind === "view"
      ? `v${i.viewIndex}[${i.pages.map((p) => p.file).join(",")}]`
      : `u:${i.page.file}${i.size ? "" : "!"}`,
  );
}

function strip(
  pages: string[],
  views: string[][],
  archive: string[],
  extra: Record<string, unknown> = {},
  known: "all" | "none" = "all",
) {
  const doc = deepFreeze(
    makeDoc(
      pages.map(narrow),
      views.map((v) => view(v)),
      extra,
    ),
  );
  return buildStrip({
    walkthrough: doc,
    archiveOrder: archive,
    sizes: known === "all" ? sizes(...archive) : new Map<string, PageSize>(),
  });
}

describe("buildStrip", () => {
  it("has one view item per view, with numbers and aspect ratios", () => {
    const doc = makeDoc(
      [narrow("p1"), square("p2")],
      [view(["p1"], [rect(0, 0, 1, 1), rect(0, 0, 1, 1)]), view(["p2"])],
    );
    const items = buildStrip({
      walkthrough: doc,
      archiveOrder: ["p1", "p2"],
      sizes: new Map([["p1", { width: 100, height: 400 }]]),
    });
    expect(items).toEqual([
      {
        kind: "view",
        key: "view:0:p1",
        viewIndex: 0,
        cellCount: 2,
        layout: "single",
        pages: [{ file: "p1", number: 1, aspect: 0.25, exists: true }],
      },
      {
        kind: "view",
        key: "view:0:p2",
        viewIndex: 1,
        cellCount: 0,
        layout: "single",
        // Not measured: falls back to the walkthrough's listed size.
        pages: [{ file: "p2", number: 2, aspect: 1, exists: true }],
      },
    ]);
  });

  it("puts unused pages at the start, middle and end", () => {
    const items = strip(
      ["p2", "p4"],
      [["p2"], ["p4"]],
      ["p1", "p2", "p3", "p4", "p5"],
    );
    expect(shape(items)).toEqual(["u:p1", "v0[p2]", "u:p3", "v1[p4]", "u:p5"]);
  });

  it("keeps several unused pages in a row in archive order", () => {
    const items = strip(
      ["p1", "p5"],
      [["p1"], ["p5"]],
      ["p1", "p2", "p3", "p4", "p5", "p6", "p7"],
    );
    expect(shape(items)).toEqual([
      "v0[p1]",
      "u:p2",
      "u:p3",
      "u:p4",
      "v1[p5]",
      "u:p6",
      "u:p7",
    ]);
  });

  it("is all unused for a walkthrough with no views", () => {
    expect(shape(strip([], [], order(3)))).toEqual(["u:p1", "u:p2", "u:p3"]);
  });

  it("places an unused page after the last view of the page before it", () => {
    // p1 is in two views; p2 is unused and goes after the later one.
    const items = strip(
      ["p1", "p3"],
      [["p1"], ["p3"], ["p1"]],
      ["p1", "p2", "p3"],
    );
    expect(shape(items)).toEqual(["v0[p1]", "v1[p3]", "v2[p1]", "u:p2"]);
  });

  it("skips unused pages when finding the nearest preceding used page", () => {
    const items = strip(["p2"], [["p2"]], ["p1", "p2", "p3", "p4"]);
    expect(shape(items)).toEqual(["u:p1", "v0[p2]", "u:p3", "u:p4"]);
  });

  it("matches where addPageAsView inserts the view", () => {
    const archive = order(8);
    const doc = makeDoc(
      archive.map(narrow),
      [["p2"], ["p3", "p4"], ["p3"], ["p7"]].map((p) => view(p)),
    );
    const items = buildStrip({
      walkthrough: doc,
      archiveOrder: archive,
      sizes: sizes(...archive),
    });
    for (const [at, item] of items.entries()) {
      if (item.kind !== "unused") continue;
      const added = addPageAsView(doc, narrow(item.page.file), archive);
      const newIndex = added.walkthrough.views.findIndex(
        (v) => v.pages[0] === item.page.file,
      );
      const viewsBefore = items
        .slice(0, at)
        .filter((i) => i.kind === "view").length;
      expect(newIndex).toBe(viewsBefore);
    }
  });

  it("shows the page read first on the right in an rtl spread only", () => {
    const rtl = strip(["p1", "p2"], [["p1", "p2"]], ["p1", "p2"], {
      readingDirection: "rtl",
    });
    expect(shape(rtl)).toEqual(["v0[p2,p1]"]);
    const ltr = strip(["p1", "p2"], [["p1", "p2"]], ["p1", "p2"], {
      readingDirection: "ltr",
    });
    expect(shape(ltr)).toEqual(["v0[p1,p2]"]);
    expect(shape(strip(["p1", "p2"], [["p1", "p2"]], ["p1", "p2"]))).toEqual([
      "v0[p1,p2]",
    ]);
    // Single pages are unaffected.
    expect(
      shape(strip(["p1"], [["p1"]], ["p1"], { readingDirection: "rtl" })),
    ).toEqual(["v0[p1]"]);
  });

  it("lists a repeated page in each view that has it", () => {
    const items = strip(["p1", "p2"], [["p1"], ["p1", "p2"]], ["p1", "p2"]);
    expect(shape(items)).toEqual(["v0[p1]", "v1[p1,p2]"]);
  });

  it("marks pages missing from the archive", () => {
    const doc = makeDoc([narrow("p1"), narrow("gone")], [view(["p1", "gone"])]);
    const [item] = buildStrip({
      walkthrough: doc,
      archiveOrder: ["p1", "p2"],
      sizes: sizes("p1", "p2"),
    });
    expect(item).toMatchObject({
      kind: "view",
      pages: [
        { file: "p1", number: 1, exists: true },
        // Listed size is still used for the shape of the placeholder.
        { file: "gone", number: null, aspect: 0.5, exists: false },
      ],
    });
  });

  it("marks an unused page with an unknown size as not addable", () => {
    const items = strip(["p1"], [["p1"]], ["p1", "p2"], {}, "none");
    // No measured sizes at all; p1 is listed, p2 is not.
    expect(shape(items)).toEqual(["v0[p1]", "u:p2!"]);
    const unused = items[1]!;
    expect(unused).toMatchObject({ page: { aspect: null }, size: null });
  });

  it("uses a listed size for an unused page the walkthrough still lists", () => {
    const doc = makeDoc([narrow("p1"), square("p2")], [view(["p1"])]);
    const items = buildStrip({
      walkthrough: doc,
      archiveOrder: ["p1", "p2"],
      sizes: new Map(),
    });
    expect(items[1]).toMatchObject({ size: { width: 200, height: 200 } });
  });
});

describe("knownPageSize", () => {
  it("prefers the measured size, then the listed one, then null", () => {
    const doc = makeDoc([square("a")], []);
    const measured = new Map([["a", { width: 5, height: 7 }]]);
    expect(knownPageSize(doc, measured, "a")).toEqual({ width: 5, height: 7 });
    expect(knownPageSize(doc, new Map(), "a")).toEqual({
      width: 200,
      height: 200,
    });
    expect(knownPageSize(doc, new Map(), "b")).toBeNull();
  });
});

describe("createStripBuilder", () => {
  it("returns the same item objects for views an edit did not change", () => {
    const archive = order(4);
    const doc = makeDoc(
      archive.map(narrow),
      archive.map((p) => view([p])),
    );
    const build = createStripBuilder();
    const input = { archiveOrder: archive, sizes: sizes(...archive) };
    const first = build({ ...input, walkthrough: doc });

    const edited = {
      ...doc,
      views: doc.views.map((v, i) =>
        i === 2 ? { ...v, cells: [rect(0, 0, 1, 1)] } : v,
      ),
    };
    const second = build({ ...input, walkthrough: edited });
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
    expect(second[2]).not.toBe(first[2]);
    expect(second[3]).toBe(first[3]);
    expect(build({ ...input, walkthrough: edited })[2]).toBe(second[2]);
  });
});
