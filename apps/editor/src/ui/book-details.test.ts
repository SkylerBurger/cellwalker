import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  documentTitle,
  pageCount,
  pageJumpError,
  viewCount,
  viewIndexOf,
  viewRangeError,
} from "./book-details.js";

describe("book details", () => {
  it("counts pages and views", () => {
    expect([0, 1, 24].map(pageCount)).toEqual([
      "0 pages",
      "1 page",
      "24 pages",
    ]);
    expect([0, 1, 18].map(viewCount)).toEqual([
      "0 views",
      "1 view",
      "18 views",
    ]);
  });

  it.each([
    ["1", 0],
    [" 7 ", 6],
    ["007", 6],
    ["130", 129],
  ])("reads %j as a view number", (text, index) => {
    expect(viewIndexOf(text, 130)).toBe(index);
  });

  it.each(["", " ", "0", "131", "-1", "1.5", "1e1", "x"])(
    "%j is no view number",
    (text) => {
      expect(viewIndexOf(text, 130)).toBeNull();
    },
  );

  it("says which view numbers there are", () => {
    expect(viewRangeError(130)).toBe("Enter a view from 1 to 130");
  });

  it("says why a page number led nowhere", () => {
    const range = "Enter a page from 1 to 240";
    expect(pageJumpError({ kind: "view", viewIndex: 3 }, 240)).toBeNull();
    expect(pageJumpError({ kind: "not-a-number" }, 240)).toBe(range);
    expect(pageJumpError({ kind: "out-of-range" }, 240)).toBe(range);
    expect(pageJumpError({ kind: "unused", page: 12 }, 240)).toBe(
      "Page 12 isn’t in the walkthrough",
    );
  });

  it("puts the file name first in the browser tab's title", () => {
    expect(documentTitle("a.cbz")).toBe("a.cbz – panelwalker editor");
  });

  it("matches the title in index.html when no book is open", () => {
    const html = readFileSync(
      new URL("../../index.html", import.meta.url),
      "utf8",
    );
    expect(html).toContain(`<title>${documentTitle(null)}</title>`);
  });
});
