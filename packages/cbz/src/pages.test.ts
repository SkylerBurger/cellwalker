import { describe, expect, test } from "vitest";
import { comparePagePaths, isPagePath, mimeTypeFor } from "./pages.js";

const sorted = (paths: string[]) => [...paths].sort(comparePagePaths);

describe("comparePagePaths", () => {
  test("sorts ./ paths like their plain equivalents", () => {
    expect(sorted(["./Ch01/./002.jpg", "./10.jpg", "2.jpg"])).toEqual([
      "2.jpg",
      "./10.jpg",
      "./Ch01/./002.jpg",
    ]);
    expect(comparePagePaths("./1.jpg", "1.jpg")).toBeLessThanOrEqual(0);
  });

  test("puts files before subfolders at each level", () => {
    expect(sorted(["Ch01/001.jpg", "cover.jpg", "Ch01/Extras/1.jpg"])).toEqual([
      "cover.jpg",
      "Ch01/001.jpg",
      "Ch01/Extras/1.jpg",
    ]);
    expect(
      sorted(["Ch01/Extras/1.jpg", "Ch01/cover.jpg", "Ch01/a.jpg"]),
    ).toEqual(["Ch01/a.jpg", "Ch01/cover.jpg", "Ch01/Extras/1.jpg"]);
    expect(sorted(["a/1.jpg", "z.jpg"])).toEqual(["z.jpg", "a/1.jpg"]);
  });

  test("does not interleave case-variant folders", () => {
    const paths = ["Ch1/1.jpg", "ch1/1.jpg", "Ch1/2.jpg", "ch1/2.jpg"];
    const expected = ["Ch1/1.jpg", "Ch1/2.jpg", "ch1/1.jpg", "ch1/2.jpg"];
    expect(sorted(paths)).toEqual(expected);
    expect(sorted([...paths].reverse())).toEqual(expected);
  });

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
    "./001.jpg",
    "./Ch01/./001.jpg",
  ])("keeps %s", (p) => expect(isPagePath(p)).toBe(true));

  test.each([
    "__MACOSX/._page1.png",
    "__MACOSX/page1.png",
    ".DS_Store",
    "._page1.png",
    ".hidden/x.png",
    "Ch1/.hidden/x.png",
    "./.DS_Store",
    "../x.png",
    "Ch1/../x.png",
    "./folder/",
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
