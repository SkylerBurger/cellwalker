import { describe, expect, it } from "vitest";
import type { ReaderEvent, ReaderFallback } from "@cellwalker/player";
import {
  describeFallback,
  describeLoaded,
  describePageSkipped,
  formatElapsed,
  SUGGEST_PAGE_MODE_TEXT,
} from "./reader-status.js";

type Loaded = Extract<ReaderEvent, { type: "loaded" }>;

function loaded(overrides: Partial<Loaded> = {}): Loaded {
  return {
    type: "loaded",
    mode: "guided",
    stepCount: 10,
    issues: [],
    fallback: null,
    suggestPageMode: false,
    ...overrides,
  };
}

describe("describeFallback", () => {
  it("says something different for each reason", () => {
    const fallbacks: ReaderFallback[] = [
      { reason: "no-walkthrough" },
      { reason: "invalid" },
      { reason: "unsupported-version" },
      { reason: "unreadable", cause: new Error("damaged entry") },
      { reason: "unplayable" },
    ];
    const texts = fallbacks.map(describeFallback);
    expect(new Set(texts).size).toBe(fallbacks.length);
    for (const text of texts) expect(text).toContain("page mode");
  });

  it("includes the cause of an unreadable walkthrough", () => {
    expect(
      describeFallback({ reason: "unreadable", cause: new Error("damaged") }),
    ).toContain("damaged");
  });
});

describe("describePageSkipped", () => {
  it("names the page and the cause", () => {
    expect(describePageSkipped("p3.jpg", new Error("corrupt"))).toBe(
      "Page p3.jpg is left out of page mode (corrupt).",
    );
  });

  it("says so when there was no usable size", () => {
    expect(describePageSkipped("p3.jpg", undefined)).toContain(
      "no usable size",
    );
  });
});

describe("describeLoaded", () => {
  it("has nothing to say about a plain guided book", () => {
    expect(describeLoaded(loaded())).toEqual([]);
  });

  it("gives the fallback reason", () => {
    const lines = describeLoaded(
      loaded({
        mode: "page",
        fallback: { reason: "no-walkthrough" },
        suggestPageMode: false,
      }),
    );
    expect(lines).toEqual([describeFallback({ reason: "no-walkthrough" })]);
  });

  it("suggests page mode when asked", () => {
    expect(describeLoaded(loaded({ suggestPageMode: true }))).toEqual([
      SUGGEST_PAGE_MODE_TEXT,
    ]);
  });

  it("says when nothing can be shown", () => {
    expect(describeLoaded(loaded({ stepCount: 0 }))).toEqual([
      "Nothing in this book can be shown.",
    ]);
  });
});

describe("formatElapsed", () => {
  it("uses milliseconds below a second and seconds above", () => {
    expect(formatElapsed(12.4)).toBe("12 ms");
    expect(formatElapsed(999.4)).toBe("999 ms");
    expect(formatElapsed(1234)).toBe("1.23 s");
  });

  it("shows a dash for a value that is not a time", () => {
    expect(formatElapsed(NaN)).toBe("-");
    expect(formatElapsed(-1)).toBe("-");
  });
});
