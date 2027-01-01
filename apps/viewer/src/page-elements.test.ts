// @vitest-environment happy-dom
// Starts the viewer's real script on its real page, in a simulated browser. An
// element missing from index.html stops the script, and no comic can be opened.
import { afterEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";

/** The page's body, without the script tag that would load main.ts itself. */
const BODY = new RegExp("<body>([^]*)<script[^]*</body>").exec(html)![1]!;

/** Starts the viewer on a page. Returns the lookups that found nothing. */
async function startViewer(body: string): Promise<string[]> {
  document.body.innerHTML = body;
  const missing: string[] = [];

  const byId = document.getElementById.bind(document);
  vi.spyOn(document, "getElementById").mockImplementation((id) => {
    const found = byId(id);
    if (!found) missing.push(`#${id}`);
    return found;
  });
  const query = Element.prototype.querySelector;
  vi.spyOn(Element.prototype, "querySelector").mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    const found = query.call(this, selector) as Element | null;
    if (!found) missing.push(`${selector} in #${this.id}`);
    return found;
  });
  // happy-dom has no Option constructor.
  vi.stubGlobal("Option", function (text: string, value: string) {
    const option = document.createElement("option");
    option.text = text;
    option.value = value;
    return option;
  });

  vi.resetModules();
  try {
    await import("./main.js");
  } catch (error) {
    // A missing element says more than the error it led to.
    if (missing.length === 0) throw error;
  }
  return missing;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("index.html", () => {
  it("has every element the script looks up when it starts", async () => {
    expect(await startViewer(BODY)).toEqual([]);
  });

  // That the test above would notice.
  it.each([
    ['id="reading"', "#reading"],
    ['id="own-rtl"', "#own-rtl in #settings"],
    ['role="alert"', "[role=alert] in #page-jump"],
  ])("is reported when it lacks %s", async (attribute, lookup) => {
    expect(BODY).toContain(attribute);
    expect(await startViewer(BODY.replace(attribute, ""))).toContain(lookup);
  });
});
