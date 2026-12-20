import { describe, expect, it } from "vitest";
import { CbzError, type CbzPage } from "@cellwalker/cbz";
import { chooseWalkthrough, type CbzReader } from "./cbz-content.js";

const pages: CbzPage[] = ["a.jpg", "b.jpg", "c.jpg"].map((path, index) => ({
  path,
  index,
  mimeType: "image/jpeg",
  uncompressedSize: 1,
}));

function reader(overrides: Partial<CbzReader> = {}): CbzReader {
  return {
    pages,
    readPage: () => Promise.reject(new Error("unused")),
    readPageSize: () => Promise.resolve({ width: 1000, height: 2000 }),
    hasWalkthrough: () => false,
    readWalkthrough: () => Promise.resolve(undefined),
    ...overrides,
  };
}

const dispose = () => Promise.resolve();

describe("chooseWalkthrough", () => {
  it("skips a page whose size read rejects, and counts it", async () => {
    const cbz = reader({
      readPageSize: (page) => {
        const path = typeof page === "string" ? page : page.path;
        return path === "b.jpg"
          ? Promise.reject(new CbzError("corrupt-page", "bad"))
          : Promise.resolve({ width: 1000, height: 2000 });
      },
    });
    const content = await chooseWalkthrough("x.cbz", cbz, dispose);
    expect(content.walkthrough.pages.map((p) => p.file)).toEqual([
      "a.jpg",
      "c.jpg",
    ]);
    expect(content.notes.join(" ")).toContain("1 skipped: size unreadable");
  });

  it("keeps the clear error when every page is unreadable", async () => {
    const cbz = reader({
      readPageSize: () =>
        Promise.reject(new CbzError("unsupported-page", "nope")),
    });
    await expect(chooseWalkthrough("x.cbz", cbz, dispose)).rejects.toThrow(
      "No page has a readable size.",
    );
  });

  it("falls back to the grid, with a note, if the walkthrough rejects", async () => {
    const cbz = reader({
      hasWalkthrough: () => true,
      readWalkthrough: () =>
        Promise.reject(new CbzError("corrupt-page", "damaged")),
    });
    const content = await chooseWalkthrough("x.cbz", cbz, dispose);
    expect(content.walkthrough.views.length).toBeGreaterThan(0);
    const notes = content.notes.join(" ");
    expect(notes).toContain("walkthrough could not be read");
    expect(notes).toContain("Generated a 2 x 3 grid");
  });
});
