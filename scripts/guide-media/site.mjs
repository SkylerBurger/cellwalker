// Opens the built site in headless Chromium, without a server: requests for
// ORIGIN are answered from dist/site, and every other address is refused.
import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const SAMPLE = path.join(ROOT, "apps/viewer/public/sample.cbz");

// https, because the apps use browser features that need a secure address.
const ORIGIN = "https://guide-media.test";
const BASE = "/panelwalker/";
const SITE = path.join(ROOT, "dist/site");

export async function launch() {
  try {
    return await chromium.launch();
  } catch (error) {
    if (!/Executable doesn't exist/.test(String(error))) throw error;
    throw new Error(
      "Headless Chromium is missing. Install it with: pnpm exec playwright-core install --only-shell chromium",
      { cause: error },
    );
  }
}

/** A fresh page, with its own storage, showing `address` of the built site. */
export async function openPage(browser, address, options) {
  const context = await browser.newContext({
    ...options,
    locale: "en-US",
    serviceWorkers: "block",
  });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    let file = path.join(SITE, url.pathname.slice(BASE.length));
    if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
    try {
      await access(file);
    } catch {
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ path: file });
  });
  const page = await context.newPage();
  // An error in the app would otherwise end up in a picture unnoticed.
  page.on("pageerror", (error) => {
    process.exitCode = 1;
    console.error(`Error in ${address}:`, error);
  });
  await page.goto(ORIGIN + BASE + address);
  return page;
}

/** The editor with the sample comic open at its second page. */
export async function openEditor(browser, options) {
  const page = await openPage(browser, "editor/", {
    colorScheme: "light",
    ...options,
  });
  await page.locator("input[type=file]").first().setInputFiles(SAMPLE);
  await page.locator(".canvas-svg image").waitFor();
  await page.locator("#page-canvas").focus();
  await page.keyboard.press("PageDown");
  await page.getByRole("tab", { name: "Cells 6" }).waitFor();
  // The "Walkthrough found" message leaves by itself.
  await page.locator(".toast").waitFor({ state: "detached" });
  return page;
}

/** Lets animations and image decoding finish, with no focus ring in view. */
export async function settle(page, ms = 800) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(ms);
}
