import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PreviewBar } from "./PreviewBar.js";

const support = vi.hoisted(() => ({ supported: true }));
vi.mock("./fullscreen.js", () => ({
  fullscreen: support,
  useFullscreenActive: () => false,
}));

const noop = () => {};

function render(props: Partial<Parameters<typeof PreviewBar>[0]> = {}) {
  return renderToStaticMarkup(
    <PreviewBar
      editing={false}
      editable
      maskOpacity={0.6}
      onMaskOpacity={noop}
      history={{ undo: 0, redo: 0 }}
      onHistory={noop}
      onEdit={noop}
      onDone={noop}
      onClose={noop}
      {...props}
    />,
  );
}

/** The names of the controls, and "|" for each separator, in page order. */
const layout = (html: string) =>
  [
    ...html.matchAll(
      /<(?:button|input)[^>]*aria-label="([^"]*)"|bar-separator/g,
    ),
  ].map((match) => match[1] ?? "|");

const button = (html: string, name: string) =>
  (html.match(/<button.*?<\/button>/g) ?? []).find((b) =>
    b.includes(`aria-label="${name}"`),
  );

describe("PreviewBar", () => {
  beforeEach(() => {
    support.supported = true;
  });

  it("has its buttons in order while playing", () => {
    expect(layout(render())).toEqual([
      "Edit shape",
      "|",
      "Enter fullscreen",
      "Close",
    ]);
  });

  it("has its controls in order while editing, without Close", () => {
    expect(layout(render({ editing: true }))).toEqual([
      "Mask opacity",
      "|",
      "Undo",
      "Redo",
      "|",
      "Enter fullscreen",
      "Done",
    ]);
  });

  it("keeps Edit shape in place, greyed out, with no shape to edit", () => {
    const html = render({ editable: false });
    expect(layout(html)).toEqual(layout(render()));
    expect(button(html, "Edit shape")).toContain('aria-disabled="true"');
    expect(button(render(), "Edit shape")).not.toContain("aria-disabled");
  });

  it("keeps Done when the cell being edited has no shape", () => {
    expect(layout(render({ editing: true, editable: false }))).toContain(
      "Done",
    );
  });

  it("leaves fullscreen out where the browser has none", () => {
    support.supported = false;
    expect(layout(render())).toEqual(["Edit shape", "|", "Close"]);
  });

  it("names each icon in a tooltip, with its keys", () => {
    const tooltips = (html: string) =>
      [...html.matchAll(/role="tooltip"[^>]*>(.*?)<\/span>/g)].map((match) =>
        (match[1] ?? "").replace(/<[^>]*>/g, " ").trim(),
      );
    expect(tooltips(render())).toEqual([
      "Edit shape",
      "Enter fullscreen F",
      "Close Esc",
    ]);
    expect(tooltips(render({ editing: true }))).toEqual([
      "Undo Ctrl/⌘+Z",
      "Redo Ctrl/⌘+Shift+Z or Ctrl+Y",
      "Enter fullscreen F",
      "Done Esc",
    ]);
  });

  it("offers undo and redo only when there is a step", () => {
    const html = render({ editing: true, history: { undo: 1, redo: 0 } });
    expect(button(html, "Undo")).not.toContain("aria-disabled");
    expect(button(html, "Redo")).toContain('aria-disabled="true"');
  });

  it("shows the mask's opacity as a percentage", () => {
    const html = render({ editing: true });
    expect(html).toContain('aria-valuetext="60%"');
    expect(html).toContain(">60%</output>");
  });
});
