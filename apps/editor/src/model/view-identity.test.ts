import type { Walkthrough } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import {
  addCell,
  duplicateCell,
  moveCell,
  removeCell,
  updateCellShape,
} from "./cells.js";
import { pairWithNext, setReadingDirection, splitView } from "./edits.js";
import { setBookSetting, setViewSetting } from "./settings.js";
import { deepFreeze, makeDoc, narrow, rect, view } from "./test-helpers.js";
import type { EditResult } from "./types.js";
import { viewIdentity } from "./view-identity.js";

const doc = deepFreeze(
  makeDoc(
    [narrow("A"), narrow("B"), narrow("C"), narrow("D")],
    [
      view(
        ["A"],
        [
          rect(0, 0, 0.4, 0.2, { id: "a" }),
          rect(0, 0.5, 0.4, 0.2, { id: "b" }),
        ],
      ),
      view(["B"], [rect(0, 0, 0.4, 0.2, { id: "c" })]),
      view(["C", "D"], [rect(0, 0, 0.4, 0.2, { id: "d" })]),
    ],
  ),
);
const identities = (d: Walkthrough) => d.views.map(viewIdentity);

describe("viewIdentity", () => {
  const kept: [string, (d: Walkthrough) => EditResult][] = [
    ["adding a cell", (d) => addCell(d, 0, { type: "full" })],
    ["duplicating a cell", (d) => duplicateCell(d, 0, 0)],
    ["reshaping a cell", (d) => updateCellShape(d, 0, 0, { type: "full" })],
    ["deleting a cell", (d) => removeCell(d, 0, 0)],
    ["reordering cells", (d) => moveCell(d, 0, 0, 1)],
    ["a view setting", (d) => setViewSetting(d, 0, "background", "#ff0000")],
    ["a book setting", (d) => setBookSetting(d, "background", "#ff0000")],
  ];
  it.each(kept)("is kept by %s", (_, edit) => {
    const { walkthrough } = edit(doc);
    expect(walkthrough).not.toBe(doc);
    identities(walkthrough).forEach((identity, i) => {
      expect(identity).toBe(viewIdentity(doc.views[i]));
    });
  });

  it("is kept through several edits, and differs between views", () => {
    let d = removeCell(doc, 0, 0).walkthrough;
    d = setViewSetting(d, 0, "transitionMs", 100).walkthrough;
    d = addCell(d, 1, { type: "full" }).walkthrough;
    d = moveCell(
      addCell(d, 0, { type: "full" }).walkthrough,
      0,
      0,
      1,
    ).walkthrough;
    expect(viewIdentity(d.views[0])).toBe(doc.views[0]);
    expect(viewIdentity(d.views[1])).toBe(doc.views[1]);
    expect(new Set(identities(d)).size).toBe(3);
  });

  it("is new after pairing, splitting or swapping sides", () => {
    // Edited first, so that each view already carries an identity.
    let d = doc;
    for (const i of [0, 1, 2]) {
      d = addCell(d, i, { type: "full" }).walkthrough;
    }
    const before = new Set(identities(d));
    const paired = pairWithNext(d, 0).walkthrough;
    expect(before.has(viewIdentity(paired.views[0]))).toBe(false);
    const split = splitView(d, 2).walkthrough;
    expect(before.has(viewIdentity(split.views[2]))).toBe(false);
    expect(before.has(viewIdentity(split.views[3]))).toBe(false);
    expect(new Set(identities(split)).size).toBe(4);
    const swapped = setReadingDirection(d, "rtl").walkthrough;
    expect(before.has(viewIdentity(swapped.views[2]))).toBe(false);
  });
});
