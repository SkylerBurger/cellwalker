import { describe, expect, it } from "vitest";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  parsePreferences,
  PREFERENCES_KEY,
  type BadgePreferences,
  type PreferencesStorage,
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
    expect(parsePreferences(text)).toEqual({ badges: chosen });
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
