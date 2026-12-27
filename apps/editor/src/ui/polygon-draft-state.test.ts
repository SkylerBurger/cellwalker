import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getPolygonDraft,
  setPolygonDraft,
  subscribePolygonDraft,
  type PolygonDraft,
} from "./polygon-draft-state.js";

const actions = { undoPoint: vi.fn(), close: vi.fn(), cancel: vi.fn() };
const draft = (canClose: boolean): PolygonDraft => ({ canClose, ...actions });

function listen() {
  const listener = vi.fn();
  const stop = subscribePolygonDraft(listener);
  return { listener, stop };
}

afterEach(() => setPolygonDraft(null));

describe("polygon draft state", () => {
  it("starts with no draft", () => {
    expect(getPolygonDraft()).toBeNull();
  });

  it("tells listeners when a draft starts, can close, and ends", () => {
    const { listener, stop } = listen();
    setPolygonDraft(draft(false));
    expect(getPolygonDraft()?.canClose).toBe(false);
    setPolygonDraft(draft(true));
    expect(getPolygonDraft()?.canClose).toBe(true);
    setPolygonDraft(null);
    expect(getPolygonDraft()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
  });

  it("stays quiet when nothing changed", () => {
    const { listener, stop } = listen();
    setPolygonDraft(null);
    expect(listener).not.toHaveBeenCalled();
    setPolygonDraft(draft(true));
    setPolygonDraft(draft(true));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it("publishes new actions", () => {
    setPolygonDraft(draft(true));
    const close = vi.fn();
    setPolygonDraft({ ...draft(true), close });
    expect(getPolygonDraft()?.close).toBe(close);
  });
});
