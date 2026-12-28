import { describe, expect, it } from "vitest";
import {
  leaveOutBody,
  leaveOutButton,
  leaveOutLabel,
} from "./leave-out-text.js";

const page = { file: "p03.jpg", number: 3 };

describe("the words for leaving a page out", () => {
  it("say why a page can't be left out", () => {
    expect(leaveOutLabel(page, null)).toBe("Leave page 3 out of walkthrough");
    expect(leaveOutLabel(page, "spread")).toBe(
      "Can’t leave out page 3: split its spread first",
    );
    expect(leaveOutLabel(page, "last-view")).toBe(
      "Can’t leave out page 3: it is the only page the walkthrough can show",
    );
  });

  it("say that the page stays and how many cells go", () => {
    expect(leaveOutBody(page, 0)).toBe(
      "Guided mode will skip “p03.jpg”. The page stays in the comic. You can undo this while the comic is open.",
    );
    expect(leaveOutBody(page, 1)).toContain(
      "Its 1 cell will be removed, and adding the page back does not restore it.",
    );
    expect(leaveOutBody(page, 2)).toContain("Its 2 cells will be removed");
    expect(leaveOutButton(0)).toBe("Leave out");
    expect(leaveOutButton(2)).toBe("Leave out and remove 2 cells");
  });
});
