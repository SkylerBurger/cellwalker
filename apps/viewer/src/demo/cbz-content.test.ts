import { describe, expect, it } from "vitest";
import type { CbzPage } from "@panelwalker/cbz";
import { contentFromCbz, type CbzBook } from "./cbz-content.js";

const pages: CbzPage[] = ["a.jpg", "b.jpg"].map((path, index) => ({
  path,
  index,
  mimeType: "image/jpeg",
  uncompressedSize: 1,
}));

function archive(list: CbzPage[]): CbzBook {
  return {
    pages: list,
    readPage: () => Promise.reject(new Error("unused")),
    readPageSize: () => Promise.resolve(undefined),
    readWalkthrough: () => Promise.resolve(undefined),
  };
}

const dispose = () => Promise.resolve();

describe("contentFromCbz", () => {
  it("passes the archive on as the book, whatever its walkthrough", () => {
    const cbz = archive(pages);
    const content = contentFromCbz("x.cbz", cbz, dispose);
    expect(content.book).toBe(cbz);
    expect(content.name).toBe("x.cbz");
    expect(content.dispose).toBe(dispose);
  });

  it("rejects an archive with no pages, naming the file", () => {
    expect(() => contentFromCbz("x.cbz", archive([]), dispose)).toThrow(
      "Could not read x.cbz: the archive has no page images.",
    );
  });
});
