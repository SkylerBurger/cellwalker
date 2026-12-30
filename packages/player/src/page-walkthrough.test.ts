import { describe, expect, it } from "vitest";
import { parseWalkthrough } from "@panelwalker/format";
import { buildPageWalkthrough, buildSteps } from "./index.js";

const pages = [
  { file: "p1.jpg", width: 1000, height: 2000 },
  { file: "p2.jpg", width: 1600, height: 1200 },
  { file: "p3.jpg", width: 900, height: 900 },
];

describe("buildPageWalkthrough", () => {
  it("makes one full step per page, in order", () => {
    const steps = buildSteps(buildPageWalkthrough(pages));
    expect(steps.map((s) => s.kind)).toEqual(["full", "full", "full"]);
    expect(steps.map((s) => s.view.files)).toEqual([
      ["p1.jpg"],
      ["p2.jpg"],
      ["p3.jpg"],
    ]);
    expect(steps.map((s) => s.view.viewIndex)).toEqual([0, 1, 2]);
  });

  it("fits each step to the page's aspect ratio", () => {
    const steps = buildSteps(buildPageWalkthrough(pages));
    steps.forEach((step, i) => {
      const { width, height } = pages[i]!;
      expect(step.bounds).toEqual({ x: 0, y: 0, w: width / height, h: 1 });
    });
  });

  it("carries options over", () => {
    const w = buildPageWalkthrough(pages, {
      readingDirection: "rtl",
      background: "#112233",
      transitionMs: 150,
    });
    expect(w.readingDirection).toBe("rtl");
    expect(w.defaults).toEqual({ background: "#112233", transitionMs: 150 });
    const [step] = buildSteps(w);
    expect(step!.background).toBe("#112233");
    expect(step!.transitionMs).toBe(150);
  });

  it("omits options that are not given", () => {
    const w = buildPageWalkthrough(pages);
    expect("readingDirection" in w).toBe(false);
    expect("defaults" in w).toBe(false);
    const partial = buildPageWalkthrough(pages, { transitionMs: 0 });
    expect(partial.defaults).toEqual({ transitionMs: 0 });
    const [step] = buildSteps(w);
    expect(step!.background).toBe("#000000");
    expect(step!.transitionMs).toBe(400);
  });

  it("is accepted by parseWalkthrough", () => {
    const w = buildPageWalkthrough(pages, {
      readingDirection: "rtl",
      background: "#ffffff",
      transitionMs: 200,
    });
    const result = parseWalkthrough(JSON.parse(JSON.stringify(w)));
    expect(result.ok).toBe(true);
  });

  it("gives no steps for an empty list", () => {
    const w = buildPageWalkthrough([]);
    expect(w.views).toEqual([]);
    expect(buildSteps(w)).toEqual([]);
  });

  it("does not mutate its input", () => {
    const input = pages.map((p) => ({ ...p }));
    const snapshot = structuredClone(input);
    const w = buildPageWalkthrough(input, { readingDirection: "rtl" });
    expect(input).toEqual(snapshot);
    expect(w.pages[0]).not.toBe(input[0]);
  });

  it("keeps page order for right-to-left", () => {
    const steps = buildSteps(
      buildPageWalkthrough(pages, { readingDirection: "rtl" }),
    );
    expect(steps.map((s) => s.view.files[0])).toEqual([
      "p1.jpg",
      "p2.jpg",
      "p3.jpg",
    ]);
  });
});
