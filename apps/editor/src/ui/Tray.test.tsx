import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Tray } from "./Tray.js";
import { NO_ZOOM } from "./zoom-controls-state.js";

// The app's own stores need a browser; fresh ones hold the same initial state.
vi.mock("../state/app-store.js", async () => {
  const { useStore } = await import("zustand");
  const { createEditorStore } = await import("../state/editor-store.js");
  const editorStore = createEditorStore({} as never);
  return {
    editorStore,
    useEditor: (selector: (s: unknown) => unknown) =>
      useStore(editorStore, selector),
  };
});
vi.mock("../state/app-preferences.js", async () => {
  const { useStore } = await import("zustand");
  const { createPreferencesStore } = await import("../state/preferences.js");
  const preferencesStore = createPreferencesStore(null);
  return {
    preferencesStore,
    usePreferences: (selector: (s: unknown) => unknown) =>
      useStore(preferencesStore, selector),
  };
});

// Node has no fullscreen, so the button would be left out.
vi.mock("./fullscreen.js", () => ({
  fullscreen: { supported: true, toggle: () => {} },
  useFullscreenActive: () => false,
}));

const render = (shown: boolean) =>
  renderToStaticMarkup(
    <Tray
      shown={shown}
      drawing={false}
      loading={false}
      selectedView={1}
      viewCount={4}
      zoom={NO_ZOOM}
    />,
  );

describe("Tray", () => {
  it("has its buttons in order, the view field between the arrows", () => {
    const names = [
      ...render(true).matchAll(/<input|<button[^>]*aria-label="([^"]*)"/g),
    ].map((match) => match[1] ?? "field");
    expect(names).toEqual([
      "Previous view",
      "field",
      "Next view",
      "Find a view",
      "Zoom out",
      "Zoom in",
      "Fit the view to the canvas",
      "Enter fullscreen",
      "Views panel",
      "Side panel",
    ]);
  });

  it("is hidden, not gone, while closed", () => {
    const opening = (html: string) => /^<div[^>]*>/.exec(html)?.[0];
    expect(opening(render(false))).toContain("hidden");
    expect(opening(render(true))).not.toContain("hidden");
  });
});
