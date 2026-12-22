import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  type BadgePreferences,
} from "../state/preferences.js";
import {
  badgeFootprint,
  badgeStyle,
  badgeTextColor,
  contrastRatio,
} from "./badge-style.js";

const prefs = (changes: Partial<BadgePreferences> = {}): BadgePreferences => ({
  ...DEFAULT_PREFERENCES.badges,
  ...changes,
});

describe("badgeTextColor", () => {
  it.each([
    ["#000000", "#ffffff"],
    ["#ffffff", "#000000"],
    ["#808080", "#000000"],
    ["#0000ff", "#ffffff"],
  ])("on %s is %s", (fill, text) => {
    expect(badgeTextColor(fill)).toBe(text);
  });

  it("reaches 4.5:1 across the RGB cube", () => {
    const steps = Array.from({ length: 18 }, (_, i) =>
      (i * 15).toString(16).padStart(2, "0"),
    );
    let worst = Infinity;
    for (const r of steps) {
      for (const g of steps) {
        for (const b of steps) {
          const fill = `#${r}${g}${b}`;
          worst = Math.min(worst, contrastRatio(fill, badgeTextColor(fill)));
        }
      }
    }
    expect(worst).toBeGreaterThanOrEqual(4.5);
  });
});

describe("badgeStyle", () => {
  const normal = {
    radius: 9,
    textSize: 11,
    fill: "rgb(0 0 0 / 0.8)",
    textColor: "#ffffff",
    ringColor: "rgb(255 255 255 / 0.9)",
    ringWidth: 1.5,
    edge: null,
  };
  const selected = { ...normal, fill: "var(--accent)" };

  it("draws the default preferences as before", () => {
    expect(badgeStyle(prefs(), false)).toEqual(normal);
    expect(badgeStyle(prefs(), true)).toEqual(selected);
    expect(badgeFootprint(prefs())).toBe(22);
  });

  it("scales the disc and text with the size", () => {
    expect(badgeStyle(prefs({ size: "medium" }), false)).toMatchObject({
      radius: 12,
      textSize: 15,
    });
    expect(badgeStyle(prefs({ size: "large" }), true)).toMatchObject({
      radius: 16,
      textSize: 20,
    });
  });

  it("lets high contrast override custom colors", () => {
    const p = prefs({
      highContrast: true,
      normalColor: "#ff0000",
      selectedColor: "#00ff00",
    });
    expect(badgeStyle(p, false)).toMatchObject({
      fill: "#000000",
      textColor: "#ffffff",
      ringColor: "#ffffff",
      ringWidth: 3,
      edge: null,
    });
    expect(badgeStyle(p, true)).toMatchObject({
      fill: "#ffffff",
      textColor: "#000000",
      ringColor: "#000000",
      ringWidth: 3,
      edge: null,
    });
  });

  it("applies each custom color on its own", () => {
    const custom = {
      ...normal,
      fill: "#ffff00",
      textColor: "#000000",
      edge: { color: "rgb(0 0 0 / 0.8)", width: 1 },
    };
    const onlyNormal = prefs({ normalColor: "#ffff00" });
    expect(badgeStyle(onlyNormal, false)).toEqual(custom);
    expect(badgeStyle(onlyNormal, true)).toEqual(selected);
    const onlySelected = prefs({ selectedColor: "#ffff00" });
    expect(badgeStyle(onlySelected, false)).toEqual(normal);
    expect(badgeStyle(onlySelected, true)).toEqual(custom);
  });
});

describe("badgeFootprint", () => {
  it.each([
    ["small", 22, 24, 23.5],
    ["medium", 28, 30, 29.5],
    ["large", 36, 38, 37.5],
  ] as const)("%s", (size, plain, custom, contrast) => {
    expect(badgeFootprint(prefs({ size }))).toBe(plain);
    expect(badgeFootprint(prefs({ size, normalColor: "#123456" }))).toBe(
      custom,
    );
    expect(badgeFootprint(prefs({ size, highContrast: true }))).toBe(contrast);
  });
});
