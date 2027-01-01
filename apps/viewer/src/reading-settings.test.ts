import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import {
  MAX_STEP_MS,
  READING_KEY,
  loadReading,
  saveReading,
  toStepMs,
  type ReadingSettings,
} from "./reading-settings.js";

const DEFAULTS: ReadingSettings = {
  motion: "system",
  ownSpeed: false,
  stepMs: 500,
  margins: true,
};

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
    const chosen: ReadingSettings = {
      motion: "off",
      ownSpeed: true,
      stepMs: 250,
      margins: false,
    };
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
    const raw = '{"motion":"fast","ownSpeed":1,"stepMs":"250","margins":false}';
    expect(loadReading(fakeStorage(raw))).toEqual({
      ...DEFAULTS,
      margins: false,
    });
  });

  it("ignores the multiplier an earlier version saved", () => {
    const storage = fakeStorage('{"motion":"on","speed":2,"margins":true}');
    expect(loadReading(storage)).toEqual({ ...DEFAULTS, motion: "on" });
  });

  it("keeps a time within the limits", () => {
    expect(toStepMs(0, 500)).toBe(0);
    expect(toStepMs(-5, 500)).toBe(0);
    expect(toStepMs(250, 500)).toBe(250);
    expect(toStepMs(1e9, 500)).toBe(MAX_STEP_MS);
    // An empty number field gives NaN.
    for (const bad of [NaN, Infinity, null, undefined, "250"]) {
      expect(toStepMs(bad, 700)).toBe(700);
    }
  });

  it("swallows storage errors", () => {
    expect(loadReading(blocked)).toEqual(DEFAULTS);
    expect(() => saveReading(blocked, DEFAULTS)).not.toThrow();
  });

  it("offers the same choices and limit in index.html", () => {
    expect(optionsOf("motion")).toEqual(["system", "on", "off"]);
    expect(html).toContain(`type="number" min="0" max="${MAX_STEP_MS}"`);
  });
});
