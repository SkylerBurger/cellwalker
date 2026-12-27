import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { documentTitle, pageCount, viewCount } from "./book-details.js";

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

  it("puts the file name first in the browser tab's title", () => {
    expect(documentTitle("a.cbz")).toBe("a.cbz – cellwalker editor");
  });

  it("matches the title in index.html when no book is open", () => {
    const html = readFileSync(
      new URL("../../index.html", import.meta.url),
      "utf8",
    );
    expect(html).toContain(`<title>${documentTitle(null)}</title>`);
  });
});
