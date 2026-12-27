import { describe, expect, it } from "vitest";
import {
  deletePageBody,
  deletePageButton,
  deletePageLabel,
} from "./delete-page-text.js";

const page = { file: "p03.jpg", number: 3 };

describe("the words for deleting a page", () => {
  it("say why a page can't be deleted", () => {
    expect(deletePageLabel(page, null)).toBe("Delete page 3");
    expect(deletePageLabel(page, "spread")).toBe(
      "Can’t delete page 3: split its spread first",
    );
    expect(deletePageLabel(page, "last-page")).toBe(
      "Can’t delete page 3: it is the only page",
    );
  });

  it("say how many cells go with it", () => {
    expect(deletePageBody(page, 0)).toBe(
      "This removes “p03.jpg”. The file you save will no longer have this image. You can undo this while the comic is open.",
    );
    expect(deletePageBody(page, 1)).toContain("“p03.jpg” and its 1 cell.");
    expect(deletePageButton(0)).toBe("Delete page");
    expect(deletePageButton(2)).toBe("Delete page and 2 cells");
  });
});
