import { describe, expect, it, vi } from "vitest";
import { createFullscreen } from "./fullscreen.js";

/** Just enough of a Document to go fullscreen, with an optional keyboard. */
class FakeDocument extends EventTarget {
  fullscreenEnabled: boolean | undefined = true;
  fullscreenElement: unknown = null;
  defaultView: unknown;
  documentElement = {
    requestFullscreen: vi.fn(async () => this.change(this.documentElement)),
  };
  exitFullscreen = vi.fn(async () => this.change(null));

  constructor(keyboard?: unknown) {
    super();
    this.defaultView = { navigator: { keyboard } };
  }

  /** What the browser does on any change, Esc included. */
  change(element: unknown): void {
    this.fullscreenElement = element;
    this.dispatchEvent(new Event("fullscreenchange"));
  }
}

function setUp(lockEscape = false, keyboard?: unknown) {
  const doc = new FakeDocument(keyboard);
  const fullscreen = createFullscreen({
    document: doc as unknown as Document,
    lockEscape,
  });
  return { doc, fullscreen };
}

const fakeKeyboard = () => ({
  lock: vi.fn(() => Promise.resolve()),
  unlock: vi.fn(),
});

describe("createFullscreen", () => {
  it("is supported only where the browser says so", () => {
    for (const [enabled, supported] of [
      [true, true],
      [false, false],
      [undefined, false],
    ] as const) {
      const doc = new FakeDocument();
      doc.fullscreenEnabled = enabled;
      const fullscreen = createFullscreen({
        document: doc as unknown as Document,
      });
      expect(fullscreen.supported).toBe(supported);
    }
  });

  it("toggles the whole page in and out", async () => {
    const { doc, fullscreen } = setUp();
    expect(fullscreen.isActive()).toBe(false);
    await fullscreen.toggle();
    expect(doc.documentElement.requestFullscreen).toHaveBeenCalledOnce();
    expect(fullscreen.isActive()).toBe(true);
    await fullscreen.toggle();
    expect(doc.exitFullscreen).toHaveBeenCalledOnce();
    expect(fullscreen.isActive()).toBe(false);
  });

  it("tells listeners about changes it did not make, until undone", async () => {
    const { doc, fullscreen } = setUp();
    const seen: boolean[] = [];
    const stop = fullscreen.subscribe(() => seen.push(fullscreen.isActive()));
    await fullscreen.toggle();
    doc.change(null); // Esc
    expect(seen).toEqual([true, false]);
    stop();
    await fullscreen.toggle();
    expect(seen).toEqual([true, false]);
  });

  it("does not reject or change state when refused", async () => {
    const { doc, fullscreen } = setUp();
    const listener = vi.fn();
    fullscreen.subscribe(listener);
    doc.documentElement.requestFullscreen.mockRejectedValueOnce(
      new TypeError("Permissions check failed"),
    );
    await expect(fullscreen.toggle()).resolves.toBeUndefined();
    expect(fullscreen.isActive()).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("lockEscape", () => {
  it("locks Esc on entering and unlocks on leaving", async () => {
    const keyboard = fakeKeyboard();
    const { doc, fullscreen } = setUp(true, keyboard);
    await fullscreen.toggle();
    expect(keyboard.lock).toHaveBeenCalledExactlyOnceWith(["Escape"]);
    expect(keyboard.unlock).not.toHaveBeenCalled();
    doc.change(null);
    expect(keyboard.unlock).toHaveBeenCalledOnce();
  });

  it("leaves the keyboard alone when off", async () => {
    const keyboard = fakeKeyboard();
    const { fullscreen } = setUp(false, keyboard);
    await fullscreen.toggle();
    await fullscreen.toggle();
    expect(keyboard.lock).not.toHaveBeenCalled();
    expect(keyboard.unlock).not.toHaveBeenCalled();
  });

  it("stays fullscreen when the lock is refused or missing", async () => {
    const refusing = {
      ...fakeKeyboard(),
      lock: vi.fn(() => Promise.reject(new Error("denied"))),
    };
    for (const keyboard of [refusing, undefined]) {
      const { fullscreen } = setUp(true, keyboard);
      await fullscreen.toggle();
      expect(fullscreen.isActive()).toBe(true);
    }
  });
});
