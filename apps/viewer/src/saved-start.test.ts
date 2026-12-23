import { describe, expect, it, vi } from "vitest";
import type { SavedPosition } from "./position-store.js";
import { findSavedStart } from "./saved-start.js";

const storeWith = (saved?: SavedPosition) => ({
  get: vi.fn(() => saved),
  put: vi.fn(),
});

describe("findSavedStart", () => {
  it("finds the saved position by fingerprint", async () => {
    const store = storeWith({ mode: "page", index: 30 });
    const book = { fingerprint: async () => "fp" };
    expect(await findSavedStart(book, store)).toEqual({
      fingerprint: "fp",
      start: { mode: "page", index: 30 },
    });
    expect(store.get).toHaveBeenCalledWith("fp");
  });

  it("has no start for a new book", async () => {
    const book = { fingerprint: async () => "fp" };
    expect(await findSavedStart(book, storeWith())).toEqual({
      fingerprint: "fp",
    });
  });

  it("knows nothing when the fingerprint cannot be read", async () => {
    const book = { fingerprint: () => Promise.reject(new Error("closed")) };
    expect(await findSavedStart(book, storeWith())).toEqual({});
  });
});
