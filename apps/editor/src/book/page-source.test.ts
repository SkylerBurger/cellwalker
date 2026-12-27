import { describe, expect, it, vi } from "vitest";
import type { BlankPage, DeletedPage } from "../model/index.js";
import { pageReader, previewSource } from "./page-source.js";

const blank: BlankPage = { width: 30, height: 40, color: "white" };

const extra = (
  blankPages: [string, BlankPage][],
  deletedPages: [string, DeletedPage][] = [],
) => ({
  blankPages: new Map(blankPages),
  deletedPages: new Map(deletedPages),
});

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
    let pages = extra([]);
    const reader = pageReader(cbz, () => pages);
    pages = extra([["1a.png", blank]]);
    expect((await reader.readPage("1a.png")).type).toBe("image/png");
    expect(cbz.readPage).not.toHaveBeenCalled();
  });

  it("reads from the CBZ what it has, even a blank page saved to it", async () => {
    const cbz = fakeCbz();
    const reader = pageReader(cbz, () => extra([["2.jpg", blank]]));
    expect(await (await reader.readPage("2.jpg")).text()).toBe("archive");
  });

  it("reads a deleted page that the CBZ lost from what was kept", async () => {
    const cbz = fakeCbz();
    const kept = { image: new Blob(["kept"]) };
    const reader = pageReader(cbz, () =>
      extra(
        [],
        [
          ["gone.jpg", kept],
          ["1.jpg", kept],
        ],
      ),
    );
    expect(await (await reader.readPage("gone.jpg")).text()).toBe("kept");
    expect(await (await reader.readPage("1.jpg")).text()).toBe("archive");
  });
});

describe("previewSource", () => {
  it("has the pages in their current order, blank ones included", async () => {
    const source = previewSource(
      fakeCbz(),
      ["2.jpg", "1a.png", "1.jpg"],
      extra([["1a.png", blank]]),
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
