import { describe, expect, it, vi } from "vitest";
import { consumeLaunchParam } from "./launch-param.js";

const PAGE = "https://example.com/viewer/";

function fakeWindow(href: string) {
  const replaceState = vi.fn();
  const w = { location: { href }, history: { state: null, replaceState } };
  return { w: w as unknown as Window, replaceState };
}

describe("consumeLaunchParam", () => {
  it("is null for an ordinary start", () => {
    const { w, replaceState } = fakeWindow(PAGE);
    expect(consumeLaunchParam("share", w)).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it.each([
    ["?share=123-abc", "share", "123-abc"],
    ["?share=failed", "share", "failed"],
    ["?sample", "sample", ""],
  ])("returns and clears %s", (query, name, value) => {
    const { w, replaceState } = fakeWindow(PAGE + query);
    expect(consumeLaunchParam(name, w)).toBe(value);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe(PAGE);
  });

  it("keeps the other parameters", () => {
    const { w, replaceState } = fakeWindow(`${PAGE}?sample&a=1`);
    consumeLaunchParam("sample", w);
    expect(String(replaceState.mock.calls[0]?.[2])).toBe(`${PAGE}?a=1`);
  });
});
