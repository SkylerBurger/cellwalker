import { describe, expect, test } from "vitest";
import { CbzError, openCbz } from "./index.js";
import { makeCbz } from "./test/make-cbz.js";

const entries = [
  { path: "Ch2/" },
  { path: "Ch10/001.png", data: new Uint8Array(30) },
  { path: "Ch2/002.jpg", data: "bb" },
  { path: "Ch2/001.JPG", data: "a" },
  { path: "__MACOSX/Ch2/._001.JPG" },
  { path: ".DS_Store" },
  { path: "ComicInfo.xml", data: "<x/>" },
  { path: "walkthrough.json", data: "{}" },
];

describe("openCbz", () => {
  test.each([
    ["stored", false],
    ["deflated", true],
  ])("lists pages in reading order (%s)", async (_name, compress) => {
    const cbz = await openCbz(await makeCbz(entries, { compress }));
    expect(cbz.pages).toEqual([
      {
        path: "Ch2/001.JPG",
        index: 0,
        mimeType: "image/jpeg",
        uncompressedSize: 1,
      },
      {
        path: "Ch2/002.jpg",
        index: 1,
        mimeType: "image/jpeg",
        uncompressedSize: 2,
      },
      {
        path: "Ch10/001.png",
        index: 2,
        mimeType: "image/png",
        uncompressedSize: 30,
      },
    ]);
    await cbz.close();
  });

  test("returns no pages for an archive without images", async () => {
    const cbz = await openCbz(
      await makeCbz([{ path: "ComicInfo.xml", data: "<x/>" }]),
    );
    expect(cbz.pages).toEqual([]);
    await cbz.close();
  });

  test("returns no pages for an empty archive", async () => {
    const cbz = await openCbz(await makeCbz([]));
    expect(cbz.pages).toEqual([]);
  });

  test("rejects non-ZIP input with CbzError", async () => {
    const promise = openCbz(new Blob(["definitely not a zip file"]));
    await expect(promise).rejects.toBeInstanceOf(CbzError);
    await expect(promise).rejects.toMatchObject({ code: "invalid-zip" });
  });

  test("close resolves", async () => {
    const cbz = await openCbz(await makeCbz([{ path: "a.png" }]));
    await expect(cbz.close()).resolves.toBeUndefined();
  });
});
