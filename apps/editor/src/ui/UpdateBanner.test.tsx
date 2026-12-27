import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UpdateBlocker } from "../update/update-blocker.js";
import { UpdateBanner } from "./UpdateBanner.js";

const noop = () => {};
const render = (bookOpen: boolean, blocker: UpdateBlocker | null) =>
  renderToStaticMarkup(
    <UpdateBanner
      bookOpen={bookOpen}
      blocker={blocker}
      onUpdate={noop}
      onLater={noop}
    />,
  );

describe("UpdateBanner", () => {
  it("offers the update when nothing is open", () => {
    const html = render(false, null);
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("closes this book");
  });

  it("warns that updating closes the open book", () => {
    expect(render(true, null)).toContain("Updating closes this book");
  });

  it("turns Update off and says why while work is unsaved", () => {
    const html = render(true, "unsaved");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Update/);
    expect(html).toContain("Save your changes to update");
  });

  it("turns Update off and says why while a shape is being drawn", () => {
    const html = render(true, "drawing");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Update/);
    expect(html).toContain("Finish or cancel the shape");
  });
});
