import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SaveButton } from "./SaveButton.js";

const render = (
  props: { saving?: boolean; edited?: boolean; hasSaveWindow?: boolean } = {},
) =>
  renderToStaticMarkup(
    <SaveButton
      saving={false}
      edited={false}
      hasSaveWindow={false}
      onSave={() => {}}
      {...props}
    />,
  );

describe("SaveButton", () => {
  it("shows and says that there are unsaved changes", () => {
    const html = render({ edited: true });
    expect(html).toContain("unsaved-dot");
    expect(html).toContain('aria-label="Save, unsaved changes"');
  });

  it("has no dot once everything is saved", () => {
    const html = render();
    expect(html).not.toContain("unsaved-dot");
    expect(html).toContain('aria-label="Save"');
  });

  it("only says that it downloads when it does", () => {
    expect(render()).toContain("downloads the CBZ");
    expect(render({ hasSaveWindow: true })).not.toContain("downloads");
  });

  it("is busy and unavailable while saving", () => {
    const html = render({ saving: true, edited: true });
    expect(html).toContain('aria-label="Saving…"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("icon-spin");
    expect(html).not.toContain("unsaved-dot");
  });
});
