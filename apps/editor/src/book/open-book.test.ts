import { describe, expect, it, vi } from "vitest";
import { openBook } from "./open-book.js";
import { makeZip, pngHeader } from "./test-cbz.js";

const comic = () =>
  new File(
    [makeZip([{ path: "1.png", data: pngHeader(100, 200) }])],
    "book.cbz",
  );

describe("openBook", () => {
  it("reads the book from a private copy where the save window exists", async () => {
    const file = comic();
    const book = await openBook(file, { saveWindow: true });
    expect(book.privateCopy).toBe(true);
    expect(book.file).not.toBe(file);
    expect(book.file.size).toBe(file.size);
    expect(book.fileName).toBe("book.cbz");
    expect(book.notices).toEqual([]);
    await book.cbz.close();
  });

  it("reads the file itself, without copying, elsewhere", async () => {
    const file = comic();
    const copy = vi.fn();
    const book = await openBook(file, { saveWindow: false, copy });
    expect(copy).not.toHaveBeenCalled();
    expect(book.file).toBe(file);
    expect(book.privateCopy).toBeUndefined();
    await book.cbz.close();
  });

  it("opens for download only, with a notice, when copying fails", async () => {
    const file = comic();
    const book = await openBook(file, {
      saveWindow: true,
      copy: () => Promise.reject(new Error("no room")),
    });
    expect(book.file).toBe(file);
    expect(book.privateCopy).toBeUndefined();
    expect(book.notices).toEqual([expect.stringMatching(/will download/)]);
    await book.cbz.close();
  });
});
