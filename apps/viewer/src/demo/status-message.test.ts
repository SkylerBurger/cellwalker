import { describe, expect, it } from "vitest";
import { MAX_PAGE_ERRORS, StatusMessage } from "./status-message.js";

describe("StatusMessage", () => {
  it("shows the current message and replaces it", () => {
    const status = new StatusMessage();
    status.set("Loading...");
    expect(status.view()).toEqual({ text: "Loading...", tone: "info" });
    status.set("");
    expect(status.view().text).toBe("");
  });

  it("keeps a page failure when the next event clears the message", () => {
    const status = new StatusMessage();
    status.addPageError("Skipped view 2");
    status.set(""); // the step event
    expect(status.view()).toEqual({ text: "Skipped view 2", tone: "error" });
    status.set("Loading pages for step 3...", "info"); // a loading event
    expect(status.view()).toEqual({
      text: "Loading pages for step 3...\nSkipped view 2",
      tone: "error",
    });
    status.set("");
    expect(status.view().text).toBe("Skipped view 2");
  });

  it("clears page failures on request", () => {
    const status = new StatusMessage();
    status.addPageError("Skipped view 2");
    status.clearPageErrors();
    expect(status.view()).toEqual({ text: "", tone: "info" });
  });

  it("keeps only the latest page failures", () => {
    const status = new StatusMessage();
    for (let i = 1; i <= MAX_PAGE_ERRORS + 2; i++) status.addPageError(`e${i}`);
    expect(status.view().text.split("\n")).toEqual(["e3", "e4", "e5"]);
  });

  it("uses the error tone for an error message alone", () => {
    const status = new StatusMessage();
    status.set("Could not start", "error");
    expect(status.view().tone).toBe("error");
  });
});
