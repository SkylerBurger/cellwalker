import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ZoomAnnouncer, ZoomButtons } from "./ZoomButtons.js";
import { NO_ZOOM } from "./zoom-controls-state.js";

function render(props: { percent?: number; canZoom?: boolean }) {
  return renderToStaticMarkup(<ZoomButtons {...NO_ZOOM} canZoom {...props} />);
}

/** The opening tag of every button, in order. */
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];
const nameOf = (button: string) => /aria-label="([^"]*)"/.exec(button)?.[1];
const names = ["Zoom out", "Zoom in", "Fit the view to the canvas"];

describe("ZoomButtons", () => {
  it("names its icon-only buttons and shows their shortcuts", () => {
    const html = render({});
    expect(buttons(html).map(nameOf)).toEqual(names);
    const keys = [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)];
    expect(keys.map((match) => match[1])).toEqual([
      "- (on the canvas)",
      "+ (on the canvas)",
      "0 (on the canvas)",
    ]);
  });

  it("shows the zoom level as text, between Zoom out and Zoom in", () => {
    const html = render({ percent: 125 });
    const text = html.replace(/<[^>]*>/g, "");
    expect(text).toMatch(/Zoom out.*Zoom level 125%.*Zoom in/);
  });

  it("makes its buttons unavailable when nothing can zoom", () => {
    const unavailable = buttons(render({ canZoom: false })).filter((button) =>
      button.includes('aria-disabled="true"'),
    );
    expect(unavailable.map(nameOf)).toEqual(names);
  });
});

describe("ZoomAnnouncer", () => {
  it("announces nothing before the zoom changes", () => {
    const html = renderToStaticMarkup(<ZoomAnnouncer percent={125} />);
    expect(html).toMatch(/role="status"[^>]*><\/span>/);
  });
});
