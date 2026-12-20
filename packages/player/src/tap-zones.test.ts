import { describe, expect, it } from "vitest";
import {
  DEFAULT_TAP_ZONES,
  tapActionAt,
  type TapAction,
  type TapZone,
} from "./tap-zones.js";

const zone = (
  x: number,
  y: number,
  w: number,
  h: number,
  action: TapAction,
): TapZone => ({ x, y, w, h, action });

/** Probe points on a 5 x 5 grid of cell centres, as rows of actions. */
function grid(
  zones: readonly TapZone[],
  direction: "ltr" | "rtl",
): (TapAction | null)[][] {
  const centres = [0.1, 0.3, 0.5, 0.7, 0.9];
  return centres.map((y) =>
    centres.map((x) => tapActionAt(zones, x, y, direction)),
  );
}

describe("default zones", () => {
  it("are plain JSON", () => {
    expect(JSON.parse(JSON.stringify(DEFAULT_TAP_ZONES))).toEqual(
      DEFAULT_TAP_ZONES,
    );
  });

  it("are previous, menu, next in a left-to-right book", () => {
    expect(tapActionAt(DEFAULT_TAP_ZONES, 0.1, 0.5, "ltr")).toBe("previous");
    expect(tapActionAt(DEFAULT_TAP_ZONES, 0.5, 0.5, "ltr")).toBe("menu");
    expect(tapActionAt(DEFAULT_TAP_ZONES, 0.9, 0.5, "ltr")).toBe("next");
  });

  it("flip in a right-to-left book", () => {
    expect(tapActionAt(DEFAULT_TAP_ZONES, 0.1, 0.5, "rtl")).toBe("next");
    expect(tapActionAt(DEFAULT_TAP_ZONES, 0.5, 0.5, "rtl")).toBe("menu");
    expect(tapActionAt(DEFAULT_TAP_ZONES, 0.9, 0.5, "rtl")).toBe("previous");
  });

  it("cover the edges and corners", () => {
    const at = (x: number, y: number) =>
      tapActionAt(DEFAULT_TAP_ZONES, x, y, "ltr");
    expect(at(0, 0)).toBe("previous");
    expect(at(1, 1)).toBe("next");
    expect(at(1, 0)).toBe("next");
    expect(at(0, 1)).toBe("previous");
  });

  it("give each border to exactly one zone", () => {
    const at = (x: number) => tapActionAt(DEFAULT_TAP_ZONES, x, 0.5, "ltr");
    expect(at(1 / 3)).toBe("menu");
    expect(at(2 / 3)).toBe("next");
    expect(at(1 / 3 - 1e-6)).toBe("previous");
  });

  it("have no gaps on a fine sweep", () => {
    for (let i = 0; i <= 1000; i += 1) {
      expect(
        tapActionAt(DEFAULT_TAP_ZONES, i / 1000, 0.5, "ltr"),
      ).not.toBeNull();
    }
  });
});

describe("tapActionAt", () => {
  it("returns null in no zone and for no zones", () => {
    expect(
      tapActionAt([zone(0, 0, 0.5, 0.5, "next")], 0.9, 0.9, "ltr"),
    ).toBeNull();
    expect(tapActionAt([], 0.5, 0.5, "ltr")).toBeNull();
  });

  it("returns null outside the element", () => {
    expect(tapActionAt(DEFAULT_TAP_ZONES, -0.1, 0.5, "ltr")).toBeNull();
    expect(tapActionAt(DEFAULT_TAP_ZONES, 1.1, 0.5, "ltr")).toBeNull();
  });

  it("lets the first matching zone win", () => {
    const zones = [zone(0, 0, 0.5, 1, "menu"), zone(0, 0, 1, 1, "next")];
    expect(tapActionAt(zones, 0.25, 0.5, "ltr")).toBe("menu");
    expect(tapActionAt(zones, 0.75, 0.5, "ltr")).toBe("next");
  });

  it("does not extend a zone that stops short of the edge", () => {
    expect(tapActionAt([zone(0, 0, 0.5, 1, "next")], 1, 0.5, "ltr")).toBeNull();
    expect(
      tapActionAt([zone(0, 0, 0.5, 1, "next")], 0.5, 0.5, "ltr"),
    ).toBeNull();
  });
});

describe("layouts", () => {
  const N = "next";
  const P = "previous";
  const M = "menu";

  it("two Ls, each built from two rects", () => {
    // Next runs along the top and right, previous along the bottom and left.
    const zones = [
      zone(0, 0, 1, 0.2, N),
      zone(0, 0.8, 1, 0.2, P),
      zone(0, 0, 0.3, 1, P),
      zone(0.7, 0, 0.3, 1, N),
      zone(0, 0, 1, 1, M),
    ];
    const ltr = grid(zones, "ltr");
    expect(ltr).toEqual([
      [N, N, N, N, N],
      [P, M, M, N, N],
      [P, M, M, N, N],
      [P, M, M, N, N],
      [P, P, P, P, P],
    ]);
    // Right-to-left mirrors the point: the Ls swap sides, rows stay put.
    expect(grid(zones, "rtl")).toEqual([
      [N, N, N, N, N],
      [N, N, M, M, P],
      [N, N, M, M, P],
      [N, N, M, M, P],
      [P, P, P, P, P],
    ]);
  });

  it("narrow centre", () => {
    const zones = [
      zone(0, 0, 0.45, 1, P),
      zone(0.45, 0, 0.1, 1, M),
      zone(0.55, 0, 0.45, 1, N),
    ];
    expect(grid(zones, "ltr")[0]).toEqual([P, P, M, N, N]);
    expect(grid(zones, "rtl")[0]).toEqual([N, N, M, P, P]);
    expect(tapActionAt(zones, 0.4, 0.5, "ltr")).toBe(P);
    expect(tapActionAt(zones, 0.45, 0.5, "ltr")).toBe(M);
    expect(tapActionAt(zones, 0.55, 0.5, "ltr")).toBe(N);
  });

  it("top and bottom", () => {
    const zones = [
      zone(0, 0, 1, 0.4, P),
      zone(0, 0.4, 1, 0.2, M),
      zone(0, 0.6, 1, 0.4, N),
    ];
    const expected = [
      [P, P, P, P, P],
      [P, P, P, P, P],
      [M, M, M, M, M],
      [N, N, N, N, N],
      [N, N, N, N, N],
    ];
    expect(grid(zones, "ltr")).toEqual(expected);
    // Mirroring the point leaves top/bottom layouts alone.
    expect(grid(zones, "rtl")).toEqual(expected);
  });
});
