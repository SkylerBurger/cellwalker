import { describe, expect, it } from "vitest";
import {
  CANVAS_KEYS,
  SHORTCUTS,
  groupShortcuts,
  shortcutKeys,
  isClaimedOnly,
  isTextEntryInputType,
  matchShortcut,
  type ShortcutContext,
  type ShortcutEvent,
} from "./shortcuts.js";

const key = (k: string, mods: Partial<ShortcutEvent> = {}): ShortcutEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  ...mods,
});

const ctx = (over: Partial<ShortcutContext> = {}): ShortcutContext => ({
  modalOpen: false,
  gestureActive: false,
  hasBook: true,
  tool: "select",
  selectedCell: 1,
  polygonDraft: false,
  undoStaysOnView: false,
  redoStaysOnView: false,
  target: { typing: false, interactive: false, inCellList: false },
  ...over,
});
const target = (t: Partial<ShortcutContext["target"]>) =>
  ctx({
    target: { typing: false, interactive: false, inCellList: false, ...t },
  });

const match = (e: ShortcutEvent, c = ctx()) => matchShortcut(e, c);

describe("bindings", () => {
  it("undo is Ctrl+Z or Cmd+Z without Shift or Alt", () => {
    expect(match(key("z", { ctrlKey: true }))).toBe("undo");
    expect(match(key("z", { metaKey: true }))).toBe("undo");
    expect(match(key("Z", { ctrlKey: true }))).toBe("undo");
    expect(match(key("z"))).toBeNull();
    expect(match(key("z", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("redo is Ctrl/Cmd+Shift+Z or Ctrl+Y", () => {
    expect(match(key("Z", { ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(match(key("z", { metaKey: true, shiftKey: true }))).toBe("redo");
    expect(match(key("y", { ctrlKey: true }))).toBe("redo");
    expect(match(key("Y", { ctrlKey: true }))).toBe("redo");
    expect(match(key("y", { metaKey: true }))).toBeNull();
    expect(match(key("y", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(match(key("y"))).toBeNull();
  });

  it("tools are V, B and P in either case, without Ctrl/Cmd/Alt", () => {
    expect(match(key("v"))).toBe("tool-select");
    expect(match(key("B"))).toBe("tool-box");
    expect(match(key("p"))).toBe("tool-polygon");
    expect(match(key("P", { shiftKey: true }))).toBe("tool-polygon");
    expect(match(key("v", { ctrlKey: true }))).toBeNull();
    expect(match(key("b", { metaKey: true }))).toBeNull();
    expect(match(key("p", { altKey: true }))).toBeNull();
    expect(match(key("x"))).toBeNull();
  });

  it("PageUp and PageDown change the view", () => {
    expect(match(key("PageUp"))).toBe("view-previous");
    expect(match(key("PageDown"))).toBe("view-next");
    expect(match(key("PageDown", { ctrlKey: true }))).toBeNull();
    expect(match(key("PageDown", { shiftKey: true }))).toBeNull();
  });

  it("G goes to a page, in either case, without Ctrl/Cmd/Alt", () => {
    expect(match(key("g"))).toBe("go-to-view");
    expect(match(key("G", { shiftKey: true }))).toBe("go-to-view");
    expect(match(key("g", { ctrlKey: true }))).toBeNull();
    expect(match(key("g", { metaKey: true }))).toBeNull();
    expect(match(key("g", { altKey: true }))).toBeNull();
    expect(match(key("g"), target({ typing: true }))).toBeNull();
  });

  it("T opens the thumbnail grid, in either case, without Ctrl/Cmd/Alt", () => {
    expect(match(key("t"))).toBe("page-grid");
    expect(match(key("T", { shiftKey: true }))).toBe("page-grid");
    expect(match(key("t", { ctrlKey: true }))).toBeNull();
    expect(match(key("t", { metaKey: true }))).toBeNull();
    expect(match(key("t"), target({ typing: true }))).toBeNull();
  });

  it("Delete and Backspace delete the selected cell", () => {
    expect(match(key("Delete"))).toBe("delete-cell");
    expect(match(key("Backspace"))).toBe("delete-cell");
    expect(match(key("Delete", { ctrlKey: true }))).toBeNull();
    expect(match(key("Delete", { shiftKey: true }))).toBeNull();
  });

  it("Ctrl+D or Cmd+D duplicates the selected cell", () => {
    expect(match(key("d", { ctrlKey: true }))).toBe("duplicate-cell");
    expect(match(key("D", { metaKey: true }))).toBe("duplicate-cell");
    expect(match(key("d"))).toBeNull();
    expect(match(key("d", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(match(key("d", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("Enter opens the preview", () => {
    expect(match(key("Enter"))).toBe("preview");
    expect(match(key("Enter", { ctrlKey: true }))).toBeNull();
    expect(match(key("Enter", { shiftKey: true }))).toBeNull();
  });

  it("Enter closes a polygon being drawn instead of opening the preview", () => {
    const drawing = ctx({ tool: "polygon", polygonDraft: true });
    expect(match(key("Enter"), drawing)).toBe("close-polygon");
    expect(match(key("Enter", { shiftKey: true }), drawing)).toBe(
      "close-polygon",
    );
    expect(match(key("Enter", { ctrlKey: true }), drawing)).toBeNull();
    expect(match(key("Enter"), ctx({ tool: "polygon" }))).toBe("preview");
  });

  it("a held Enter that closed a polygon does not go on to the preview", () => {
    const held = key("Enter", { repeat: true });
    for (const polygonDraft of [true, false]) {
      const c = ctx({ tool: "polygon", polygonDraft });
      expect(match(held, c)).toBeNull();
      expect(isClaimedOnly(held, c)).toBe(true);
    }
  });

  it("Enter still belongs to a focused button while a polygon is drawn", () => {
    const button = {
      ...target({ interactive: true }),
      polygonDraft: true,
    };
    expect(match(key("Enter"), button)).toBeNull();
  });

  it("F switches fullscreen once per press, also from the cell list", () => {
    expect(match(key("f"))).toBe("fullscreen");
    expect(match(key("F", { shiftKey: true }))).toBe("fullscreen");
    expect(match(key("f"), target({ inCellList: true }))).toBe("fullscreen");
    expect(match(key("f", { ctrlKey: true }))).toBeNull();
    expect(match(key("f"), target({ typing: true }))).toBeNull();
    expect(match(key("f", { repeat: true }))).toBeNull();
  });

  it("? opens help, with Shift allowed", () => {
    expect(match(key("?", { shiftKey: true }))).toBe("help");
    expect(match(key("?"))).toBe("help");
    expect(match(key("?", { ctrlKey: true, shiftKey: true }))).toBeNull();
  });
});

describe("table", () => {
  it("has unique ids and display data for every shortcut", () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SHORTCUTS) {
      expect(s.combos.length).toBeGreaterThan(0);
      for (const { keys } of s.combos) {
        expect(keys.length).toBeGreaterThan(0);
        // Each key is on its own, not "Ctrl+Z" in one.
        for (const k of keys) expect(k).toMatch(/^[^+\s]+$/);
      }
      expect(s.description).not.toBe("");
    }
    expect(new Set(SHORTCUTS.map((s) => s.group))).toEqual(
      new Set(["Edit", "Tools", "Navigation", "Help"]),
    );
  });
});

describe("guards", () => {
  it("ignores everything while a modal is open or without a book", () => {
    for (const k of ["v", "PageDown", "Enter", "?", "Delete"]) {
      expect(match(key(k), ctx({ modalOpen: true }))).toBeNull();
      expect(match(key(k), ctx({ hasBook: false }))).toBeNull();
    }
    expect(
      match(key("z", { ctrlKey: true }), ctx({ modalOpen: true })),
    ).toBeNull();
    expect(
      match(key("z", { ctrlKey: true }), ctx({ hasBook: false })),
    ).toBeNull();
  });

  it("ignores every shortcut from a typing target", () => {
    const typing = target({ typing: true, interactive: true });
    for (const e of [
      key("z", { ctrlKey: true }),
      key("y", { ctrlKey: true }),
      key("v"),
      key("PageDown"),
      key("Backspace"),
      key("Delete"),
      key("Enter"),
      key("?", { shiftKey: true }),
    ]) {
      expect(match(e, typing)).toBeNull();
    }
  });

  it("ignores an event a local handler already claimed", () => {
    expect(match(key("Backspace", { defaultPrevented: true }))).toBeNull();
    expect(
      match(key("z", { ctrlKey: true, defaultPrevented: true })),
    ).toBeNull();
  });

  it("skips Enter on interactive elements but not other keys", () => {
    const button = target({ interactive: true });
    expect(match(key("Enter"), button)).toBeNull();
    expect(match(key("PageDown"), button)).toBe("view-next");
    expect(match(key("z", { ctrlKey: true }), button)).toBe("undo");
  });

  it("skips Enter on key repeat", () => {
    expect(match(key("Enter", { repeat: true }))).toBeNull();
    expect(match(key("PageDown", { repeat: true }))).toBe("view-next");
  });

  it("duplicates only with a selected cell, and claims held repeats", () => {
    const held = key("d", { ctrlKey: true, repeat: true });
    const none = ctx({ selectedCell: null });
    expect(match(key("d", { ctrlKey: true }), none)).toBeNull();
    expect(match(held)).toBeNull();
    expect(isClaimedOnly(held, ctx())).toBe(true);
    expect(isClaimedOnly(held, none)).toBe(false);
    expect(isClaimedOnly(held, ctx({ modalOpen: true }))).toBe(false);
    expect(isClaimedOnly(key("d", { ctrlKey: true }), ctx())).toBe(false);
    expect(isClaimedOnly(key("PageDown", { repeat: true }), ctx())).toBe(false);
  });

  it("claims Ctrl+D without duplicating while a polygon is being drawn", () => {
    const drawing = ctx({ tool: "polygon", polygonDraft: true });
    const e = key("d", { ctrlKey: true });
    expect(match(e, drawing)).toBeNull();
    expect(isClaimedOnly(e, drawing)).toBe(true);
    expect(match(e, ctx({ tool: "polygon" }))).toBe("duplicate-cell");
  });

  it.each([
    ["undo", key("z", { ctrlKey: true })],
    ["undo", key("z", { metaKey: true })],
    ["redo", key("z", { ctrlKey: true, shiftKey: true })],
    ["redo", key("y", { ctrlKey: true })],
  ])(
    "claims %s without acting when it would drop the polygon being drawn",
    (id, e) => {
      const drawing = ctx({ tool: "polygon", polygonDraft: true });
      expect(match(e, drawing)).toBeNull();
      expect(isClaimedOnly(e, drawing)).toBe(true);
      const list = { typing: false, interactive: false, inCellList: true };
      expect(isClaimedOnly(e, { ...drawing, target: list })).toBe(true);
      expect(match(e, ctx({ tool: "polygon" }))).toBe(id);
      // Only its own step counts.
      const undoStays = { ...drawing, undoStaysOnView: true };
      const redoStays = { ...drawing, redoStaysOnView: true };
      expect(match(e, undoStays)).toBe(id === "undo" ? id : null);
      expect(match(e, redoStays)).toBe(id === "redo" ? id : null);
    },
  );

  it("deletes only with a selected cell, and never on repeat", () => {
    expect(match(key("Delete"), ctx({ selectedCell: null }))).toBeNull();
    expect(match(key("Backspace"), ctx({ selectedCell: null }))).toBeNull();
    expect(match(key("Delete", { repeat: true }))).toBeNull();
  });

  it("leaves Backspace to the polygon tool, but not Delete", () => {
    const polygon = ctx({ tool: "polygon" });
    expect(match(key("Backspace"), polygon)).toBeNull();
    expect(match(key("Delete"), polygon)).toBe("delete-cell");
  });

  it("in the cell list, only undo, redo and duplicate fire", () => {
    const list = target({ inCellList: true, interactive: true });
    expect(match(key("z", { ctrlKey: true }), list)).toBe("undo");
    expect(match(key("y", { ctrlKey: true }), list)).toBe("redo");
    expect(match(key("d", { ctrlKey: true }), list)).toBe("duplicate-cell");
    for (const k of [
      "v",
      "b",
      "p",
      "PageUp",
      "PageDown",
      "Enter",
      "?",
      "Delete",
      "Backspace",
    ]) {
      expect(match(key(k), list)).toBeNull();
    }
  });
});

describe("gesture guard", () => {
  const samples: ShortcutEvent[] = [
    key("z", { ctrlKey: true }),
    key("Z", { ctrlKey: true, shiftKey: true }),
    key("y", { ctrlKey: true }),
    key("d", { ctrlKey: true }),
    key("Delete"),
    key("Backspace"),
    key("v"),
    key("b"),
    key("p"),
    key("PageUp"),
    key("PageDown"),
    key("g"),
    key("t"),
    key("f"),
    key("Enter"),
    key("?", { shiftKey: true }),
  ];

  it("every binding is quiet during a canvas gesture", () => {
    for (const e of samples) {
      expect(match(e)).not.toBeNull();
      expect(match(e, ctx({ gestureActive: true }))).toBeNull();
    }
  });

  it("covers every shortcut in the table", () => {
    const drawing = ctx({ tool: "polygon", polygonDraft: true });
    expect(match(key("Enter"), { ...drawing, gestureActive: true })).toBeNull();
    const ids = new Set(samples.map((e) => match(e)));
    ids.add(match(key("Enter"), drawing));
    expect(ids).toEqual(new Set(SHORTCUTS.map((s) => s.id)));
  });
});

describe("isTextEntryInputType", () => {
  it.each([
    "text",
    "search",
    "email",
    "url",
    "tel",
    "password",
    "number",
    "date",
    "time",
    "datetime-local",
    "month",
    "week",
    "",
    "bogus",
    "TEXT",
    "Number",
  ])("%j takes text", (t) => expect(isTextEntryInputType(t)).toBe(true));

  it.each([
    "checkbox",
    "radio",
    "range",
    "color",
    "file",
    "button",
    "submit",
    "reset",
    "CHECKBOX",
    "Range",
  ])("%j does not", (t) => expect(isTextEntryInputType(t)).toBe(false));
});

describe("groupShortcuts", () => {
  const sections = groupShortcuts(SHORTCUTS);

  it("lists every shortcut exactly once", () => {
    const ids = sections.flatMap((s) => s.shortcuts.map((x) => x.id));
    expect([...ids].sort()).toEqual(SHORTCUTS.map((s) => s.id).sort());
  });

  it("orders groups Edit, Tools, Navigation, Help", () => {
    expect(sections.map((s) => s.group)).toEqual([
      "Edit",
      "Tools",
      "Navigation",
      "Help",
    ]);
  });

  it("has no empty groups and puts each shortcut in its own group", () => {
    for (const section of sections) {
      expect(section.shortcuts.length).toBeGreaterThan(0);
      for (const s of section.shortcuts) expect(s.group).toBe(section.group);
    }
  });

  it("drops groups with no shortcuts", () => {
    const onlyHelp = SHORTCUTS.filter((s) => s.group === "Help");
    expect(groupShortcuts(onlyHelp).map((s) => s.group)).toEqual(["Help"]);
  });
});

describe("shortcut labels", () => {
  it("looks a label up by id", () => {
    expect(shortcutKeys("undo")).toBe("Ctrl/⌘+Z");
    expect(shortcutKeys("help")).toBe("?");
  });

  it("joins the keys of a combination, and alternatives with or", () => {
    expect(shortcutKeys("redo")).toBe("Ctrl/⌘+Shift+Z or Ctrl+Y");
    expect(shortcutKeys("delete-cell")).toBe("Delete or Backspace");
  });
});

describe("canvas keys", () => {
  it("each say what they do, with a key or a mouse action", () => {
    const all = CANVAS_KEYS.flatMap((section) => section.keys);
    const descriptions = all.map((k) => k.description);
    expect(new Set(descriptions).size).toBe(all.length);
    for (const { combos } of all) {
      expect(combos.length).toBeGreaterThan(0);
      for (const { keys, mouse } of combos) {
        expect(keys.length > 0 || mouse !== undefined).toBe(true);
      }
    }
  });
});
