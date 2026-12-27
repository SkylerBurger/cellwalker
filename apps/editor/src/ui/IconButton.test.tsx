import { Undo2 } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IconButton, TooltipButton } from "./IconButton.js";

describe("IconButton", () => {
  it("has a name, a hidden icon and a tooltip with the shortcut", () => {
    const html = renderToStaticMarkup(
      <IconButton label="Undo" icon={Undo2} shortcut="undo" />,
    );
    expect(html).toContain('aria-label="Undo"');
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toMatch(/role="tooltip"[^>]*>Undo<kbd[^>]*>Ctrl\/⌘\+Z<\/kbd>/);
  });

  it("describes the button by its shortcut keys", () => {
    const html = renderToStaticMarkup(
      <IconButton label="Undo" icon={Undo2} shortcut="undo" />,
    );
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<kbd id="${id}">`);
  });

  it("has no description without a shortcut", () => {
    const html = renderToStaticMarkup(<IconButton label="Undo" icon={Undo2} />);
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("<kbd");
  });

  it("stays focusable when unavailable", () => {
    const html = renderToStaticMarkup(
      <IconButton label="Undo" icon={Undo2} unavailable />,
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/\sdisabled/);
  });
});

describe("TooltipButton", () => {
  it("is named by its visible text", () => {
    const html = renderToStaticMarkup(
      <TooltipButton tooltip="Box" shortcut="tool-box">
        Box
      </TooltipButton>,
    );
    expect(html).not.toContain("aria-label");
    expect(html).not.toContain("aria-disabled");
    expect(html).toMatch(/<button[^>]*>Box<\/button>/);
  });
});
