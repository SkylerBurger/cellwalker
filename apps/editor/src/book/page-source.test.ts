import { describe, expect, it, vi } from "vitest";
import type { BlankPage } from "../model/index.js";
import { pageReader, previewSource } from "./page-source.js";

const blank: BlankPage = { width: 30, height: 40, color: "white" };

function fakeCbz() {
  return {
    pages: ["1.jpg", "2.jpg"].map((path, index) => ({
      path,
      index,
      mimeType: "image/jpeg",
      uncompressedSize: 1,
    })),
    readPage: vi.fn(() => Promise.resolve(new Blob(["archive"]))),
    readPageSize: vi.fn(() => Promise.resolve({ width: 1, height: 2 })),
  };
}

describe("pageReader", () => {
  it("draws a blank page, also one inserted after the reader was made", async () => {
    const cbz = fakeCbz();
    let blanks = new Map<string, BlankPage>();
    const reader = pageReader(cbz, () => blanks);
    blanks = new Map([["1a.png", blank]]);
    expect((await reader.readPage("1a.png")).type).toBe("image/png");
    expect(cbz.readPage).not.toHaveBeenCalled();
  });

  it("reads from the CBZ what it has, even a blank page saved to it", async () => {
    const cbz = fakeCbz();
    const reader = pageReader(cbz, () => new Map([["2.jpg", blank]]));
    expect(await (await reader.readPage("2.jpg")).text()).toBe("archive");
  });
});

describe("previewSource", () => {
  it("has the pages in their current order, blank ones included", async () => {
    const source = previewSource(
      fakeCbz(),
      ["2.jpg", "1a.png", "1.jpg"],
      new Map([["1a.png", blank]]),
    );
    expect(source.pages.map((p) => p.path)).toEqual([
      "2.jpg",
      "1a.png",
      "1.jpg",
    ]);
    expect(await source.readPageSize("1a.png")).toEqual({
      width: 30,
      height: 40,
    });
    expect(await source.readPageSize("1.jpg")).toEqual({ width: 1, height: 2 });
    expect((await source.readPage("1a.png")).type).toBe("image/png");
  });
});
