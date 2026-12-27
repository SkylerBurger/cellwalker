import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ViewStepper } from "./ViewStepper.js";

const noop = () => {};

function render(selected: number, count: number) {
  const html = renderToStaticMarkup(
    <ViewStepper
      selected={selected}
      count={count}
      onPrevious={noop}
      onNext={noop}
    />,
  );
  const buttons = html.match(/<button[^>]*>/g) ?? [];
  const nameOf = (button: string) => /aria-label="([^"]*)"/.exec(button)?.[1];
  return {
    names: buttons.map(nameOf),
    unavailable: buttons
      .filter((button) => button.includes('aria-disabled="true"'))
      .map(nameOf),
    status: /role="status"[^>]*>([^<]*)</.exec(html)?.[1],
    keys: [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)].map((m) => m[1]),
  };
}

describe("ViewStepper", () => {
  it("names its buttons and shows their shortcuts", () => {
    const { names, keys } = render(1, 4);
    expect(names).toEqual(["Previous view", "Next view"]);
    expect(keys).toEqual(["PageUp", "PageDown"]);
  });

  it.each([
    ["the first view", 0, 4, "View 1 of 4", ["Previous view"]],
    ["a middle view", 1, 4, "View 2 of 4", []],
    ["the last view", 3, 4, "View 4 of 4", ["Next view"]],
    ["the only view", 0, 1, "View 1 of 1", ["Previous view", "Next view"]],
    ["no views", 0, 0, "No views", ["Previous view", "Next view"]],
  ])("at %s", (_, selected, count, status, unavailable) => {
    expect(render(selected, count)).toMatchObject({ status, unavailable });
  });
});
