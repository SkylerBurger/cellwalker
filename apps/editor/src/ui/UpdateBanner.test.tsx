import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UpdateBanner } from "./UpdateBanner.js";

const noop = () => {};
const render = (bookOpen: boolean, unsaved: boolean) =>
  renderToStaticMarkup(
    <UpdateBanner
      bookOpen={bookOpen}
      unsaved={unsaved}
      onUpdate={noop}
      onLater={noop}
    />,
  );

describe("UpdateBanner", () => {
  it("offers the update when nothing is open", () => {
    const html = render(false, false);
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("closes this book");
  });

  it("warns that updating closes the open book", () => {
    expect(render(true, false)).toContain("Updating closes this book");
  });

  it("turns Update off and says why while work is unsaved", () => {
    const html = render(true, true);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Update/);
    expect(html).toContain("Save your changes to update");
  });
});
