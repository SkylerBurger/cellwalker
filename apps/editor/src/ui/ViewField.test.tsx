import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ViewField, ViewStatus } from "./ViewField.js";

const noop = () => {};

const render = (selected: number, count: number, disabled = false) =>
  renderToStaticMarkup(
    <ViewField
      selected={selected}
      count={count}
      disabled={disabled}
      onPrevious={noop}
      onNext={noop}
      onGo={noop}
      onLeave={noop}
    />,
  );
const inputOf = (html: string) => /<input[^>]*>/.exec(html)?.[0] ?? "";
const statusOf = (selected: number, count: number) =>
  /role="status"[^>]*>([^<]*)</.exec(
    renderToStaticMarkup(<ViewStatus selected={selected} count={count} />),
  )?.[1];
const buttonsOf = (html: string) => html.match(/<button[^>]*>/g) ?? [];
const nameOf = (button: string) => /aria-label="([^"]*)"/.exec(button)?.[1];
const unavailableOf = (html: string) =>
  buttonsOf(html)
    .filter((button) => button.includes('aria-disabled="true"'))
    .map(nameOf);

describe("ViewField", () => {
  it("shows the selected view and the view count", () => {
    const html = render(6, 130);
    expect(inputOf(html)).toContain('value="7"');
    expect(html).toContain("of 130");
  });

  it("names its controls and shows their shortcuts", () => {
    const html = render(1, 4);
    expect(buttonsOf(html).map(nameOf)).toEqual(["Previous view", "Next view"]);
    const id = /id="([^"]*)"/.exec(inputOf(html))?.[1];
    expect(html).toContain(`<label for="${id}">`);
    expect(html).toContain("Go to view");
    const keys = [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)];
    expect(keys.map((m) => m[1])).toEqual(["PageUp", "G", "PageDown"]);
  });

  it.each([
    ["the first view", 0, 4, "View 1 of 4", ["Previous view"]],
    ["a middle view", 1, 4, "View 2 of 4", []],
    ["the last view", 3, 4, "View 4 of 4", ["Next view"]],
    ["the only view", 0, 1, "View 1 of 1", ["Previous view", "Next view"]],
    ["no views", 0, 0, "No views", ["Previous view", "Next view"]],
  ])("at %s", (_, selected, count, status, unavailable) => {
    const html = render(selected, count);
    expect(statusOf(selected, count)).toBe(status);
    expect(unavailableOf(html)).toEqual(unavailable);
  });

  it("has no field without views", () => {
    expect(inputOf(render(0, 0))).toBe("");
  });

  it("asks for a keyboard that can submit", () => {
    const input = inputOf(render(0, 5));
    expect(input).toMatch(/enterkeyhint="go"/i);
    // The iPhone's number pad has no Return key.
    expect(input).not.toMatch(/inputmode/i);
  });

  it("starts without an error", () => {
    const html = render(0, 5);
    expect(inputOf(html)).toContain('aria-invalid="false"');
    expect(html).not.toContain('role="alert"');
  });

  it("can be disabled", () => {
    const html = render(1, 5, true);
    expect(inputOf(html)).toContain("disabled");
    expect(unavailableOf(html)).toEqual(["Previous view", "Next view"]);
    expect(inputOf(render(1, 5))).not.toContain("disabled");
  });
});
