import { describe, expect, test } from "vitest";
import { comparePagePaths, isPagePath, mimeTypeFor } from "./pages.js";

const sorted = (paths: string[]) => [...paths].sort(comparePagePaths);

describe("comparePagePaths", () => {
  test("sorts numbers naturally", () => {
    expect(sorted(["page10.jpg", "page2.jpg", "page1.jpg"])).toEqual([
      "page1.jpg",
      "page2.jpg",
      "page10.jpg",
    ]);
  });

  test("sorts folders naturally", () => {
    expect(sorted(["Ch10/001.jpg", "Ch2/001.jpg"])).toEqual([
      "Ch2/001.jpg",
      "Ch10/001.jpg",
    ]);
  });

  test("does not interleave folders", () => {
    expect(
      sorted(["Ch02/001.jpg", "Ch01/002.jpg", "Ch02/002.jpg", "Ch01/001.jpg"]),
    ).toEqual(["Ch01/001.jpg", "Ch01/002.jpg", "Ch02/001.jpg", "Ch02/002.jpg"]);
  });

  test("is case-insensitive", () => {
    expect(sorted(["page4.png", "Page3.JPG", "page2.png"])).toEqual([
      "page2.png",
      "Page3.JPG",
      "page4.png",
    ]);
  });

  test("handles letter suffixes", () => {
    expect(sorted(["p02.png", "p01b.png", "p01a.png"])).toEqual([
      "p01a.png",
      "p01b.png",
      "p02.png",
    ]);
  });

  test("sorts a prefix path first", () => {
    expect(comparePagePaths("a", "a/b.jpg")).toBeLessThan(0);
  });

  test("treats backslash as a separator", () => {
    expect(sorted(["Ch10\\1.jpg", "Ch2\\1.jpg"])).toEqual([
      "Ch2\\1.jpg",
      "Ch10\\1.jpg",
    ]);
  });

  test("breaks ties deterministically", () => {
    expect(comparePagePaths("a.jpg", "A.jpg")).not.toBe(0);
    expect(sorted(["a.jpg", "A.jpg"])).toEqual(sorted(["A.jpg", "a.jpg"]));
    expect(comparePagePaths("a.jpg", "a.jpg")).toBe(0);
  });
});

describe("isPagePath", () => {
  test.each([
    "page1.jpg",
    "page1.JPG",
    "a.jpeg",
    "a.png",
    "a.gif",
    "a.webp",
    "a.avif",
    "Ch1/001.png",
    "Ch1\\001.png",
  ])("keeps %s", (p) => expect(isPagePath(p)).toBe(true));

  test.each([
    "__MACOSX/._page1.png",
    "__MACOSX/page1.png",
    ".DS_Store",
    "._page1.png",
    ".hidden/x.png",
    "Ch1/.hidden/x.png",
    "ComicInfo.xml",
    "Thumbs.db",
    "walkthrough.json",
    "notes.txt",
    "noext",
    "folder/",
    "folder.png/",
    "folder\\",
  ])("rejects %s", (p) => expect(isPagePath(p)).toBe(false));
});

describe("mimeTypeFor", () => {
  test.each([
    ["a.jpg", "image/jpeg"],
    ["a.JPEG", "image/jpeg"],
    ["a.png", "image/png"],
    ["a.gif", "image/gif"],
    ["a.webp", "image/webp"],
    ["a.avif", "image/avif"],
  ])("%s -> %s", (p, mime) => expect(mimeTypeFor(p)).toBe(mime));
});
