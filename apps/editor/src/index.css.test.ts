import { describe, expect, it } from "vitest";
import { contrastRatio } from "./canvas/badge-style.js";
import css from "./index.css?raw";

/** The body of the first rule with this selector. */
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No rule for ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}

function find(pattern: RegExp, text: string): string {
  const found = pattern.exec(text)?.[1];
  if (found === undefined) throw new Error(`No match for ${pattern}`);
  return found;
}

/** `share` percent of `color` over `base`, both `#rrggbb`. */
function mix(color: string, share: number, base: string): string {
  const channel = (hex: string, i: number) =>
    parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mixed = [0, 1, 2].map((i) =>
    Math.round(
      (channel(color, i) * share + channel(base, i) * (100 - share)) / 100,
    ),
  );
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const BORDER_SHARE =
  /--control-border: color-mix\(in srgb, currentColor (\d+)%/;
const TINT = /color-mix\(in srgb, (#\w{6}) (\d+)%/;

const root = rule(":root");
const sepia = rule(':root[data-theme="sepia"]');

// Light and dark use the browser's Canvas and CanvasText; these are Chrome's.
const themes = [
  { theme: "light", surface: "#ffffff", text: "#000000", vars: root },
  { theme: "dark", surface: "#121212", text: "#ffffff", vars: root },
  {
    theme: "sepia",
    surface: find(/--surface: (#\w{6})/, sepia),
    text: find(/--text: (#\w{6})/, sepia),
    vars: sepia,
  },
];

describe("button borders", () => {
  it("use the color for controls", () => {
    expect(rule(".button")).toContain("var(--control-border)");
  });

  it.each(themes)(
    "have 3:1 contrast in $theme, on banners too",
    ({ surface, text, vars }) => {
      const share = Number(find(BORDER_SHARE, vars));
      const banners = [".banner-error", ".banner-notice"].map((selector) => {
        const [, color, tint] = TINT.exec(rule(selector))!;
        return mix(color!, Number(tint), surface);
      });
      for (const background of [surface, ...banners]) {
        const border = mix(text, share, background);
        expect(contrastRatio(border, background)).toBeGreaterThanOrEqual(3);
      }
    },
  );
});
