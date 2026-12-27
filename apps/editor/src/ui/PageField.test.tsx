import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageField } from "./PageField.js";

const render = (current: string, count: number, disabled = false) =>
  renderToStaticMarkup(
    <PageField
      current={current}
      count={count}
      disabled={disabled}
      onJump={() => ({ kind: "not-a-number" })}
      onLeave={() => {}}
    />,
  );
const inputOf = (html: string) => /<input[^>]*>/.exec(html)?.[0] ?? "";

describe("PageField", () => {
  it("shows the current pages and the page count", () => {
    const html = render("12–13", 240);
    expect(inputOf(html)).toContain('value="12–13"');
    expect(html).toContain("of 240");
  });

  it("is labelled, and shows its shortcut", () => {
    const html = render("1", 5);
    const id = /id="([^"]*)"/.exec(inputOf(html))?.[1];
    expect(html).toContain(`<label for="${id}">`);
    expect(html).toContain("Go to page");
    expect(html).toContain("<kbd>G</kbd>");
  });

  it("asks for a keyboard that can submit", () => {
    const input = inputOf(render("1", 5));
    expect(input).toMatch(/enterkeyhint="go"/i);
    // The iPhone's number pad has no Return key.
    expect(input).not.toMatch(/inputmode/i);
  });

  it("starts without an error", () => {
    const html = render("1", 5);
    expect(inputOf(html)).toContain('aria-invalid="false"');
    expect(html).not.toContain('role="alert"');
  });

  it("can be disabled", () => {
    expect(inputOf(render("1", 5, true))).toContain("disabled");
    expect(inputOf(render("1", 5))).not.toContain("disabled");
  });
});
