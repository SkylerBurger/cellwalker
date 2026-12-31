import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResizeHandle } from "./ResizeHandle.js";

const noop = () => {};

const render = (panel: "pages" | "side", width: number | null, open = true) =>
  renderToStaticMarkup(
    <ResizeHandle
      panel={panel}
      open={open}
      width={width}
      limits={{ min: 11, max: 28 }}
      remPx={16}
      measure={() => 16}
      onDrag={noop}
      onReset={noop}
      onCommit={noop}
    />,
  );

describe("ResizeHandle", () => {
  it("is a focusable separator that names and points at its panel", () => {
    const html = render("pages", 16);
    expect(html).toContain('role="separator"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-label="Views panel width"');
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

  it("is only for the pointer while the panel is collapsed", () => {
    const html = render("pages", 16, false);
    expect(html).toContain("resize-handle-collapsed");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('tabindex="-1"');
    expect(html).not.toContain("separator");
    expect(render("pages", 16)).not.toContain("resize-handle-collapsed");
  });
});
