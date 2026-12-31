import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BadgePreferences } from "../state/preferences.js";
import { BadgeSample } from "./BadgeSample.js";

const render = (over: Partial<BadgePreferences> = {}) =>
  renderToStaticMarkup(
    <BadgeSample
      preferences={{
        visible: true,
        size: "medium",
        highContrast: false,
        normalColor: null,
        selectedColor: null,
        ...over,
      }}
    />,
  );

describe("BadgeSample", () => {
  it("shows a badge on each cell, with the colors picked", () => {
    const html = render({ normalColor: "#ffe08a", selectedColor: "#c2185b" });
    expect(html.match(/<text/g)).toHaveLength(2);
    expect(html).toContain("fill:#ffe08a");
    expect(html).toContain("fill:#c2185b");
  });

  it("follows the size", () => {
    expect(render({ size: "small" })).toContain('r="9"');
    expect(render({ size: "large" })).toContain('r="16"');
  });

  it("keeps the cells when badges are hidden", () => {
    const html = render({ visible: false });
    expect(html).not.toContain("<text");
    expect(html.match(/cell-line/g)).toHaveLength(2);
  });
});
