import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Tool } from "../state/editor-store.js";
import { ToolRail } from "./ToolRail.js";

const noop = () => {};

function render(props: { tool?: Tool; percent?: number; canZoom?: boolean }) {
  return renderToStaticMarkup(
    <ToolRail
      tool="select"
      percent={100}
      canZoom
      onTool={noop}
      onZoomIn={noop}
      onZoomOut={noop}
      onFit={noop}
      {...props}
    />,
  );
}

/** The opening tag of every button, in order. */
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];
const nameOf = (button: string) => /aria-label="([^"]*)"/.exec(button)?.[1];

describe("ToolRail", () => {
  it("names its icon-only buttons, tools first and then zoom", () => {
    expect(buttons(render({})).map(nameOf)).toEqual([
      "Select",
      "Box",
      "Polygon",
      "Zoom in",
      "Zoom out",
      "Fit the view to the canvas",
    ]);
  });

  it("shows each button's shortcut in its tooltip", () => {
    const keys = [...render({}).matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)];
    expect(keys.map((match) => match[1])).toEqual([
      "V",
      "B",
      "P",
      "+ (on the canvas)",
      "- (on the canvas)",
      "0 (on the canvas)",
    ]);
  });

  it("marks only the active tool as pressed", () => {
    const pressed = buttons(render({ tool: "box" })).filter((button) =>
      button.includes('aria-pressed="true"'),
    );
    expect(pressed.map(nameOf)).toEqual(["Box"]);
  });

  it("shows the zoom level as text, between Zoom in and Zoom out", () => {
    const html = render({ percent: 125 });
    const text = html.replace(/<[^>]*>/g, "");
    expect(text).toMatch(/Zoom in.*Zoom level 125%.*Zoom out/);
  });

  it("announces nothing before the zoom changes", () => {
    expect(render({ percent: 125 })).toMatch(/role="status"[^>]*><\/span>/);
  });

  it("makes only the zoom buttons unavailable when nothing can zoom", () => {
    const unavailable = buttons(render({ canZoom: false })).filter((button) =>
      button.includes('aria-disabled="true"'),
    );
    expect(unavailable.map(nameOf)).toEqual([
      "Zoom in",
      "Zoom out",
      "Fit the view to the canvas",
    ]);
  });
});
