import { describe, expect, it, vi } from "vitest";
import { installLeaveHandlers } from "./lifecycle.js";

function setup(edited: boolean, writingFiles = 0) {
  const handlers = new Map<string, (event: never) => void>();
  const target = {
    addEventListener: (type: string, fn: (event: never) => void) =>
      void handlers.set(type, fn),
  };
  const doc = { ...target, visibilityState: "visible" };
  const flushDraft = vi.fn();
  installLeaveHandlers(
    { getState: () => ({ edited, writingFiles, flushDraft }) },
    doc,
    target,
  );
  const fire = (type: string, event: unknown = {}) =>
    handlers.get(type)!(event as never);
  return { doc, flushDraft, fire };
}

describe("installLeaveHandlers", () => {
  it("flushes when the page becomes hidden, not when visible", () => {
    const { doc, flushDraft, fire } = setup(true);
    fire("visibilitychange");
    expect(flushDraft).not.toHaveBeenCalled();
    doc.visibilityState = "hidden";
    fire("visibilitychange");
    expect(flushDraft).toHaveBeenCalledTimes(1);
  });

  it("flushes on pagehide", () => {
    const { flushDraft, fire } = setup(false);
    fire("pagehide");
    expect(flushDraft).toHaveBeenCalledTimes(1);
  });

  it("asks before leaving only with unsaved edits or a file being written", () => {
    const edited = { preventDefault: vi.fn(), returnValue: undefined };
    setup(true).fire("beforeunload", edited);
    expect(edited.preventDefault).toHaveBeenCalled();
    expect(edited.returnValue).toBe("");

    const clean = { preventDefault: vi.fn() };
    setup(false).fire("beforeunload", clean);
    expect(clean.preventDefault).not.toHaveBeenCalled();

    const writing = { preventDefault: vi.fn() };
    setup(false, 1).fire("beforeunload", writing);
    expect(writing.preventDefault).toHaveBeenCalled();
  });
});
