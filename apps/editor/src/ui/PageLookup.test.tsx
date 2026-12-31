import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageLookup } from "./PageLookup.js";

const html = renderToStaticMarkup(
  <PageLookup count={240} onLookup={() => ({ kind: "not-a-number" })} />,
);
const input = /<input[^>]*>/.exec(html)?.[0] ?? "";

describe("PageLookup", () => {
  it("is labelled, and says how many pages there are", () => {
    const id = /id="([^"]*)"/.exec(input)?.[1];
    expect(html).toContain(`<label for="${id}">Page number</label>`);
    expect(html).toContain("of 240");
  });

  it("asks for a keyboard that can submit", () => {
    expect(input).toMatch(/enterkeyhint="go"/i);
    // The iPhone's number pad has no Return key.
    expect(input).not.toMatch(/inputmode/i);
  });

  it("starts empty, without an error", () => {
    expect(input).toContain('value=""');
    expect(input).toContain('aria-invalid="false"');
    expect(html).not.toContain('role="alert"');
  });
});
