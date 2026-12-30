import { describe, expect, it } from "vitest";
import { CbzError } from "@panelwalker/cbz";
import {
  fallbackNotice,
  formatPosition,
  fullscreenLabel,
  modeToggleLabel,
  openErrorMessage,
  otherMode,
  showModeToggle,
} from "./view-state.js";

describe("formatPosition", () => {
  it("is 1-based", () => {
    expect(formatPosition(11, 80)).toBe("12 / 80");
    expect(formatPosition(0, 1)).toBe("1 / 1");
  });
  it("is empty without a page", () => {
    expect(formatPosition(null, 80)).toBe("");
    expect(formatPosition(0, 0)).toBe("");
  });
});

describe("mode toggle", () => {
  it("shows only when the book can be guided", () => {
    expect(showModeToggle(true)).toBe(true);
    expect(showModeToggle(false)).toBe(false);
  });
  it("switches to the other mode", () => {
    expect(otherMode("guided")).toBe("page");
    expect(otherMode("page")).toBe("guided");
    expect(modeToggleLabel("guided")).toBe("Page view");
    expect(modeToggleLabel("page")).toBe("Guided view");
  });
});

describe("openErrorMessage", () => {
  it("explains a file that is not a CBZ", () => {
    expect(openErrorMessage(new CbzError("invalid-zip", "x"))).toMatch(
      /not a comic book/,
    );
  });
  it("explains other CBZ problems and unknown errors", () => {
    expect(openErrorMessage(new CbzError("corrupt-page", "x"))).toMatch(
      /could not be read/,
    );
    expect(openErrorMessage(new Error("x"))).toMatch(/went wrong/);
  });
});

describe("fallbackNotice", () => {
  it("is null without a fallback", () => {
    expect(fallbackNotice(null)).toBeNull();
  });
  it("names why pages are shown", () => {
    expect(fallbackNotice({ reason: "no-walkthrough" })).toMatch(/No guided/);
    expect(fallbackNotice({ reason: "invalid" })).toMatch(/could not be used/);
    expect(fallbackNotice({ reason: "unsupported-version" })).toMatch(/newer/);
  });
});

describe("fullscreenLabel", () => {
  it("names what the button does next", () => {
    expect(fullscreenLabel(false)).toBe("Enter fullscreen");
    expect(fullscreenLabel(true)).toBe("Leave fullscreen");
  });
});
