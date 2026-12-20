import { describe, expect, it } from "vitest";
import { HoldingRenderer } from "./holding-renderer.js";
import type { Frame } from "./transition.js";

function setup() {
  const calls: string[] = [];
  const inner = {
    resize: (v: { width: number; height: number }, r: number) =>
      calls.push(`resize ${v.width}x${v.height}@${r}`),
    render: (frame: Frame) => calls.push(`render ${frame.layers.length}`),
  };
  const renderer = new HoldingRenderer(inner);
  const frame = (layers: number) =>
    ({ layers: Array.from({ length: layers }) }) as unknown as Frame;
  return { calls, renderer, frame };
}

describe("HoldingRenderer", () => {
  it("passes everything through when not holding", () => {
    const { calls, renderer, frame } = setup();
    renderer.render(frame(0), () => undefined);
    expect(calls).toEqual(["render 0"]);
  });

  it("drops frames without layers until the first one with layers", () => {
    const { calls, renderer, frame } = setup();
    renderer.hold();
    renderer.render(frame(0), () => undefined);
    renderer.render(frame(0), () => undefined);
    renderer.render(frame(1), () => undefined);
    renderer.render(frame(0), () => undefined);
    expect(calls).toEqual(["render 1", "render 0"]);
  });

  it("keeps holding through a resize to the same size", () => {
    const { calls, renderer, frame } = setup();
    renderer.resize({ width: 10, height: 20 }, 1);
    renderer.hold();
    renderer.resize({ width: 10, height: 20 }, 1);
    renderer.render(frame(0), () => undefined);
    expect(calls).toEqual(["resize 10x20@1", "resize 10x20@1"]);
  });

  it("stops holding when the size changes, as the canvas is cleared", () => {
    const { calls, renderer, frame } = setup();
    renderer.resize({ width: 10, height: 20 }, 1);
    renderer.hold();
    renderer.resize({ width: 10, height: 20 }, 2);
    renderer.render(frame(0), () => undefined);
    expect(calls.at(-1)).toBe("render 0");
  });

  it("says whether release stopped a hold", () => {
    const { renderer } = setup();
    expect(renderer.release()).toBe(false);
    renderer.hold();
    expect(renderer.release()).toBe(true);
    expect(renderer.release()).toBe(false);
  });

  it("stops holding on release", () => {
    const { calls, renderer, frame } = setup();
    renderer.hold();
    renderer.release();
    renderer.render(frame(0), () => undefined);
    expect(calls).toEqual(["render 0"]);
  });
});
