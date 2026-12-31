import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Tool } from "../state/editor-store.js";
import { ToolButtons } from "./ToolButtons.js";

const noop = () => {};

function render(tool: Tool, unavailable = false) {
  const html = renderToStaticMarkup(
    <ToolButtons tool={tool} onTool={noop} unavailable={unavailable} />,
  );
  return { html, buttons: html.match(/<button[^>]*>/g) ?? [] };
}

const nameOf = (button: string) => /aria-label="([^"]*)"/.exec(button)?.[1];

describe("ToolButtons", () => {
  it("names the tools and shows their shortcuts", () => {
    const { html, buttons } = render("select");
    expect(buttons.map(nameOf)).toEqual(["Select", "Box", "Polygon"]);
    const keys = [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)];
    expect(keys.map((match) => match[1])).toEqual(["V", "B", "P"]);
  });

  it("marks only the active tool as pressed", () => {
    const pressed = render("box").buttons.filter((button) =>
      button.includes('aria-pressed="true"'),
    );
    expect(pressed.map(nameOf)).toEqual(["Box"]);
  });

  it("can grey out every tool", () => {
    const { buttons } = render("box", true);
    expect(
      buttons.filter((button) => button.includes('aria-disabled="true"')),
    ).toHaveLength(3);
  });
});
