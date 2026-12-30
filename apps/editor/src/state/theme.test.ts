import { describe, expect, it } from "vitest";
import html from "../../index.html?raw";
import { PREFERENCES_KEY, type Theme } from "./preferences.js";
import { applyTheme, type ThemeDocument } from "./theme.js";

const LIGHT = "(prefers-color-scheme: light)";
const DARK = "(prefers-color-scheme: dark)";

function fakePage() {
  const dataset: Record<string, string | undefined> = {};
  const metas = [{ media: LIGHT }, { media: "not all" }, { media: DARK }];
  const doc: ThemeDocument = {
    documentElement: { dataset },
    querySelectorAll: () => metas,
  };
  const shown = () => ({
    theme: dataset.theme,
    media: metas.map((meta) => meta.media),
  });
  return { doc, shown };
}

const cases: [Theme, { theme: string | undefined; media: string[] }][] = [
  ["system", { theme: undefined, media: [LIGHT, "not all", DARK] }],
  ["light", { theme: "light", media: ["all", "not all", "not all"] }],
  ["sepia", { theme: "sepia", media: ["not all", "all", "not all"] }],
  ["dark", { theme: "dark", media: ["not all", "not all", "all"] }],
];

describe("applyTheme", () => {
  it.each(cases)("shows %s", (theme, expected) => {
    const page = fakePage();
    applyTheme(theme, page.doc);
    expect(page.shown()).toEqual(expected);
  });

  it("goes back to the system's theme", () => {
    const page = fakePage();
    applyTheme("dark", page.doc);
    applyTheme("system", page.doc);
    expect(page.shown()).toEqual(cases[0]![1]);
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

describe("the script in index.html", () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;

  function run(getItem: (key: string) => string | null) {
    const page = fakePage();
    new Function("document", "localStorage", script)(page.doc, { getItem });
    return page.shown();
  }

  it.each(cases)("shows a stored %s as applyTheme does", (theme, expected) => {
    const stored = JSON.stringify({ theme });
    expect(run((key) => (key === PREFERENCES_KEY ? stored : null))).toEqual(
      expected,
    );
  });

  it.each([null, "{theme", "null", "{}", '{"theme":"blue"}'])(
    "follows the system when %j is stored",
    (stored) => {
      expect(run(() => stored)).toEqual(cases[0]![1]);
    },
  );

  it("renames what the editor stored as cellwalker", () => {
    const stored = JSON.stringify({ theme: "sepia" });
    const storage = realStorage({
      "cellwalker-editor:preferences": stored,
      "cellwalker-viewer:theme": "not the editor's",
    });
    const page = fakePage();
    new Function("document", "localStorage", script)(page.doc, storage);
    expect(page.shown()).toEqual(cases[2]![1]);
    expect({ ...storage }).toEqual({
      [PREFERENCES_KEY]: stored,
      "cellwalker-viewer:theme": "not the editor's",
    });
  });

  it("follows the system when storage is blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    expect(run(blocked)).toEqual(cases[0]![1]);
  });
});
