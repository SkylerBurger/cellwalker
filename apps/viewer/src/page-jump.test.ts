import { describe, expect, it, vi } from "vitest";
import { jumpToPage } from "./page-jump.js";

function fakeReader(shown = true) {
  const goToPage = vi.fn<(index: number) => boolean>(() => shown);
  return { pageCount: 240, pageIndex: 0, goToPage };
}

describe("jumpToPage", () => {
  it("goes to the page, counted from 1", () => {
    const reader = fakeReader();
    expect(jumpToPage("1", reader)).toBeNull();
    expect(jumpToPage(" 240 ", reader)).toBeNull();
    expect(jumpToPage("012", reader)).toBeNull();
    expect(reader.goToPage.mock.calls).toEqual([[0], [239], [11]]);
  });

  it("asks for a page of the book, without moving", () => {
    const reader = fakeReader();
    for (const text of ["", " ", "0", "241", "-1", "1.5", "1e2", "abc"]) {
      expect(jumpToPage(text, reader)).toBe("Enter a page from 1 to 240.");
    }
    expect(reader.goToPage).not.toHaveBeenCalled();
  });

  it("names a page the guided view never shows", () => {
    expect(jumpToPage("5", fakeReader(false))).toBe(
      "Page 5 isn’t in the guided view.",
    );
  });
});
