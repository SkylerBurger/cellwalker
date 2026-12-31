import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MainRow } from "./ButtonBar.js";

// The app's own stores need a browser; fresh ones hold the same initial state.
vi.mock("../state/app-store.js", async () => {
  const { useStore } = await import("zustand");
  const { createEditorStore } = await import("../state/editor-store.js");
  const editorStore = createEditorStore({} as never);
  return {
    editorStore,
    requestImport: () => {},
    requestOpen: () => {},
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

// Preview's overlay sets up fullscreen as it loads.
vi.mock("./fullscreen.js", () => ({
  fullscreen: { supported: false },
  useFullscreenActive: () => false,
}));

const noop = () => {};

function render(props: { trayShown?: boolean; drawing?: boolean }) {
  const html = renderToStaticMarkup(
    <MainRow
      tool="select"
      onTool={noop}
      toolsUnavailable={false}
      saving={false}
      edited={false}
      hasSaveWindow={false}
      onSave={noop}
      trayShown={false}
      drawing={false}
      onMore={noop}
      {...props}
    />,
  );
  // The menu's own items are not on the bar.
  return (html.match(/<button.*?<\/button>/g) ?? []).filter(
    (button) => !button.includes('role="menuitem"'),
  );
}

const nameOf = (button: string) =>
  /aria-label="([^"]*)"/.exec(button)?.[1] ?? button.replace(/<[^>]*>/g, "");
const more = (buttons: string[]) => buttons[buttons.length - 1] ?? "";

describe("MainRow", () => {
  it("has its buttons in order", () => {
    expect(render({}).map(nameOf)).toEqual([
      "Menu",
      "Undo",
      "Redo",
      "Select",
      "Box",
      "Polygon",
      "Preview",
      "Save",
      "More buttons",
    ]);
  });

  it("says whether the tray is shown, and which element it is", () => {
    expect(more(render({}))).toContain('aria-expanded="false"');
    expect(more(render({ trayShown: true }))).toContain('aria-expanded="true"');
    expect(more(render({}))).toContain('aria-controls="button-tray"');
  });

  it("makes More buttons unavailable while drawing", () => {
    expect(more(render({ drawing: true }))).toContain('aria-disabled="true"');
    expect(more(render({}))).not.toContain("aria-disabled");
  });
});
