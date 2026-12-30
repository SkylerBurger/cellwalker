import { describe, expect, it, vi } from "vitest";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  installPreferencesSync,
  parsePreferences,
  PREFERENCES_KEY,
  type BadgePreferences,
  type PreferencesStorage,
  type StorageChange,
} from "./preferences.js";

function memoryStorage(initial?: string) {
  const items = new Map<string, string>();
  if (initial !== undefined) items.set(PREFERENCES_KEY, initial);
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const chosen: BadgePreferences = {
  visible: false,
  size: "large",
  highContrast: true,
  normalColor: "#112233",
  selectedColor: "#aabbcc",
};

const stored = (badges: unknown) => JSON.stringify({ badges });

const blocked = () => {
  throw new Error("blocked");
};

describe("parsePreferences", () => {
  it.each([
    ["nothing stored", null],
    ["invalid JSON", "{badges"],
    ["null", "null"],
    ["an array", "[]"],
    ["a string", '"large"'],
    ["badges missing", "{}"],
    ["badges null", stored(null)],
    ["badges an array", stored([])],
    ["badges a string", stored("large")],
  ])("gives the defaults for %s", (_, text) => {
    expect(parsePreferences(text)).toEqual(DEFAULT_PREFERENCES);
  });

  it.each([
    ["visible", "no"],
    ["size", "huge"],
    ["highContrast", 1],
    ["normalColor", "red"],
    ["selectedColor", 123],
  ] as const)("keeps the other fields when %s is bad", (field, bad) => {
    const parsed = parsePreferences(stored({ ...chosen, [field]: bad }));
    expect(parsed.badges).toEqual({
      ...chosen,
      [field]: DEFAULT_PREFERENCES.badges[field],
    });
  });

  it.each([
    ["system", "system"],
    ["light", "light"],
    ["sepia", "sepia"],
    ["dark", "dark"],
    ["blue", "system"],
    [true, "system"],
  ])("reads the theme %j as %s", (theme, expected) => {
    const parsed = parsePreferences(JSON.stringify({ theme, badges: chosen }));
    expect(parsed).toMatchObject({ theme: expected, badges: chosen });
  });

  it("lowercases hex colors", () => {
    const parsed = parsePreferences(stored({ normalColor: "#AbCdEf" }));
    expect(parsed.badges.normalColor).toBe("#abcdef");
  });

  it.each([
    "#abc",
    "#abcd",
    "#aabbccdd",
    "aabbcc",
    "#gghhii",
    " #aabbcc",
    "#aabbcc\n",
    "rgb(0, 0, 0)",
    "",
  ])("rejects the color %j", (color) => {
    const parsed = parsePreferences(stored({ normalColor: color }));
    expect(parsed.badges.normalColor).toBeNull();
  });

  it("ignores unknown fields", () => {
    const text = JSON.stringify({ badges: { ...chosen, extra: 1 }, other: 2 });
    expect(parsePreferences(text)).toEqual({
      theme: DEFAULT_PREFERENCES.theme,
      badges: chosen,
      panels: DEFAULT_PREFERENCES.panels,
      panelWidths: DEFAULT_PREFERENCES.panelWidths,
      previewMaskOpacity: DEFAULT_PREFERENCES.previewMaskOpacity,
      magnifier: DEFAULT_PREFERENCES.magnifier,
    });
  });

  it("reads the panel states, keeping the good one when the other is bad", () => {
    const text = JSON.stringify({ panels: { pages: false, side: "no" } });
    expect(parsePreferences(text).panels).toEqual({ pages: false, side: true });
  });

  it.each([null, [], "open"])("opens both panels when panels is %j", (bad) => {
    const text = JSON.stringify({ badges: chosen, panels: bad });
    expect(parsePreferences(text)).toEqual({
      theme: DEFAULT_PREFERENCES.theme,
      badges: chosen,
      panels: { pages: true, side: true },
      panelWidths: DEFAULT_PREFERENCES.panelWidths,
      previewMaskOpacity: DEFAULT_PREFERENCES.previewMaskOpacity,
      magnifier: DEFAULT_PREFERENCES.magnifier,
    });
  });

  it.each([
    ["good widths", { pages: 20, side: 15.5 }, { pages: 20, side: 15.5 }],
    ["widths out of range", { pages: 1, side: 99 }, { pages: 11, side: 28 }],
    ["one bad width", { pages: "20", side: 20 }, { pages: null, side: 20 }],
    ["no widths", undefined, { pages: null, side: null }],
  ])("reads %s", (_, panelWidths, expected) => {
    const text = JSON.stringify({ panelWidths });
    expect(parsePreferences(text).panelWidths).toEqual(expected);
  });

  it.each([
    [0, 0],
    [0.37, 0.37],
    [1, 1],
    [-1, 0],
    [40, 1],
    ["0.5", 1],
    [null, 1],
    [undefined, 1],
  ])("reads the Preview mask opacity %j as %d", (value, expected) => {
    const text = JSON.stringify({ badges: chosen, previewMaskOpacity: value });
    expect(parsePreferences(text)).toMatchObject({
      badges: chosen,
      previewMaskOpacity: expected,
    });
  });

  it.each([
    ["good values", { visible: false, zoom: 4 }, { visible: false, zoom: 4 }],
    ["a zoom too low", { zoom: 1 }, { visible: true, zoom: 2 }],
    ["a zoom too high", { zoom: 99 }, { visible: true, zoom: 20 }],
    [
      "one bad value",
      { visible: false, zoom: "4" },
      { visible: false, zoom: 10 },
    ],
    ["nothing", undefined, { visible: true, zoom: 10 }],
  ])("reads the magnifier with %s", (_, magnifier, expected) => {
    const text = JSON.stringify({ badges: chosen, magnifier });
    expect(parsePreferences(text)).toMatchObject({
      badges: chosen,
      magnifier: expected,
    });
  });
});

describe("createPreferencesStore", () => {
  it("starts with the defaults when storage is empty", () => {
    const store = createPreferencesStore(memoryStorage());
    expect(store.getState().badges).toEqual(DEFAULT_PREFERENCES.badges);
  });

  it("saves changes that a later store loads", () => {
    const storage = memoryStorage();
    createPreferencesStore(storage).getState().updateBadges(chosen);
    expect([...storage.items.keys()]).toEqual([PREFERENCES_KEY]);
    expect(createPreferencesStore(storage).getState().badges).toEqual(chosen);
  });

  it("leaves other fields alone on a partial update", () => {
    const storage = memoryStorage(stored(chosen));
    const store = createPreferencesStore(storage);
    store.getState().updateBadges({ size: "medium" });
    const expected = { ...chosen, size: "medium" };
    expect(store.getState().badges).toEqual(expected);
    expect(createPreferencesStore(storage).getState().badges).toEqual(expected);
  });

  it("saves every preference without losing any", () => {
    const storage = memoryStorage();
    const {
      updateTheme,
      updateBadges,
      updatePanels,
      updatePanelWidths,
      updatePreviewMaskOpacity,
      updateMagnifier,
    } = createPreferencesStore(storage).getState();
    updatePreviewMaskOpacity(0.37);
    updateMagnifier({ zoom: 5 });
    updateMagnifier({ visible: false });
    updateTheme("dark");
    updatePanels({ pages: false });
    updateBadges(chosen);
    updatePanelWidths({ pages: 20 });
    updatePanelWidths({ side: 18 });
    updatePanels({ side: false });
    updatePanelWidths({ side: null });
    expect(createPreferencesStore(storage).getState()).toMatchObject({
      theme: "dark",
      badges: chosen,
      panels: { pages: false, side: false },
      panelWidths: { pages: 20, side: null },
      previewMaskOpacity: 0.37,
      magnifier: { visible: false, zoom: 5 },
    });
  });

  it("works without storage", () => {
    const store = createPreferencesStore(null);
    expect(store.getState().badges).toEqual(DEFAULT_PREFERENCES.badges);
    store.getState().updateBadges({ visible: false });
    expect(store.getState().badges.visible).toBe(false);
  });

  it("starts with the defaults when getItem throws", () => {
    const storage: PreferencesStorage = {
      getItem: blocked,
      setItem: () => {},
    };
    const store = createPreferencesStore(storage);
    expect(store.getState().badges).toEqual(DEFAULT_PREFERENCES.badges);
  });

  it("still updates when setItem throws", () => {
    const storage: PreferencesStorage = {
      getItem: () => null,
      setItem: blocked,
    };
    const store = createPreferencesStore(storage);
    store.getState().updateBadges({ highContrast: true });
    expect(store.getState().badges.highContrast).toBe(true);
  });
});

describe("installPreferencesSync", () => {
  /** A store plus a way to send it storage events, as its tab would get them. */
  function openTab(storage: PreferencesStorage | null) {
    const store = createPreferencesStore(storage);
    let listener: (event: StorageChange) => void = () => {};
    installPreferencesSync(store, storage, {
      addEventListener: (_, added) => void (listener = added),
    });
    const receive = (change: Partial<StorageChange>) =>
      listener({
        key: PREFERENCES_KEY,
        newValue: null,
        storageArea: storage,
        ...change,
      });
    return { store, receive };
  }

  it("keeps another tab's changes on the next save", () => {
    const storage = memoryStorage();
    const a = openTab(storage);
    const b = openTab(storage);
    a.store.getState().updateBadges({ size: "large", normalColor: "#112233" });
    b.receive({ newValue: storage.getItem(PREFERENCES_KEY) });
    expect(b.store.getState().badges).toEqual(a.store.getState().badges);

    b.store.getState().updateBadges({ visible: false });
    expect(createPreferencesStore(storage).getState().badges).toEqual({
      ...DEFAULT_PREFERENCES.badges,
      size: "large",
      normalColor: "#112233",
      visible: false,
    });
  });

  it("follows another tab's Preview mask opacity", () => {
    const storage = memoryStorage();
    const a = openTab(storage);
    const b = openTab(storage);
    a.store.getState().updatePreviewMaskOpacity(0.25);
    b.receive({ newValue: storage.getItem(PREFERENCES_KEY) });
    expect(b.store.getState().previewMaskOpacity).toBe(0.25);
  });

  it.each([
    ["the key is removed", {}],
    ["storage is cleared", { key: null }],
    ["the new value is invalid", { newValue: "{badges" }],
  ])("gives the defaults when %s", (_, change) => {
    const tab = openTab(memoryStorage(stored(chosen)));
    tab.receive(change);
    expect(tab.store.getState().badges).toEqual(DEFAULT_PREFERENCES.badges);
  });

  it.each([
    ["another key", { key: "other" }],
    ["another storage area", { storageArea: memoryStorage() }],
    ["clearing another storage area", { key: null, storageArea: null }],
  ])("ignores %s", (_, change) => {
    const tab = openTab(memoryStorage(stored(chosen)));
    tab.receive(change);
    expect(tab.store.getState().badges).toEqual(chosen);
  });

  it("ignores events when storage is blocked", () => {
    const tab = openTab(null);
    tab.store.getState().updateBadges(chosen);
    tab.receive({ key: null, storageArea: memoryStorage() });
    expect(tab.store.getState().badges).toEqual(chosen);
  });

  it("does not save an incoming change", () => {
    const setItem = vi.fn();
    const tab = openTab({ getItem: () => null, setItem });
    tab.receive({ newValue: stored(chosen) });
    expect(tab.store.getState().badges).toEqual(chosen);
    expect(setItem).not.toHaveBeenCalled();
  });
});
