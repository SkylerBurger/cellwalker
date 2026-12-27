import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InsertPageDialog } from "./InsertPageDialog.js";

describe("InsertPageDialog", () => {
  const html = renderToStaticMarkup(
    <InsertPageDialog
      viewNumber={3}
      sizesFor={(side) => ({
        single: { width: side === "after" ? 600 : 1, height: 900 },
        wide: { width: 1200, height: 900 },
      })}
      onInsert={() => {}}
      onCancel={() => {}}
    />,
  );
  const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];

  it("starts with a white single page after the view", () => {
    const checked = radios.filter((radio) => radio.includes("checked"));
    expect(checked.map((r) => / value="(\w+)"/.exec(r)?.[1])).toEqual([
      "white",
      "after",
      "single",
    ]);
    expect(checked[0]).toContain("data-autofocus");
  });

  it("names the view and shows both sizes for that side", () => {
    const text = html.replace(/<!-- -->|<[^>]+>/g, "");
    expect(text).toContain("Before view 3");
    expect(text).toContain("Single page 600 × 900 pixels");
    expect(text).toContain("Wide page 1200 × 900 pixels");
  });
});
