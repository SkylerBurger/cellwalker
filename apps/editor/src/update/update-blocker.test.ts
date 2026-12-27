import { describe, expect, it } from "vitest";
import { updateBlocker } from "./update-blocker.js";

const saved = { edited: false, saving: false, writingFiles: 0 };

describe("updateBlocker", () => {
  it("allows an update when nothing would be lost", () => {
    expect(updateBlocker(saved, false)).toBeNull();
  });

  it("waits for edits, a running save and files being written", () => {
    expect(updateBlocker({ ...saved, edited: true }, false)).toBe("unsaved");
    expect(updateBlocker({ ...saved, saving: true }, false)).toBe("unsaved");
    expect(updateBlocker({ ...saved, writingFiles: 1 }, false)).toBe("unsaved");
  });

  it("waits for a half-drawn polygon, which is not an edit yet", () => {
    expect(updateBlocker(saved, true)).toBe("drawing");
  });

  it("asks to save first when both apply", () => {
    expect(updateBlocker({ ...saved, edited: true }, true)).toBe("unsaved");
  });
});
