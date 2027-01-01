// The guide's pictures. Each entry returns a PNG, which capture.mjs saves as
// site/guide/media/<name>.webp.
import { openEditor, openViewer, settle } from "./site.mjs";

const EDITOR = { viewport: { width: 1200, height: 751 } };
const selectCell = (page, number) =>
  page
    .locator(".cell-row-select")
    .nth(number - 1)
    .click();

/** The viewer at the sample's fourth cell, Icarus flying. */
async function openFourthCell(browser) {
  const page = await openViewer(browser);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("ArrowRight");
    await settle(page);
  }
  return page;
}

export const stills = {
  async "editor-overview"(browser) {
    const page = await openEditor(browser, {
      ...EDITOR,
      deviceScaleFactor: 1400 / 1200,
    });
    await selectCell(page, 2);
    await settle(page);
    return page.screenshot();
  },

  async "editor-polygon"(browser) {
    const page = await openEditor(browser, {
      ...EDITOR,
      deviceScaleFactor: 1.5,
    });
    await selectCell(page, 3);
    await settle(page);
    const corner = await page
      .locator('.canvas-svg [data-vertex="0"]')
      .first()
      .boundingBox();
    return page.screenshot({
      clip: { x: corner.x - 32, y: corner.y - 9, width: 320, height: 300 },
    });
  },

  async "editor-spread"(browser) {
    const page = await openEditor(browser, {
      ...EDITOR,
      deviceScaleFactor: 1400 / 1200,
    });
    await page.locator("#page-canvas").focus();
    await page.keyboard.press("PageUp");
    await page.getByRole("tab", { name: "View" }).click();
    await page.getByRole("button", { name: "Pair with next page" }).click();
    await page.mouse.move(600, 740);
    await settle(page);
    return page.screenshot();
  },

  async "viewer-guided"(browser) {
    const page = await openFourthCell(browser);
    return page.screenshot();
  },

  async "viewer-page"(browser) {
    const page = await openFourthCell(browser);
    await page.locator("#mode-button").click();
    await settle(page);
    return page.screenshot();
  },

  async "viewer-settings"(browser) {
    const page = await openFourthCell(browser);
    await page.locator("#settings-button").click();
    await page.locator("summary", { hasText: "Tap zones" }).click();
    await settle(page);
    return page.screenshot();
  },
};
