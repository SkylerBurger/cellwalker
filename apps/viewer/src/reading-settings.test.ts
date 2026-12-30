import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import {
  READING_KEY,
  SPEEDS,
  loadReading,
  saveReading,
  type ReadingSettings,
} from "./reading-settings.js";

const DEFAULTS: ReadingSettings = { motion: "system", speed: 1, margins: true };

function fakeStorage(raw?: string): Storage {
  const data = new Map<string, string>();
  if (raw !== undefined) data.set(READING_KEY, raw);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  } as Storage;
}

const fail = () => {
  throw new Error("blocked");
};
const blocked = { getItem: fail, setItem: fail } as unknown as Storage;

/** The values of the options of the `<select>` with this id. */
function optionsOf(id: string): string[] {
  const select = html.split(`<select id="${id}">`)[1]!.split("</select>")[0]!;
  return [...select.matchAll(/value="([^"]*)"/g)].map((match) => match[1]!);
}

describe("reading settings store", () => {
  it("round-trips a choice", () => {
    const storage = fakeStorage();
    const chosen: ReadingSettings = { motion: "off", speed: 2, margins: false };
    saveReading(storage, chosen);
    expect(loadReading(storage)).toEqual(chosen);
  });

  it("gives the defaults when nothing usable is saved, or without storage", () => {
    for (const raw of [undefined, "", "{", "null", "3", '"off"', "[]"]) {
      expect(loadReading(fakeStorage(raw))).toEqual(DEFAULTS);
    }
    expect(loadReading(null)).toEqual(DEFAULTS);
    expect(() => saveReading(null, DEFAULTS)).not.toThrow();
  });

  it("keeps the good fields of damaged data", () => {
    const raw = '{"motion":"fast","speed":0,"margins":false}';
    expect(loadReading(fakeStorage(raw))).toEqual({
      ...DEFAULTS,
      margins: false,
    });
    for (const speed of ['"2"', "-1", "7", "null"]) {
      const storage = fakeStorage(`{"motion":"on","speed":${speed}}`);
      expect(loadReading(storage)).toEqual({ ...DEFAULTS, motion: "on" });
    }
  });

  it("swallows storage errors", () => {
    expect(loadReading(blocked)).toEqual(DEFAULTS);
    expect(() => saveReading(blocked, DEFAULTS)).not.toThrow();
  });

  it("offers the same choices in index.html", () => {
    expect(optionsOf("motion")).toEqual(["system", "on", "off"]);
    expect(optionsOf("speed").map(Number)).toEqual(SPEEDS);
  });
});
