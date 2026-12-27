import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type TapZoneSettings } from "./tap-zone-layouts.js";
import { TAP_ZONES_KEY, loadTapZones, saveTapZones } from "./tap-zone-store.js";

function fakeStorage(raw?: string): Storage {
  const data = new Map<string, string>();
  if (raw !== undefined) data.set(TAP_ZONES_KEY, raw);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as Storage;
}

const ltr = { preset: "two-ls", size: 50 };

describe("tap-zone store", () => {
  it.each<TapZoneSettings>([
    { ltr, rtl: null },
    { ltr, rtl: { preset: "top-bottom", size: 15 } },
  ])("round-trips %j", (settings) => {
    const storage = fakeStorage();
    saveTapZones(storage, settings);
    expect(loadTapZones(storage)).toEqual(settings);
  });

  it("gives the default when nothing is saved, or without storage", () => {
    expect(loadTapZones(fakeStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadTapZones(null)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveTapZones(null, DEFAULT_SETTINGS)).not.toThrow();
  });

  it("swallows storage errors", () => {
    const fail = () => {
      throw new Error("blocked");
    };
    const storage = { getItem: fail, setItem: fail } as unknown as Storage;
    expect(loadTapZones(storage)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveTapZones(storage, DEFAULT_SETTINGS)).not.toThrow();
  });

  it.each([
    "",
    "{",
    "null",
    "7",
    "[]",
    "{}",
    '{"ltr":null}',
    '{"ltr":{"preset":"thirds"}}',
    '{"ltr":{"preset":"nope","size":33}}',
    '{"ltr":{"preset":"thirds","size":"33"}}',
    '{"ltr":{"preset":"thirds","size":null}}',
    '{"ltr":{"preset":"thirds","size":0}}',
    '{"ltr":{"preset":"thirds","size":100}}',
    '{"ltr":{"preset":"two-ls","size":40},"rtl":{"preset":"thirds","size":0}}',
    '{"ltr":{"preset":"two-ls","size":40},"rtl":"thirds"}',
  ])("falls back to the default for damaged data: %s", (raw) => {
    expect(loadTapZones(fakeStorage(raw))).toEqual(DEFAULT_SETTINGS);
  });
});
