import { describe, expect, it } from "vitest";
import { tapActionAt } from "@cellwalker/player";
import {
  findPreset,
  TAP_ZONE_PRESETS,
  zonesOnScreen,
} from "./tap-zone-presets.js";

const actionAt = (id: string, x: number, y: number) =>
  tapActionAt(findPreset(id).zones, x, y, "ltr");

describe("TAP_ZONE_PRESETS", () => {
  it("has unique ids, thirds first", () => {
    const ids = TAP_ZONE_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("thirds");
  });

  it("covers the whole surface, with all three actions", () => {
    for (const preset of TAP_ZONE_PRESETS) {
      const seen = new Set<string>();
      for (let i = 0; i <= 20; i++) {
        for (let j = 0; j <= 20; j++) {
          const action = tapActionAt(preset.zones, i / 20, j / 20, "ltr");
          expect(action, `${preset.id} at ${i},${j}`).not.toBeNull();
          seen.add(action!);
        }
      }
      expect([...seen].sort(), preset.id).toEqual(["menu", "next", "previous"]);
    }
  });

  it("puts previous at the top left and next at the bottom right in the Ls", () => {
    expect(actionAt("two-ls", 0.1, 0.9)).toBe("previous");
    expect(actionAt("two-ls", 0.5, 0.1)).toBe("previous");
    expect(actionAt("two-ls", 0.9, 0.1)).toBe("next");
    expect(actionAt("two-ls", 0.5, 0.9)).toBe("next");
    expect(actionAt("two-ls", 0.5, 0.5)).toBe("menu");
  });

  it("makes the narrow centre narrower than a third", () => {
    expect(actionAt("narrow-centre", 0.35, 0.5)).toBe("previous");
    expect(actionAt("narrow-centre", 0.5, 0.5)).toBe("menu");
    expect(actionAt("narrow-centre", 0.65, 0.5)).toBe("next");
  });

  it("splits top and bottom without regard to the side", () => {
    expect(actionAt("top-bottom", 0.9, 0.1)).toBe("previous");
    expect(actionAt("top-bottom", 0.1, 0.5)).toBe("menu");
    expect(actionAt("top-bottom", 0.1, 0.9)).toBe("next");
  });
});

describe("findPreset", () => {
  it("falls back to the default for an unknown id", () => {
    expect(findPreset("nope").id).toBe("thirds");
  });
});

describe("zonesOnScreen", () => {
  const zones = findPreset("narrow-centre").zones;

  it("leaves a left-to-right layout as it is", () => {
    expect(zonesOnScreen(zones, "ltr")).toEqual(zones);
  });

  it("flips left and right for right-to-left, and not top and bottom", () => {
    const [previous] = zonesOnScreen(zones, "rtl");
    expect(previous!.x).toBeCloseTo(0.6);
    expect(previous!.w).toBe(0.4);
    expect(previous!.action).toBe("previous");
    const rows = zonesOnScreen(findPreset("top-bottom").zones, "rtl");
    expect(rows.map((z) => [z.x, z.y])).toEqual([
      [0, 0],
      [0, 1 / 3],
      [0, 2 / 3],
    ]);
  });

  it("matches what a tap does: the zone drawn under the finger is the one hit", () => {
    for (const preset of TAP_ZONE_PRESETS) {
      const drawn = zonesOnScreen(preset.zones, "rtl");
      for (const [x, y] of [
        [0.05, 0.5],
        [0.5, 0.05],
        [0.95, 0.5],
        [0.5, 0.95],
      ] as const) {
        const hit = tapActionAt(preset.zones, x, y, "rtl");
        const shown = drawn.find(
          (z) => x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h,
        );
        expect(shown?.action, `${preset.id} at ${x},${y}`).toBe(hit);
      }
    }
  });
});
