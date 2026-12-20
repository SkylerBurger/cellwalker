import { describe, expect, it } from "vitest";
import { isFileDrag, pickBookFile } from "./pick-file.js";

const f = (name: string) => ({ name });

describe("pickBookFile", () => {
  it("picks the first .cbz or .zip, ignoring case and the rest", () => {
    expect(pickBookFile([f("a.txt"), f("B.CBZ"), f("c.zip")])).toEqual(
      f("B.CBZ"),
    );
    expect(pickBookFile([f("a.ZIP")])).toEqual(f("a.ZIP"));
  });

  it("returns undefined when there is no book file", () => {
    expect(pickBookFile([f("a.png"), f("cbz")])).toBeUndefined();
    expect(pickBookFile([])).toBeUndefined();
    expect(pickBookFile(null)).toBeUndefined();
  });

  it("accepts array-likes such as a FileList", () => {
    expect(pickBookFile({ 0: f("x.cbz"), length: 1 })).toEqual(f("x.cbz"));
  });
});

describe("isFileDrag", () => {
  it("is true only when the drag carries files", () => {
    expect(isFileDrag({ types: ["text/plain", "Files"] })).toBe(true);
    expect(isFileDrag({ types: ["text/uri-list"] })).toBe(false);
    expect(isFileDrag(null)).toBe(false);
  });
});
