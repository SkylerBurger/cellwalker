import { describe, expect, it, vi } from "vitest";
import type { ReaderMode } from "@cellwalker/player";
import { restorePosition, type RestoreReader } from "./restore-position.js";

function setup(opts: { saved?: { mode: ReaderMode; index: number } } = {}) {
  const reader = {
    mode: "guided" as ReaderMode | null,
    index: 0 as number | null,
    canGuide: true,
    stepCount: 10,
    setMode: vi.fn(async (mode: ReaderMode) => {
      reader.mode = mode;
      reader.stepCount = 40;
    }),
    goTo: vi.fn(),
  } satisfies RestoreReader;
  const saver = {
    begin: vi.fn(),
    suspend: vi.fn(),
    record: vi.fn(),
    flush: vi.fn(),
  };
  const store = { get: vi.fn(() => opts.saved), put: vi.fn() };
  let current = true;
  const deps = {
    book: { fingerprint: async () => "fp" },
    reader,
    store,
    saver,
    isCurrent: () => current,
  };
  return { reader, saver, deps, stale: () => (current = false) };
}

describe("restorePosition", () => {
  it("switches mode, goes to the saved index and begins saving", async () => {
    const { reader, saver, deps } = setup({
      saved: { mode: "page", index: 30 },
    });
    await restorePosition(deps);
    expect(reader.setMode).toHaveBeenCalledWith("page");
    expect(reader.goTo).toHaveBeenCalledWith(30);
    expect(saver.begin).toHaveBeenCalledWith("fp");
  });

  it("clamps after the mode switch, by the new mode's count", async () => {
    const { reader, deps } = setup({ saved: { mode: "page", index: 99 } });
    await restorePosition(deps);
    expect(reader.goTo).toHaveBeenCalledWith(39);
  });

  it("does not restore after the user moved, but still saves", async () => {
    const { reader, saver, deps } = setup({
      saved: { mode: "guided", index: 5 },
    });
    const run = restorePosition(deps);
    reader.index = 2;
    await run;
    expect(reader.goTo).not.toHaveBeenCalled();
    expect(reader.setMode).not.toHaveBeenCalled();
    expect(saver.begin).toHaveBeenCalledWith("fp");
  });

  it("begins saving even when setMode throws", async () => {
    const { reader, saver, deps } = setup({
      saved: { mode: "page", index: 3 },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    reader.setMode.mockRejectedValueOnce(new Error("boom"));
    await expect(restorePosition(deps)).resolves.toBeUndefined();
    expect(reader.goTo).not.toHaveBeenCalled();
    expect(saver.begin).toHaveBeenCalledWith("fp");
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("begins saving when goTo throws", async () => {
    const { reader, saver, deps } = setup({
      saved: { mode: "guided", index: 3 },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    reader.goTo.mockImplementationOnce(() => {
      throw new RangeError("x");
    });
    await restorePosition(deps);
    expect(saver.begin).toHaveBeenCalledWith("fp");
    error.mockRestore();
  });

  it("skips goTo when setMode did not change the mode", async () => {
    const { reader, saver, deps } = setup({
      saved: { mode: "page", index: 3 },
    });
    reader.setMode.mockImplementationOnce(async () => {});
    await restorePosition(deps);
    expect(reader.goTo).not.toHaveBeenCalled();
    expect(saver.begin).toHaveBeenCalledWith("fp");
  });

  it("does nothing for a book that is no longer current", async () => {
    const { reader, saver, deps, stale } = setup({
      saved: { mode: "guided", index: 3 },
    });
    const run = restorePosition(deps);
    stale();
    await run;
    expect(reader.goTo).not.toHaveBeenCalled();
    expect(saver.begin).not.toHaveBeenCalled();
  });
});
