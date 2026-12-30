import { describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import {
  THEME_KEY,
  applyTheme,
  loadTheme,
  saveTheme,
  styleSystemBars,
  type Theme,
  type ThemeDocument,
} from "./theme.js";

function fakeStorage(raw?: string): Storage {
  const data = new Map<string, string>();
  if (raw !== undefined) data.set(THEME_KEY, raw);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as Storage;
}

const fail = () => {
  throw new Error("blocked");
};
const blocked = { getItem: fail, setItem: fail } as unknown as Storage;

const themes: Theme[] = ["system", "light", "sepia", "dark"];

describe("theme store", () => {
  it.each(themes)("round-trips %s", (theme) => {
    const storage = fakeStorage();
    saveTheme(storage, theme);
    expect(loadTheme(storage)).toBe(theme);
  });

  it("gives dark when nothing usable is saved, or without storage", () => {
    expect(loadTheme(fakeStorage())).toBe("dark");
    expect(loadTheme(fakeStorage("blue"))).toBe("dark");
    expect(loadTheme(null)).toBe("dark");
    expect(() => saveTheme(null, "light")).not.toThrow();
  });

  it("swallows storage errors", () => {
    expect(loadTheme(blocked)).toBe("dark");
    expect(() => saveTheme(blocked, "light")).not.toThrow();
  });
});

function fakePage() {
  // As in index.html: dark.
  const dataset: Record<string, string | undefined> = { theme: "dark" };
  const metas = [{ media: "not all" }, { media: "not all" }, { media: "all" }];
  const doc: ThemeDocument = {
    documentElement: { dataset },
    querySelectorAll: () => metas,
  };
  const shown = () => [dataset.theme, ...metas.map((meta) => meta.media)];
  return { doc, shown };
}

const expected: Record<Theme, string[]> = {
  system: [
    "system",
    "(prefers-color-scheme: light)",
    "not all",
    "(prefers-color-scheme: dark)",
  ],
  light: ["light", "all", "not all", "not all"],
  sepia: ["sepia", "not all", "all", "not all"],
  dark: ["dark", "not all", "not all", "all"],
};

describe("applyTheme", () => {
  it("shows each theme after any other", () => {
    const page = fakePage();
    for (const theme of [...themes, ...themes.toReversed()]) {
      applyTheme(theme, page.doc);
      expect(page.shown()).toEqual(expected[theme]);
    }
  });
});

describe("styleSystemBars", () => {
  it.each([
    ["system", "DEFAULT"],
    ["light", "LIGHT"],
    ["sepia", "LIGHT"],
    ["dark", "DARK"],
  ] as const)("asks for the bars of %s", (theme, style) => {
    const setStyle = vi.fn(() => Promise.resolve());
    styleSystemBars(theme, {
      Capacitor: { Plugins: { SystemBars: { setStyle } } },
    });
    expect(setStyle.mock.calls).toEqual([[{ style }]]);
  });

  it("does nothing in a browser", () => {
    expect(() => styleSystemBars("light", {})).not.toThrow();
  });
});

/** Like localStorage, whose stored keys are its enumerable properties. */
function realStorage(items: Record<string, string>): Storage {
  const methods = {
    getItem: (key: string) => items[key] ?? null,
    setItem: (key: string, value: string) => void (items[key] = value),
    removeItem: (key: string) => void delete items[key],
  };
  for (const [name, value] of Object.entries(methods)) {
    Object.defineProperty(items, name, { value });
  }
  return items as unknown as Storage;
}

describe("index.html", () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;

  function run(storage: Storage) {
    const page = fakePage();
    new Function("document", "localStorage", script)(page.doc, storage);
    return page.shown();
  }

  it("starts out dark, without the script", () => {
    expect(html).toContain('<html lang="en" data-theme="dark">');
    const medias = [...html.matchAll(/name="theme-color"[^>]*media="(.*?)"/g)];
    expect(medias.map((match) => match[1])).toEqual([
      "not all",
      "not all",
      "all",
    ]);
  });

  it.each(themes)("shows a stored %s as applyTheme does", (theme) => {
    expect(run(fakeStorage(theme))).toEqual(expected[theme]);
  });

  it("renames what the viewer stored as cellwalker", () => {
    const storage = realStorage({
      "cellwalker-viewer:theme": "sepia",
      "cellwalker-viewer:reading": "old",
      "panelwalker-viewer:reading": "new",
      "cellwalker-viewer:pos:cellwalker": "position",
      "cellwalker-editor:preferences": "not the viewer's",
    });
    expect(run(storage)).toEqual(expected.sepia);
    expect({ ...storage }).toEqual({
      [THEME_KEY]: "sepia",
      "panelwalker-viewer:reading": "new",
      "panelwalker-viewer:pos:cellwalker": "position",
      "cellwalker-editor:preferences": "not the viewer's",
    });
  });

  it("keeps the later of two reading positions", () => {
    const at = (savedAt: number) =>
      JSON.stringify({ mode: "guided", index: savedAt, savedAt });
    const storage = realStorage({
      "cellwalker-viewer:pos:a": at(2),
      "panelwalker-viewer:pos:a": at(1),
      "cellwalker-viewer:pos:b": at(1),
      "panelwalker-viewer:pos:b": at(2),
      "cellwalker-viewer:pos:c": "damaged",
      "panelwalker-viewer:pos:c": at(1),
    });
    run(storage);
    expect({ ...storage }).toEqual({
      "panelwalker-viewer:pos:a": at(2),
      "panelwalker-viewer:pos:b": at(2),
      "panelwalker-viewer:pos:c": at(1),
    });
  });

  it("stays dark when nothing usable is stored", () => {
    expect(run(fakeStorage())).toEqual(expected.dark);
    expect(run(fakeStorage("blue"))).toEqual(expected.dark);
    expect(run(blocked)).toEqual(expected.dark);
  });
});
