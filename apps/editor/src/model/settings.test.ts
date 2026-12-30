import type { Walkthrough } from "@panelwalker/format";
import { describe, expect, it } from "vitest";
import { effectiveSettings } from "./remap.js";
import { setBookSetting, setViewSetting } from "./settings.js";
import {
  deepFreeze,
  expectValid,
  makeDoc,
  rect,
  square,
  view,
} from "./test-helpers.js";

const pages = [square("A"), square("B")];
const base = (extra = {}, v0 = {}) =>
  deepFreeze(
    makeDoc(
      pages,
      [
        view(["A"], [rect(0, 0, 1, 1, { background: "#111111" })], v0),
        view(["B"]),
      ],
      extra,
    ),
  );

describe("setBookSetting", () => {
  it("sets each key and the result is writable", () => {
    let doc: Walkthrough = base();
    doc = setBookSetting(doc, "background", "#ff0000").walkthrough;
    doc = setBookSetting(doc, "transitionMs", 0).walkthrough;
    doc = setBookSetting(doc, "showFullPage", "both").walkthrough;
    expect(doc.defaults).toEqual({
      background: "#ff0000",
      transitionMs: 0,
      showFullPage: "both",
    });
    expectValid(doc);
  });

  it("resolves through the cascade", () => {
    const doc = setBookSetting(base(), "transitionMs", 900).walkthrough;
    expect(effectiveSettings(doc, doc.views[0]!).transitionMs).toBe(900);
    const withView = setViewSetting(doc, 0, "transitionMs", 10).walkthrough;
    expect(effectiveSettings(withView, withView.views[0]!).transitionMs).toBe(
      10,
    );
    expect(effectiveSettings(withView, withView.views[1]!).transitionMs).toBe(
      900,
    );
  });

  it("stores a value equal to the built-in default", () => {
    const doc = setBookSetting(base(), "transitionMs", 400).walkthrough;
    expect(doc.defaults).toEqual({ transitionMs: 400 });
  });

  it("clearing the last key drops defaults, but keeps unknown fields", () => {
    const one = base({ defaults: { background: "#222222" } });
    expect(
      setBookSetting(one, "background", undefined).walkthrough,
    ).not.toHaveProperty("defaults");
    const odd = base({ defaults: { background: "#222222", "x-a": 1 } });
    expect(
      setBookSetting(odd, "background", undefined).walkthrough.defaults,
    ).toEqual({
      "x-a": 1,
    });
  });

  it("returns the same object when nothing changes", () => {
    const doc = base({ defaults: { transitionMs: 5 } });
    expect(setBookSetting(doc, "transitionMs", 5).walkthrough).toBe(doc);
    expect(setBookSetting(doc, "background", undefined).walkthrough).toBe(doc);
    const plain = base();
    expect(setBookSetting(plain, "showFullPage", undefined).walkthrough).toBe(
      plain,
    );
  });

  it("does not touch views or cells", () => {
    const doc = base();
    const out = setBookSetting(doc, "background", "#00ff00").walkthrough;
    expect(out.views).toBe(doc.views);
  });

  it("rejects values the schema rejects", () => {
    const doc = base();
    expect(() => setBookSetting(doc, "background", "red")).toThrow(RangeError);
    expect(() => setBookSetting(doc, "transitionMs", -1)).toThrow(RangeError);
    expect(() => setBookSetting(doc, "transitionMs", 1.5)).toThrow(RangeError);
    // @ts-expect-error not a ShowFullPage
    expect(() => setBookSetting(doc, "showFullPage", "all")).toThrow(
      RangeError,
    );
  });
});

describe("setViewSetting", () => {
  it("sets an override and leaves other views and cells alone", () => {
    const doc = base();
    const out = setViewSetting(doc, 0, "showFullPage", "after").walkthrough;
    expect(out.views[0]!.showFullPage).toBe("after");
    expect(out.views[0]!.cells).toBe(doc.views[0]!.cells);
    expect(out.views[1]).toBe(doc.views[1]);
    expectValid(out);
  });

  it("clears an override to inherit", () => {
    const doc = base(
      { defaults: { background: "#333333" } },
      { background: "#444444" },
    );
    const out = setViewSetting(doc, 0, "background", undefined).walkthrough;
    expect(out.views[0]).not.toHaveProperty("background");
    expect(effectiveSettings(out, out.views[0]!).background).toBe("#333333");
    expect(out.views[0]!.cells[0]!.background).toBe("#111111");
    expectValid(out);
  });

  it("returns the same object when nothing changes", () => {
    const doc = base({}, { transitionMs: 7 });
    expect(setViewSetting(doc, 0, "transitionMs", 7).walkthrough).toBe(doc);
    expect(setViewSetting(doc, 1, "transitionMs", undefined).walkthrough).toBe(
      doc,
    );
  });

  it("rejects bad indexes and values", () => {
    const doc = base();
    expect(() => setViewSetting(doc, 2, "transitionMs", 1)).toThrow(RangeError);
    expect(() => setViewSetting(doc, -1, "transitionMs", 1)).toThrow(
      RangeError,
    );
    expect(() => setViewSetting(doc, 0, "background", "#12")).toThrow(
      RangeError,
    );
    expect(() => setViewSetting(doc, 0, "transitionMs", NaN)).toThrow(
      RangeError,
    );
  });
});
