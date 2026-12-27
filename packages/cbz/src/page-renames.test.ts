import { describe, expect, test } from "vitest";
import { planPageRenames } from "./page-renames.js";
import { comparePagePaths } from "./pages.js";

/** The names after renaming, in the order asked for. */
function namesFor(order: string[], reserved: string[] = []) {
  const renames = planPageRenames(order, reserved);
  const names = order.map((page) => renames.get(page) ?? page);
  expect([...names].sort(comparePagePaths)).toEqual(names);
  expect(new Set(names).size).toBe(names.length);
  return names;
}

describe("planPageRenames", () => {
  test("is empty when the order does not change", () => {
    expect(planPageRenames(["1.jpg", "2.jpg", "10.jpg"]).size).toBe(0);
    expect(planPageRenames([]).size).toBe(0);
  });

  test("reuses the names, and only between the old and new position", () => {
    const order = ["001.jpg", "004.jpg", "002.jpg", "003.jpg", "005.jpg"];
    expect([...planPageRenames(order)]).toEqual([
      ["004.jpg", "002.jpg"],
      ["002.jpg", "003.jpg"],
      ["003.jpg", "004.jpg"],
    ]);
  });

  test("keeps each page's own extension as written", () => {
    expect(namesFor(["p 2.PNG", "p 1.jpg", "p 10.webp"])).toEqual([
      "p 1.PNG",
      "p 2.jpg",
      "p 10.webp",
    ]);
  });

  test("moves a page between folders", () => {
    expect(namesFor(["v1.5/2/1.png", "v1.5/1/1.jpg"])).toEqual([
      "v1.5/1/1.png",
      "v1.5/2/1.jpg",
    ]);
  });

  test("numbers every page when reused names would clash", () => {
    expect(namesFor(["2.jpg", "1.jpg", "1.png"])).toEqual([
      "001.jpg",
      "002.jpg",
      "003.png",
    ]);
  });

  test("pads the numbers for long books", () => {
    const pages = Array.from({ length: 1000 }, (_, i) => `x${i}.jpg`);
    const names = namesFor(["x0.png", ...pages.toReversed()]);
    expect(names[0]).toBe("0001.png");
    expect(names.at(-1)).toBe("1001.jpg");
  });

  test("never uses a reserved name", () => {
    expect(namesFor(["2.jpg", "1.png"], ["1.jpg"])).toEqual([
      "001.jpg",
      "002.png",
    ]);
    expect(namesFor(["2.jpg", "1.png"], ["1.jpg", "002.png"])).toEqual([
      "page-1-001.jpg",
      "page-1-002.png",
    ]);
  });
});
