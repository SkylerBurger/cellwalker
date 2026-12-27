import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Tabs } from "./Tabs.js";

describe("Tabs", () => {
  const html = renderToStaticMarkup(
    <Tabs
      label="Side panel"
      tabs={[
        { id: "one", label: "One", content: "First content" },
        { id: "two", label: "Two", content: "Second content" },
      ]}
      selected="two"
      onSelect={() => {}}
    />,
  );
  const tabs = html.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];
  const panels = html.match(/<div[^>]*role="tabpanel"[^>]*>/g) ?? [];

  it("names the row of tabs", () => {
    const list = /<div[^>]*role="tablist"[^>]*>/.exec(html)?.[0];
    expect(list).toContain('aria-label="Side panel"');
  });

  it("marks the selected tab and makes it the only Tab-key stop", () => {
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toContain('aria-selected="false"');
    expect(tabs[0]).toContain('tabindex="-1"');
    expect(tabs[1]).toContain('aria-selected="true"');
    expect(tabs[1]).toContain('tabindex="0"');
  });

  it("connects each tab and its panel", () => {
    expect(panels).toHaveLength(2);
    tabs.forEach((tab, i) => {
      const id = / id="([^"]+)"/.exec(tab)?.[1];
      const controls = /aria-controls="([^"]+)"/.exec(tab)?.[1];
      expect(id).toBeTruthy();
      expect(controls).toBeTruthy();
      expect(panels[i]).toContain(` id="${controls}"`);
      expect(panels[i]).toContain(`aria-labelledby="${id}"`);
    });
  });

  it("shows only the selected panel's content", () => {
    expect(panels[0]).toContain('hidden=""');
    expect(panels[1]).not.toContain("hidden");
    expect(html).not.toContain("First content");
    expect(html).toContain("Second content");
  });
});
