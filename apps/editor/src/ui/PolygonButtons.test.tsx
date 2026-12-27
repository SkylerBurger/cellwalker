import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PolygonButtons } from "./PolygonButtons.js";

const noop = () => {};

function render(canClose: boolean, unavailable = false) {
  const html = renderToStaticMarkup(
    <PolygonButtons
      draft={{ canClose, undoPoint: noop, close: noop, cancel: noop }}
      unavailable={unavailable}
      onReturnFocus={noop}
    />,
  );
  const buttons = html.match(/<button.*?<\/button>/g) ?? [];
  const textOf = (button: string) => button.replace(/<[^>]*>/g, "");
  return {
    names: buttons.map(textOf),
    unavailable: buttons
      .filter((button) => button.includes('aria-disabled="true"'))
      .map(textOf),
    keys: [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)].map((m) => m[1]),
  };
}

describe("PolygonButtons", () => {
  it("labels its buttons and shows their shortcuts", () => {
    const { names, keys } = render(true);
    expect(names).toEqual(["Undo last point", "Close shape", "Cancel"]);
    expect(keys).toEqual(["Backspace", "Enter", "Esc"]);
  });

  it("only offers Close shape once the shape can close", () => {
    expect(render(false).unavailable).toEqual(["Close shape"]);
    expect(render(true).unavailable).toEqual([]);
  });

  it("can grey out every button", () => {
    const { names, unavailable } = render(true, true);
    expect(unavailable).toEqual(names);
  });
});
