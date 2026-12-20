import { describe, expect, it } from "vitest";
import {
  MAX_NOTICES,
  MAX_PAGE_ERRORS,
  StatusMessage,
} from "./status-message.js";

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
    status.clearSticky();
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

  it("keeps notices through new messages, as information", () => {
    const status = new StatusMessage();
    status.addNotice("Opened in page mode");
    status.set("");
    expect(status.view()).toEqual({
      text: "Opened in page mode",
      tone: "info",
    });
    status.set("Loading pages for step 1...");
    expect(status.view().text).toBe(
      "Loading pages for step 1...\nOpened in page mode",
    );
    status.addPageError("Skipped view 2");
    expect(status.view()).toEqual({
      text: "Loading pages for step 1...\nOpened in page mode\nSkipped view 2",
      tone: "error",
    });
  });

  it("clears notices with the page failures, and keeps only the latest", () => {
    const status = new StatusMessage();
    for (let i = 1; i <= MAX_NOTICES + 1; i++) status.addNotice(`n${i}`);
    expect(status.view().text.split("\n")).toEqual(["n2", "n3", "n4"]);
    status.clearSticky();
    expect(status.view().text).toBe("");
  });
});
