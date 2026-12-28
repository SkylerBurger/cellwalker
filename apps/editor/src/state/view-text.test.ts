import { describe, expect, it } from "vitest";
import { makeDoc, narrow, view, wide } from "../model/test-helpers.js";
import {
  addPageHint,
  autoPairApplyLabel,
  confirmBody,
  confirmButtonLabel,
  autoPairRemovalNote,
  describeLayout,
  droppedSettingsSentence,
  pageCaptions,
  removalSentence,
  viewLabel,
} from "./view-text.js";

const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const singles = (n: number) =>
  makeDoc(
    names(n).map(narrow),
    names(n).map((f) => view([f])),
  );

describe("pageCaptions", () => {
  const page = (number: number | null, file = `p${number}.jpg`) => ({
    file,
    number,
  });

  it.each([
    ["one page", [page(5)], ["Page 5"]],
    ["neighbours", [page(5), page(6)], ["Pages 5–6"]],
    ["an rtl pair in screen order", [page(6), page(5)], ["Pages 5–6"]],
    ["pages apart", [page(5), page(9)], ["Pages 5 and 9"]],
    ["a missing page", [page(null, "x.jpg")], ["x.jpg"]],
    ["half a pair", [page(null, "x.jpg"), page(6)], ["Page 6", "x.jpg"]],
    [
      "both missing",
      [page(null, "x.jpg"), page(null, "y.jpg")],
      ["x.jpg", "y.jpg"],
    ],
  ])("captions %s", (_, pages, expected) => {
    expect(pageCaptions(pages)).toEqual(expected);
  });
});

describe("viewLabel", () => {
  const page = (file: string, number: number | null) => ({
    file,
    number,
    aspect: null,
    exists: number !== null,
  });

  it("names the view, its pages, its layout and its cells", () => {
    const item = {
      kind: "view",
      key: "view:0:a",
      viewIndex: 2,
      pages: [page("a.png", 4), page("b.png", 5)],
      cellCount: 2,
      layout: "pair",
    } as const;
    expect(viewLabel({ ...item, pages: [...item.pages] })).toBe(
      "View 3, pages 4 and 5, two pages paired, 2 cells",
    );
  });

  it("names a missing page by its file, and leaves out an empty cell count", () => {
    expect(
      viewLabel({
        kind: "view",
        key: "view:0:gone.png",
        viewIndex: 0,
        pages: [page("gone.png", null)],
        cellCount: 0,
        layout: "single",
      }),
    ).toBe("View 1, page gone.png (missing), single page");
  });
});

describe("messages", () => {
  it("uses the singular and plural correctly", () => {
    expect(removalSentence(1)).toBe(
      "1 cell will be removed because it crosses the gutter between two pages or uses a shape this app doesn't know how to move.",
    );
    expect(removalSentence(3)).toBe(
      "3 cells will be removed because they cross the gutter between two pages or use a shape this app doesn't know how to move.",
    );
    expect(confirmBody(2)).toMatch(
      / You can undo this while the comic is open\.$/,
    );
  });

  it("puts the count on the buttons", () => {
    expect(confirmButtonLabel("pair", 1)).toBe("Pair and remove 1 cell");
    expect(confirmButtonLabel("split", 2)).toBe("Split and remove 2 cells");
    expect(confirmButtonLabel("direction", 5)).toBe(
      "Change direction and remove 5 cells",
    );
    expect(autoPairApplyLabel(0)).toBe("Auto-pair");
    expect(autoPairApplyLabel(1)).toBe("Auto-pair and remove 1 cell");
    expect(autoPairApplyLabel(2)).toBe("Auto-pair and remove 2 cells");
  });
});

describe("dropped settings texts", () => {
  it("uses the singular and plural correctly", () => {
    expect(droppedSettingsSentence(1)).toBe(
      "The full-page or custom settings of 1 view will be lost.",
    );
    expect(droppedSettingsSentence(3)).toBe(
      "The full-page or custom settings of 3 views will be lost.",
    );
  });

  it("covers cells only, settings only and both", () => {
    expect(confirmBody(0, 2)).toBe(
      "The full-page or custom settings of 2 views will be lost. You can undo this while the comic is open.",
    );
    expect(confirmBody(1, 1)).toBe(
      `${removalSentence(1)} ${droppedSettingsSentence(1)} You can undo this while the comic is open.`,
    );
    expect(confirmBody(2)).toBe(
      `${removalSentence(2)} You can undo this while the comic is open.`,
    );
    expect(autoPairRemovalNote(0, 1)).toBe(
      "The full-page or custom settings of 1 view will be lost. You can undo this while the comic is open.",
    );
    expect(autoPairRemovalNote(2, 3)).toBe(
      `${removalSentence(2)} ${droppedSettingsSentence(3)} You can undo this while the comic is open.`,
    );
  });

  it("labels the buttons", () => {
    expect(confirmButtonLabel("pair", 0, 1)).toBe("Pair and lose settings");
    expect(confirmButtonLabel("pair", 2, 1)).toBe(
      "Pair, remove 2 cells and lose settings",
    );
    expect(autoPairApplyLabel(0, 2)).toBe("Auto-pair and lose settings");
    expect(autoPairApplyLabel(1, 2)).toBe(
      "Auto-pair, remove 1 cell and lose settings",
    );
    expect(autoPairApplyLabel(0, 0)).toBe("Auto-pair");
  });
});

describe("describeLayout", () => {
  const order = (n: number) => names(n);

  it("lists views by archive number", () => {
    const doc = makeDoc(
      names(6).map(narrow),
      [["p1"], ["p2", "p3"], ["p4", "p5"], ["p6"]].map((p) => view(p)),
    );
    expect(describeLayout(doc, order(6))).toEqual({
      text: "1 · 2+3 · 4+5 · 6",
      notes: [],
    });
  });

  it("marks wide pages and notes that they stay single", () => {
    const doc = makeDoc(
      [narrow("p1"), wide("p2"), narrow("p3")],
      [view(["p1"]), view(["p2"]), view(["p3"])],
    );
    expect(describeLayout(doc, order(3))).toEqual({
      text: "1 · 2 (wide) · 3",
      notes: ["Wide pages stay single."],
    });
  });

  it("shortens long books", () => {
    const text = describeLayout(singles(40), order(40)).text;
    expect(text).toBe(
      "1 · 2 · 3 · 4 · 5 · 6 · 7 · 8 · 9 · 10 · 11 · 12 · and 28 more",
    );
    expect(describeLayout(singles(13), order(13)).text).toMatch(
      /12 · and 1 more$/,
    );
    expect(describeLayout(singles(12), order(12)).text).not.toMatch(/more/);
    expect(describeLayout(singles(5), order(5), 2).text).toBe(
      "1 · 2 · and 3 more",
    );
  });

  it("names pages the archive does not have", () => {
    const doc = makeDoc(
      [narrow("p1"), narrow("gone.png")],
      [view(["p1"]), view(["gone.png"])],
    );
    expect(describeLayout(doc, ["p1"]).text).toBe("1 · gone.png (missing)");
  });

  it("says the order for right-to-left spreads, only when there is one", () => {
    const rtl = makeDoc(
      names(3).map(narrow),
      [view(["p1"]), view(["p2", "p3"])],
      { readingDirection: "rtl" },
    );
    const d = describeLayout(rtl, order(3));
    expect(d.text).toBe("1 · 2+3");
    expect(d.notes[0]).toMatch(/reading order/);
    const none = makeDoc(
      names(2).map(narrow),
      names(2).map((f) => view([f])),
      {
        readingDirection: "rtl",
      },
    );
    expect(describeLayout(none, order(2)).notes).toEqual([]);
  });

  it("copes with no views", () => {
    expect(describeLayout(makeDoc([], []), [])).toEqual({
      text: "",
      notes: [],
    });
  });
});

describe("addPageHint", () => {
  it("names each step that is still needed", () => {
    expect(addPageHint(true, true)).toBe("Add a page from the strip");
    expect(addPageHint(true, false)).toBe(
      "Turn on Edit pages and add a page from the strip",
    );
    expect(addPageHint(false, true)).toBe(
      "Open the pages panel and add a page",
    );
    expect(addPageHint(false, false)).toBe(
      "Open the pages panel, turn on Edit pages and add a page",
    );
  });
});
