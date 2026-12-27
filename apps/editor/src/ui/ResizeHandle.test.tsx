import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResizeHandle } from "./ResizeHandle.js";

const noop = () => {};

const render = (panel: "pages" | "side", width: number | null) =>
  renderToStaticMarkup(
    <ResizeHandle
      panel={panel}
      width={width}
      limits={{ min: 11, max: 28 }}
      remPx={16}
      measure={() => 16}
      onPreview={noop}
      onCommit={noop}
    />,
  );

describe("ResizeHandle", () => {
  it("is a focusable separator that names and points at its panel", () => {
    const html = render("pages", 16);
    expect(html).toContain('role="separator"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-label="Pages panel width"');
    expect(html).toContain('aria-controls="pages-panel"');
    expect(render("side", 16)).toContain('aria-controls="side-panel"');
  });

  it("gives its width and limits in pixels", () => {
    const html = render("pages", 16.51);
    expect(html).toContain('aria-valuemin="176"');
    expect(html).toContain('aria-valuemax="448"');
    expect(html).toContain('aria-valuenow="264"');
    expect(html).toContain('aria-valuetext="264 pixels"');
  });
});
