import { describe, expect, it } from "vitest";
import { findPageJump, viewPageNumbers } from "./page-jump.js";
import { deepFreeze, makeDoc, narrow, view } from "./test-helpers.js";

// p5 is in no view, p2 is in two, and the archive has no "gone".
const archiveOrder = ["p1", "p2", "p3", "p4", "p5"];
const walkthrough = deepFreeze(
  makeDoc([...archiveOrder, "gone"].map(narrow), [
    view(["p1"]),
    view(["p2", "p3"]),
    view(["p2"]),
    view(["p4", "p1"]),
    view(["gone"]),
    view(["gone", "p4"]),
    view(["p3", "p2"]),
    view(["p4", "p4"]),
  ]),
);

const jump = (text: string, selectedView = 0) =>
  findPageJump(text, { walkthrough, archiveOrder, selectedView });

describe("findPageJump", () => {
  it.each([
    ["1", 0],
    ["3", 1],
    [" 4 ", 3],
    ["004", 3],
  ])("%j leads to the view with that page", (text, viewIndex) => {
    expect(jump(text)).toEqual({ kind: "view", viewIndex });
  });

  it("picks the first of several views, unless the selected one has the page", () => {
    expect(jump("2", 0)).toEqual({ kind: "view", viewIndex: 1 });
    expect(jump("2", 2)).toEqual({ kind: "view", viewIndex: 2 });
  });

  it("follows the page order, not the file names", () => {
    const reversed = [...archiveOrder].reverse();
    expect(
      findPageJump("5", {
        walkthrough,
        archiveOrder: reversed,
        selectedView: 1,
      }),
    ).toEqual({ kind: "view", viewIndex: 0 });
  });

  it.each(["", "  ", "x", "-1", "1.5", "1e1", "1–2"])(
    "%j is not a number",
    (text) => expect(jump(text)).toEqual({ kind: "not-a-number" }),
  );

  it.each(["0", "6", "99999999999999999999999"])("%j is out of range", (text) =>
    expect(jump(text)).toEqual({ kind: "out-of-range" }),
  );

  it("reports a page in no view", () => {
    expect(jump("5")).toEqual({ kind: "unused", page: 5 });
  });
});

describe("viewPageNumbers", () => {
  it.each([
    ["a single page", 0, "1"],
    ["a spread", 1, "2–3"],
    ["a spread listed backwards", 6, "2–3"],
    ["pages that are apart", 3, "1, 4"],
    ["the same page twice", 7, "4"],
    ["a missing page", 4, ""],
    ["a missing page beside another", 5, "4"],
    ["no such view", 99, ""],
  ])("shows %s", (_, index, expected) => {
    expect(viewPageNumbers(walkthrough, index, archiveOrder)).toBe(expected);
  });
});
