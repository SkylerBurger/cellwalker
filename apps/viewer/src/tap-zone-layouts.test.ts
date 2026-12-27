import { describe, expect, it } from "vitest";
import { tapActionAt } from "@cellwalker/player";
import {
  DEFAULT_SETTINGS,
  findPreset,
  layoutFor,
  layoutZones,
  MAX_MENU_SIZE,
  MIN_MENU_SIZE,
  presetLayout,
  TAP_ZONE_PRESETS,
  withLayout,
  zonesOnScreen,
} from "./tap-zone-layouts.js";

const presetZones = (id: string) => layoutZones(presetLayout(id));
const actionAt = (id: string, x: number, y: number) =>
  tapActionAt(presetZones(id), x, y, "ltr");

describe("TAP_ZONE_PRESETS", () => {
  it("has unique ids, thirds first", () => {
    const ids = TAP_ZONE_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("thirds");
  });

  it("covers the whole surface, with all three actions, at every size", () => {
    for (const { id, size: own } of TAP_ZONE_PRESETS) {
      for (const size of [MIN_MENU_SIZE, own, MAX_MENU_SIZE]) {
        const zones = layoutZones({ preset: id, size });
        const seen = new Set<string>();
        for (let i = 0; i <= 20; i++) {
          for (let j = 0; j <= 20; j++) {
            const action = tapActionAt(zones, i / 20, j / 20, "ltr");
            expect(action, `${id} ${size} at ${i},${j}`).not.toBeNull();
            seen.add(action!);
          }
        }
        expect([...seen].sort(), `${id} ${size}`).toEqual([
          "menu",
          "next",
          "previous",
        ]);
      }
    }
  });

  it("has sizes the slider can show", () => {
    for (const { size } of TAP_ZONE_PRESETS) {
      expect(size).toBeGreaterThanOrEqual(MIN_MENU_SIZE);
      expect(size).toBeLessThanOrEqual(MAX_MENU_SIZE);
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

describe("layoutZones", () => {
  it("sizes the menu, and shares the rest evenly", () => {
    const [previous, menu, next] = layoutZones({ preset: "thirds", size: 50 });
    expect(previous).toMatchObject({ x: 0, w: 0.25 });
    expect(menu).toMatchObject({ x: 0.25, w: 0.5 });
    expect(next).toMatchObject({ x: 0.75, w: 0.25 });
  });
});

describe("layoutFor", () => {
  const ltr = presetLayout("two-ls");
  const rtl = presetLayout("top-bottom");

  it("uses the one layout for both directions unless there are two", () => {
    expect(layoutFor({ ltr, rtl: null }, "ltr")).toBe(ltr);
    expect(layoutFor({ ltr, rtl: null }, "rtl")).toBe(ltr);
    expect(layoutFor({ ltr, rtl }, "ltr")).toBe(ltr);
    expect(layoutFor({ ltr, rtl }, "rtl")).toBe(rtl);
  });

  it("is thirds by default", () => {
    expect(layoutFor(DEFAULT_SETTINGS, "rtl").preset).toBe("thirds");
  });
});

describe("withLayout", () => {
  it("changes one direction and leaves the old settings alone", () => {
    const old = { ltr: presetLayout("thirds"), rtl: null };
    const layout = presetLayout("two-ls");
    expect(withLayout(old, "ltr", layout)).toEqual({ ltr: layout, rtl: null });
    expect(withLayout(old, "rtl", layout)).toEqual({ ...old, rtl: layout });
    expect(old).toEqual({ ltr: presetLayout("thirds"), rtl: null });
  });
});

describe("zonesOnScreen", () => {
  const zones = presetZones("narrow-centre");

  it("leaves a left-to-right layout as it is", () => {
    expect(zonesOnScreen(zones, "ltr")).toEqual(zones);
  });

  it("flips left and right for right-to-left, and not top and bottom", () => {
    const [previous] = zonesOnScreen(zones, "rtl");
    expect(previous!.x).toBeCloseTo(0.6);
    expect(previous!.w).toBe(0.4);
    expect(previous!.action).toBe("previous");
    const rows = zonesOnScreen(presetZones("top-bottom"), "rtl");
    expect(rows).toEqual(presetZones("top-bottom"));
  });

  it("matches what a tap does: the zone drawn under the finger is the one hit", () => {
    for (const preset of TAP_ZONE_PRESETS) {
      const drawn = zonesOnScreen(presetZones(preset.id), "rtl");
      for (const [x, y] of [
        [0.05, 0.5],
        [0.5, 0.05],
        [0.95, 0.5],
        [0.5, 0.95],
      ] as const) {
        const hit = tapActionAt(presetZones(preset.id), x, y, "rtl");
        const shown = drawn.find(
          (z) => x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h,
        );
        expect(shown?.action, `${preset.id} at ${x},${y}`).toBe(hit);
      }
    }
  });
});
