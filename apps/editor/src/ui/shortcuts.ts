// The global keyboard shortcuts as data, plus the pure rules for when one
// fires. No React, no DOM, no store: the hook (use-shortcuts.ts) reads the
// event's target and the store and passes plain values in. The table is also
// what the help dialog lists.

import { toolForKey } from "../canvas/tools.js";
import type { Tool } from "../state/editor-store.js";

export type ShortcutId =
  | "undo"
  | "redo"
  | "tool-select"
  | "tool-box"
  | "tool-polygon"
  | "view-previous"
  | "view-next"
  | "go-to-view"
  | "page-grid"
  | "duplicate-cell"
  | "delete-cell"
  | "close-polygon"
  | "preview"
  | "fullscreen"
  | "help";

export type ShortcutGroup = "Edit" | "Tools" | "Navigation" | "Help";

/** The parts of a KeyboardEvent the keymap reads. */
export interface ShortcutEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  /** A local handler already claimed this key. */
  defaultPrevented: boolean;
}

/** What the event's target is, worked out by the caller from the DOM. */
export interface ShortcutTarget {
  /** A text field, textarea, select or contentEditable: keys belong to typing. */
  typing: boolean;
  /** A button, link, summary or similar: Enter belongs to it. */
  interactive: boolean;
  /** Inside the cell list, which has its own keyboard handling. */
  inCellList: boolean;
}

export interface ShortcutContext {
  /** A modal dialog (including the preview) is open. */
  modalOpen: boolean;
  /** A canvas pointer gesture (draw, move, resize, vertex drag) is under way. */
  gestureActive: boolean;
  /** A book is open and ready. */
  hasBook: boolean;
  tool: Tool;
  selectedCell: number | null;
  /** A polygon is being drawn (it has at least one point). */
  polygonDraft: boolean;
  /** Undo would stay on the selected view, keeping a polygon being drawn. */
  undoStaysOnView: boolean;
  /** The same for redo. */
  redoStaysOnView: boolean;
  target: ShortcutTarget;
}

export interface Shortcut {
  id: ShortcutId;
  /** How the key is shown to the user, e.g. "Ctrl/⌘+Z". */
  keys: string;
  description: string;
  group: ShortcutGroup;
  /** Whether the key combination alone matches (no guards applied). */
  match(event: ShortcutEvent): boolean;
  /** The state the shortcut needs; without it, the key is free for others. */
  when?(context: ShortcutContext): boolean;
  /** When true the key is claimed but does nothing. */
  blocked?(context: ShortcutContext): boolean;
  /** Fires from inside the cell list too. Default: no. */
  inCellList?: boolean;
  /** Fires while focus is on a button, link or similar. Default: yes. */
  onInteractive?: boolean;
  /** Does nothing on key auto-repeat; the repeat is still claimed. */
  noRepeat?: boolean;
}

const noModifiers = (e: ShortcutEvent) => !e.ctrlKey && !e.metaKey && !e.altKey;
const plain = (e: ShortcutEvent) => noModifiers(e) && !e.shiftKey;
const isLetter = (e: ShortcutEvent, letter: string) =>
  e.key.toLowerCase() === letter;
const cmdOrCtrl = (e: ShortcutEvent) => e.ctrlKey || e.metaKey;

/** Also asked by Preview, where the shortcuts below stand down. */
export const isFullscreenKey = (e: ShortcutEvent) =>
  // Shift is tolerated, as for the tools.
  noModifiers(e) && isLetter(e, "f");

/** These three are asked by Preview too, for the shape being edited. */
export const isUndoKey = (e: ShortcutEvent) =>
  cmdOrCtrl(e) && !e.altKey && !e.shiftKey && isLetter(e, "z");
export const isRedoKey = (e: ShortcutEvent) =>
  !e.altKey &&
  ((cmdOrCtrl(e) && e.shiftKey && isLetter(e, "z")) ||
    (e.ctrlKey && !e.metaKey && !e.shiftKey && isLetter(e, "y")));
export const isDeleteKey = (e: ShortcutEvent) =>
  plain(e) && (e.key === "Delete" || e.key === "Backspace");

function toolShortcut(
  tool: Tool,
  id: ShortcutId,
  letter: string,
  label: string,
): Shortcut {
  return {
    id,
    keys: letter.toUpperCase(),
    description: `${label} tool`,
    group: "Tools",
    // Shift is tolerated so Caps Lock and Shift+letter still pick the tool.
    match: (e) => noModifiers(e) && toolForKey(e.key) === tool,
  };
}

export const SHORTCUTS: readonly Shortcut[] = [
  {
    id: "undo",
    keys: "Ctrl/⌘+Z",
    description: "Undo",
    group: "Edit",
    inCellList: true,
    match: isUndoKey,
    blocked: (c) => c.polygonDraft && !c.undoStaysOnView,
  },
  {
    id: "redo",
    keys: "Ctrl/⌘+Shift+Z or Ctrl+Y",
    description: "Redo",
    group: "Edit",
    inCellList: true,
    match: isRedoKey,
    blocked: (c) => c.polygonDraft && !c.redoStaysOnView,
  },
  {
    id: "duplicate-cell",
    keys: "Ctrl/⌘+D",
    description: "Duplicate the selected cell",
    group: "Edit",
    inCellList: true,
    noRepeat: true,
    match: (e) => cmdOrCtrl(e) && !e.altKey && !e.shiftKey && isLetter(e, "d"),
    when: (c) => c.selectedCell !== null,
    // It switches the tool, which drops the polygon: undo cannot bring it back.
    blocked: (c) => c.polygonDraft,
  },
  {
    id: "delete-cell",
    keys: "Delete or Backspace",
    description: "Delete the selected polygon point, or the cell",
    group: "Edit",
    noRepeat: true,
    match: isDeleteKey,
  },
  {
    // Before "preview", which shares the key.
    id: "close-polygon",
    keys: "Enter",
    description: "Close the polygon being drawn",
    group: "Edit",
    onInteractive: false,
    noRepeat: true,
    // Shift may be down to lock a direction.
    match: (e) => noModifiers(e) && e.key === "Enter",
    when: (c) => c.polygonDraft,
  },
  toolShortcut("select", "tool-select", "v", "Select"),
  toolShortcut("box", "tool-box", "b", "Box"),
  toolShortcut("polygon", "tool-polygon", "p", "Polygon"),
  {
    id: "view-previous",
    keys: "PageUp",
    description: "Previous view",
    group: "Navigation",
    match: (e) => plain(e) && e.key === "PageUp",
  },
  {
    id: "view-next",
    keys: "PageDown",
    description: "Next view",
    group: "Navigation",
    match: (e) => plain(e) && e.key === "PageDown",
  },
  {
    id: "go-to-view",
    keys: "G",
    description: "Go to a view",
    group: "Navigation",
    // Shift is tolerated, as for the tools.
    match: (e) => noModifiers(e) && isLetter(e, "g"),
  },
  {
    id: "page-grid",
    keys: "T",
    description: "Find a view by its thumbnail",
    group: "Navigation",
    // Shift is tolerated, as for the tools.
    match: (e) => noModifiers(e) && isLetter(e, "t"),
  },
  {
    id: "preview",
    keys: "Enter",
    description: "Open the preview",
    group: "Navigation",
    onInteractive: false,
    noRepeat: true,
    match: (e) => plain(e) && e.key === "Enter",
    when: (c) => !c.polygonDraft,
  },
  {
    id: "fullscreen",
    keys: "F",
    description: "Enter or leave fullscreen",
    group: "Navigation",
    inCellList: true,
    noRepeat: true,
    match: isFullscreenKey,
  },
  {
    id: "help",
    keys: "?",
    description: "Show keyboard shortcuts",
    group: "Help",
    // "?" needs Shift on most layouts, so Shift is allowed.
    match: (e) => noModifiers(e) && e.key === "?",
  },
];

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "range",
  "color",
  "file",
  "button",
  "submit",
  "reset",
  "image",
  "hidden",
]);

/** Whether an `<input type>` takes typed text (unknown and empty types do). */
export function isTextEntryInputType(type: string): boolean {
  return !NON_TEXT_INPUT_TYPES.has(type.trim().toLowerCase());
}

/** The shortcut an event belongs to after every guard but key repeat. */
function findShortcut(
  event: ShortcutEvent,
  context: ShortcutContext,
): Shortcut | null {
  if (context.modalOpen || context.gestureActive || !context.hasBook) {
    return null;
  }
  if (event.defaultPrevented || context.target.typing) return null;
  const shortcut = SHORTCUTS.find(
    (s) => s.match(event) && (s.when?.(context) ?? true),
  );
  if (!shortcut) return null;
  if (context.target.inCellList && !shortcut.inCellList) return null;
  if (context.target.interactive && shortcut.onInteractive === false) {
    return null;
  }
  if (shortcut.id === "delete-cell") {
    if (context.selectedCell === null) return null;
    // In the polygon tool Backspace steps back through the draft, never
    // deleting a cell, even when the canvas is not focused.
    if (event.key === "Backspace" && context.tool === "polygon") return null;
  }
  return shortcut;
}

/**
 * The shortcut an event triggers, or null. Applies every guard: modals,
 * typing targets, keys a local handler already claimed, the cell list,
 * interactive elements for Enter, and key repeat.
 */
export function matchShortcut(
  event: ShortcutEvent,
  context: ShortcutContext,
): ShortcutId | null {
  if (isClaimedOnly(event, context)) return null;
  return findShortcut(event, context)?.id ?? null;
}

/**
 * Whether an event belongs to a shortcut that must not act on it: the
 * auto-repeat of one that fires once per press, or one that is blocked. The
 * caller claims it, so Ctrl+D never falls through to the browser's bookmarks.
 */
export function isClaimedOnly(
  event: ShortcutEvent,
  context: ShortcutContext,
): boolean {
  const shortcut = findShortcut(event, context);
  if (!shortcut) return false;
  return (
    (event.repeat === true && shortcut.noRepeat === true) ||
    shortcut.blocked?.(context) === true
  );
}

/** Group order in the help dialog. */
export const SHORTCUT_GROUP_ORDER: readonly ShortcutGroup[] = [
  "Edit",
  "Tools",
  "Navigation",
  "Help",
];

export interface ShortcutSection {
  group: ShortcutGroup;
  shortcuts: Shortcut[];
}

/** Shortcuts grouped in display order. Empty groups are left out. */
export function groupShortcuts(
  shortcuts: readonly Shortcut[],
): ShortcutSection[] {
  return SHORTCUT_GROUP_ORDER.map((group) => ({
    group,
    shortcuts: shortcuts.filter((s) => s.group === group),
  })).filter((section) => section.shortcuts.length > 0);
}

/** The display label for a shortcut, e.g. "Ctrl/⌘+Z". */
export function shortcutKeys(id: ShortcutId): string {
  const shortcut = SHORTCUTS.find((s) => s.id === id);
  if (!shortcut) throw new Error(`Unknown shortcut: ${id}`);
  return shortcut.keys;
}
