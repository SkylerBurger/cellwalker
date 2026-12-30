import { describe, expect, it, vi } from "vitest";
import type { ReadingDirection } from "@panelwalker/format";
import { attachInput, type InputTarget } from "./input.js";
import type { TapZone } from "./tap-zones.js";

type Props = Record<string, unknown>;

/** Just enough of an EventTarget to deliver events with chosen properties. */
class Fake {
  parent: Fake | null = null;
  closestResult = false;
  isContentEditable = false;
  private readonly listeners = new Map<string, Set<(e: Event) => void>>();

  /** The options each event type was registered with. */
  registered: Record<string, unknown> = {};

  addEventListener(
    type: string,
    listener: (e: Event) => void,
    options?: unknown,
  ): void {
    this.registered[type] = options;
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
  }

  removeEventListener(type: string, listener: (e: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  count(): number {
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }

  closest(): unknown {
    return this.closestResult ? this : null;
  }

  private deliver(event: Event): void {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener(event);
    }
    this.parent?.deliver(event);
  }

  /** Delivers to this target, then its parents, like a bubbling event. */
  fire(type: string, props: Props = {}): Event {
    const event = new Event(type, { cancelable: true, bubbles: true });
    for (const [key, value] of Object.entries({ target: this, ...props })) {
      Object.defineProperty(event, key, { value, configurable: true });
    }
    this.deliver(event);
    return event;
  }
}

class FakeViewport extends Fake {
  scale = 1;
  offsetLeft = 0;
  offsetTop = 0;
  width = 1000;
  height = 1000;
}

class FakeDocument extends Fake {
  defaultView: { visualViewport?: FakeViewport } | null = {};
}

class FakeElement extends Fake {
  readonly style = { touchAction: "" };
  readonly ownerDocument = new FakeDocument();
  rect = { left: 100, top: 50, width: 300, height: 600 };

  constructor() {
    super();
    this.parent = this.ownerDocument;
  }

  getBoundingClientRect() {
    return this.rect;
  }
}

class FakeReader implements InputTarget {
  readingDirection: ReadingDirection = "ltr";
  calls: string[] = [];
  zoom = 1;
  next(): void {
    this.calls.push("next");
  }
  zoomAt(x: number, y: number, factor: number): void {
    this.calls.push(`zoomAt ${x} ${y} ${factor}`);
  }
  panBy(dx: number, dy: number): void {
    this.calls.push(`panBy ${dx} ${dy}`);
  }
  settleZoom(): void {
    this.calls.push("settle");
  }
  prev(): void {
    this.calls.push("prev");
  }
}

function setup(
  options: Parameters<typeof attachInput>[2] = {},
  viewport?: FakeViewport,
) {
  const element = new FakeElement();
  if (viewport)
    element.ownerDocument.defaultView = { visualViewport: viewport };
  const reader = new FakeReader();
  const detach = attachInput(
    element as unknown as HTMLElement,
    reader,
    options,
  );
  return { element, document: element.ownerDocument, reader, detach };
}

let clock = 1000;
const pointer = (props: Props): Props => ({
  isPrimary: true,
  button: 0,
  pointerId: 1,
  pointerType: "touch",
  clientX: 0,
  clientY: 0,
  timeStamp: clock,
  ...props,
});

/** A press and release; positions are page coordinates. */
function gesture(
  element: FakeElement,
  from: [number, number],
  to: [number, number],
  extra: Props = {},
  ms = 100,
  releaseOn: Fake = element,
) {
  clock += 10_000;
  element.fire(
    "pointerdown",
    pointer({ clientX: from[0], clientY: from[1], ...extra }),
  );
  releaseOn.fire(
    "pointerup",
    pointer({
      clientX: to[0],
      clientY: to[1],
      timeStamp: clock + ms,
      ...extra,
    }),
  );
}

/** Page coordinates of a point given as fractions of the default rect. */
const at = (fx: number, fy: number): [number, number] => [
  100 + fx * 300,
  50 + fy * 600,
];

const key = (props: Props) => ({
  key: "ArrowRight",
  repeat: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...props,
});

describe("arrow keys", () => {
  it("move by direction", () => {
    const { document, reader } = setup();
    document.fire("keydown", key({ key: "ArrowRight" }));
    document.fire("keydown", key({ key: "ArrowLeft" }));
    reader.readingDirection = "rtl";
    document.fire("keydown", key({ key: "ArrowRight" }));
    document.fire("keydown", key({ key: "ArrowLeft" }));
    expect(reader.calls).toEqual(["next", "prev", "prev", "next"]);
  });

  it("prevent default only when handled", () => {
    const { document } = setup();
    expect(document.fire("keydown", key({})).defaultPrevented).toBe(true);
    expect(document.fire("keydown", key({ key: "a" })).defaultPrevented).toBe(
      false,
    );
    expect(
      document.fire("keydown", key({ key: "ArrowUp" })).defaultPrevented,
    ).toBe(false);
  });

  it("are ignored when already prevented", () => {
    const { document, reader } = setup();
    document.fire("keydown", key({ defaultPrevented: true }));
    expect(reader.calls).toEqual([]);
  });

  it("are ignored with a modifier held", () => {
    const { document, reader } = setup();
    for (const mod of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      const event = document.fire("keydown", key({ [mod]: true }));
      expect(event.defaultPrevented).toBe(false);
    }
    expect(reader.calls).toEqual([]);
  });

  it("are ignored in form fields and editable content", () => {
    const { document, reader } = setup();
    const field = new Fake();
    field.parent = document;
    field.closestResult = true;
    field.fire("keydown", key({}));
    const editable = new Fake();
    editable.parent = document;
    editable.isContentEditable = true;
    editable.fire("keydown", key({}));
    expect(reader.calls).toEqual([]);
  });

  it("do not repeat, yet still stop scrolling", () => {
    const { document, reader } = setup();
    const event = document.fire("keydown", key({ repeat: true }));
    expect(reader.calls).toEqual([]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("listen on keyTarget when given", () => {
    const keyTarget = new Fake();
    const { document, reader } = setup({
      keyTarget: keyTarget as unknown as EventTarget,
    });
    document.fire("keydown", key({}));
    expect(reader.calls).toEqual([]);
    keyTarget.fire("keydown", key({}));
    expect(reader.calls).toEqual(["next"]);
  });
});

describe("taps", () => {
  it("act by zone, mouse or touch", () => {
    const onMenu = vi.fn();
    const { element, reader } = setup({ onMenu });
    gesture(element, at(0.1, 0.5), at(0.1, 0.5), { pointerType: "mouse" });
    gesture(element, at(0.9, 0.5), at(0.9, 0.5));
    gesture(element, at(0.5, 0.5), at(0.5, 0.5), { pointerType: "pen" });
    expect(reader.calls).toEqual(["prev", "next"]);
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it("flip in right-to-left", () => {
    const { element, reader } = setup();
    reader.readingDirection = "rtl";
    gesture(element, at(0.1, 0.5), at(0.1, 0.5));
    gesture(element, at(0.9, 0.5), at(0.9, 0.5));
    expect(reader.calls).toEqual(["next", "prev"]);
  });

  it("use the point where the pointer went down", () => {
    const { element, reader } = setup();
    gesture(element, at(0.9, 0.5), [at(0.9, 0.5)[0] - 8, at(0.9, 0.5)[1]]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("use the rect at the time of the press", () => {
    const { element, reader } = setup();
    element.rect = { left: 0, top: 0, width: 100, height: 100 };
    gesture(element, [95, 50], [95, 50]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("ignore a tap in no zone, and do not call onMenu for other zones", () => {
    const onMenu = vi.fn();
    const zones: TapZone[] = [{ x: 0, y: 0, w: 0.5, h: 0.5, action: "next" }];
    const { element, reader } = setup({ tapZones: zones, onMenu });
    gesture(element, at(0.9, 0.9), at(0.9, 0.9));
    gesture(element, at(0.1, 0.1), at(0.1, 0.1));
    expect(reader.calls).toEqual(["next"]);
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("do nothing for a menu tap without onMenu", () => {
    const { element, reader } = setup();
    gesture(element, at(0.5, 0.5), at(0.5, 0.5));
    expect(reader.calls).toEqual([]);
  });

  it("need little movement and little time", () => {
    const { element, reader } = setup();
    gesture(element, at(0.9, 0.5), at(0.9, 0.5), { pointerType: "mouse" }, 100);
    gesture(element, at(0.9, 0.5), at(0.9, 0.5), {}, 500);
    expect(reader.calls).toEqual(["next", "next"]);
    gesture(element, at(0.9, 0.5), at(0.9, 0.5), {}, 501);
    gesture(element, at(0.9, 0.5), [at(0.9, 0.5)[0] + 11, at(0.9, 0.5)[1]], {
      pointerType: "mouse",
    });
    expect(reader.calls).toHaveLength(2);
  });

  it("use all zone layouts passed in, fixed until reattached", () => {
    const zones: TapZone[] = [{ x: 0, y: 0, w: 1, h: 0.5, action: "next" }];
    const { element, reader } = setup({ tapZones: zones });
    gesture(element, at(0.1, 0.1), at(0.1, 0.1));
    gesture(element, at(0.1, 0.9), at(0.1, 0.9));
    expect(reader.calls).toEqual(["next"]);
  });

  it("ask a zone function at every tap, with the reading direction", () => {
    const whole = (action: TapZone["action"]): TapZone[] => [
      { x: 0, y: 0, w: 1, h: 1, action },
    ];
    let ltr = whole("next");
    const tapZones = vi.fn((direction: ReadingDirection) =>
      direction === "ltr" ? ltr : whole("previous"),
    );
    const { element, reader } = setup({ tapZones });
    gesture(element, at(0.5, 0.5), at(0.5, 0.5));
    ltr = whole("previous");
    gesture(element, at(0.5, 0.5), at(0.5, 0.5));
    ltr = whole("next");
    reader.readingDirection = "rtl";
    gesture(element, at(0.5, 0.5), at(0.5, 0.5));
    expect(reader.calls).toEqual(["next", "prev", "prev"]);
    expect(tapZones.mock.calls).toEqual([["ltr"], ["ltr"], ["rtl"]]);
  });

  it("mirror the zones a function gives for a right-to-left book", () => {
    const { element, reader } = setup({
      tapZones: () => [{ x: 0, y: 0, w: 0.5, h: 1, action: "next" }],
    });
    reader.readingDirection = "rtl";
    gesture(element, at(0.1, 0.5), at(0.1, 0.5));
    expect(reader.calls).toEqual([]);
    gesture(element, at(0.9, 0.5), at(0.9, 0.5));
    expect(reader.calls).toEqual(["next"]);
  });

  it("ignore an element with no size", () => {
    const { element, reader } = setup();
    element.rect = { left: 0, top: 0, width: 0, height: 0 };
    gesture(element, [0, 0], [0, 0]);
    gesture(element, [0, 0], [-80, 0]);
    expect(reader.calls).toEqual([]);
  });
});

describe("swipes", () => {
  it("move by direction", () => {
    const { element, reader } = setup();
    gesture(element, at(0.5, 0.5), [at(0.5, 0.5)[0] - 60, at(0.5, 0.5)[1]]);
    gesture(element, at(0.5, 0.5), [at(0.5, 0.5)[0] + 60, at(0.5, 0.5)[1]]);
    reader.readingDirection = "rtl";
    gesture(element, at(0.5, 0.5), [at(0.5, 0.5)[0] - 60, at(0.5, 0.5)[1]]);
    gesture(element, at(0.5, 0.5), [at(0.5, 0.5)[0] + 60, at(0.5, 0.5)[1]]);
    expect(reader.calls).toEqual(["next", "prev", "prev", "next"]);
  });

  it("work with a pen but not a mouse", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.5, 0.5);
    gesture(element, [x, y], [x - 80, y], { pointerType: "mouse" });
    expect(reader.calls).toEqual([]);
    gesture(element, [x, y], [x - 80, y], { pointerType: "pen" });
    expect(reader.calls).toEqual(["next"]);
  });

  it("ignore vertical, diagonal and short moves", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.5, 0.5);
    gesture(element, [x, y], [x, y - 200]);
    gesture(element, [x, y], [x - 60, y + 50]);
    gesture(element, [x, y], [x - 30, y]);
    expect(reader.calls).toEqual([]);
  });

  it("never also fire a tap, even from a zone that says otherwise", () => {
    const onMenu = vi.fn();
    const { element, reader } = setup({ onMenu });
    // Starts in the next zone but swipes toward previous, and vice versa.
    gesture(element, at(0.9, 0.5), [at(0.9, 0.5)[0] + 80, at(0.9, 0.5)[1]]);
    gesture(element, at(0.1, 0.5), [at(0.1, 0.5)[0] - 80, at(0.1, 0.5)[1]]);
    gesture(element, at(0.5, 0.5), [at(0.5, 0.5)[0] + 80, at(0.5, 0.5)[1]]);
    expect(reader.calls).toEqual(["prev", "next", "prev"]);
    expect(onMenu).not.toHaveBeenCalled();
  });
});

describe("cancelled and foreign gestures", () => {
  it("a second pointer turns the gesture into a pinch, never a tap", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    element.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    element.fire(
      "pointerdown",
      pointer({ pointerId: 2, isPrimary: false, clientX: x, clientY: y }),
    );
    element.fire("pointerup", pointer({ pointerId: 2, isPrimary: false }));
    element.fire("pointerup", pointer({ clientX: x, clientY: y }));
    expect(reader.calls).toEqual(["settle"]);
    // Over; a new primary pointer starts a fresh gesture.
    gesture(element, [x, y], [x, y]);
    expect(reader.calls).toEqual(["settle", "next"]);
  });

  it("a second pointer anywhere on the page cancels a swipe", () => {
    const { element, document, reader } = setup();
    const [x, y] = at(0.5, 0.5);
    element.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    document.fire("pointerdown", pointer({ pointerId: 2, isPrimary: false }));
    element.fire("pointerup", pointer({ clientX: x - 80, clientY: y }));
    expect(reader.calls).toEqual([]);
  });

  it("a non-primary pointer alone never starts a gesture", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    gesture(element, [x, y], [x, y], { isPrimary: false, pointerId: 2 });
    expect(reader.calls).toEqual([]);
  });

  it("pointercancel cancels", () => {
    const { element, document, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    element.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    document.fire("pointercancel", pointer({}));
    document.fire("pointerup", pointer({ clientX: x, clientY: y }));
    expect(reader.calls).toEqual([]);
  });

  it("a release outside the element still completes", () => {
    const { element, document, reader } = setup();
    const [x, y] = at(0.5, 0.5);
    gesture(element, [x, y], [x - 80, y], {}, 100, document);
    expect(reader.calls).toEqual(["next"]);
  });

  it("a lost release does not leave stuck state", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    element.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    gesture(element, [x, y], [x, y]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("only button 0 counts", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    gesture(element, [x, y], [x, y], { button: 2, pointerType: "mouse" });
    expect(reader.calls).toEqual([]);
  });

  it("ignores gestures on interactive descendants", () => {
    const { element, reader } = setup();
    const link = new Fake();
    link.parent = element;
    link.closestResult = true;
    const [x, y] = at(0.9, 0.5);
    link.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    link.fire("pointerup", pointer({ clientX: x, clientY: y }));
    expect(reader.calls).toEqual([]);
  });

  it("ignores pointerdown that was already prevented", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    gesture(element, [x, y], [x, y], { defaultPrevented: true });
    expect(reader.calls).toEqual([]);
  });
});

describe("ghost click", () => {
  const tap = (element: FakeElement, f: [number, number]) =>
    gesture(element, at(...f), at(...f));
  const touchend = (element: FakeElement, props: Props = {}) =>
    element.fire("touchend", props);

  it("is cancelled after a touch tap that moved or opened the menu", () => {
    const { element } = setup({ onMenu: () => undefined });
    for (const f of [
      [0.9, 0.5],
      [0.1, 0.5],
      [0.5, 0.5],
    ] as [number, number][]) {
      tap(element, f);
      expect(touchend(element).defaultPrevented).toBe(true);
    }
  });

  it("is listened for without passive, so it can be cancelled", () => {
    const { element } = setup();
    expect(element.registered["touchend"]).toEqual({ passive: false });
  });

  it("is left alone for a tap in no zone, a menu tap without onMenu, swipes and mouse", () => {
    const { element } = setup({ tapZones: [] });
    tap(element, [0.9, 0.5]);
    expect(touchend(element).defaultPrevented).toBe(false);

    const menu = setup();
    tap(menu.element, [0.5, 0.5]);
    expect(touchend(menu.element).defaultPrevented).toBe(false);

    const other = setup({ onMenu: () => undefined });
    gesture(other.element, at(0.9, 0.5), at(0.2, 0.5));
    expect(touchend(other.element).defaultPrevented).toBe(false);
    gesture(other.element, at(0.9, 0.5), at(0.9, 0.5), {
      pointerType: "mouse",
    });
    expect(touchend(other.element).defaultPrevented).toBe(false);
  });

  it("is left alone for gestures on interactive descendants", () => {
    const { element } = setup();
    const link = new Fake();
    link.parent = element;
    link.closestResult = true;
    const [x, y] = at(0.9, 0.5);
    link.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    link.fire("pointerup", pointer({ clientX: x, clientY: y }));
    expect(touchend(element).defaultPrevented).toBe(false);
  });

  it("applies to one touchend only, and not past the next pointerdown", () => {
    const { element } = setup();
    tap(element, [0.9, 0.5]);
    expect(touchend(element).defaultPrevented).toBe(true);
    expect(touchend(element).defaultPrevented).toBe(false);

    tap(element, [0.9, 0.5]);
    element.fire("pointerdown", pointer({ clientX: 150, clientY: 100 }));
    expect(touchend(element).defaultPrevented).toBe(false);
  });

  it("does not try to cancel an event that cannot be cancelled", () => {
    const { element } = setup();
    tap(element, [0.9, 0.5]);
    const preventDefault = vi.fn();
    touchend(element, { cancelable: false, preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("stops after detach", () => {
    const { element, detach } = setup();
    tap(element, [0.9, 0.5]);
    detach();
    expect(touchend(element).defaultPrevented).toBe(false);
  });
});

describe("double-tap", () => {
  class DtReader extends FakeReader {
    over = true;
    doubleTapTarget(x: number, y: number): boolean {
      this.calls.push(`target ${x} ${y}`);
      return this.over;
    }
    doubleTapAt(x: number, y: number): boolean {
      this.calls.push(`double ${x} ${y}`);
      return true;
    }
  }
  const make = (options: Parameters<typeof attachInput>[2] = {}) => {
    const element = new FakeElement();
    const reader = new DtReader();
    const detach = attachInput(
      element as unknown as HTMLElement,
      reader,
      options,
    );
    return { element, reader, detach };
  };
  const acts = (reader: FakeReader) =>
    reader.calls.filter((c) => !c.startsWith("target"));
  const tap = (element: FakeElement, f: [number, number], extra: Props = {}) =>
    gesture(element, at(...f), at(...f), extra);

  it("holds a tap over a target until the delay passes", () => {
    vi.useFakeTimers();
    const { element, reader } = make();
    tap(element, [0.9, 0.5]);
    vi.advanceTimersByTime(249);
    expect(acts(reader)).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(acts(reader)).toEqual(["next"]);
    vi.useRealTimers();
  });

  it("acts at once when the tap is not over a target", () => {
    const { element, reader } = make();
    reader.over = false;
    tap(element, [0.9, 0.5]);
    expect(acts(reader)).toEqual(["next"]);
  });

  it("double-tap on a side zone never turns the page", () => {
    vi.useFakeTimers();
    const { element, reader } = make();
    tap(element, [0.9, 0.5]);
    vi.advanceTimersByTime(100);
    gesture(element, at(0.9, 0.5), at(0.9, 0.5));
    vi.advanceTimersByTime(1000);
    expect(acts(reader)).toEqual([`double ${0.9 * 300} ${0.5 * 600}`]);
    vi.useRealTimers();
  });

  it("performs the held action, then treats a far second tap normally", () => {
    vi.useFakeTimers();
    const { element, reader } = make();
    tap(element, [0.9, 0.5]);
    tap(element, [0.1, 0.5]);
    expect(acts(reader)).toEqual(["next"]);
    vi.advanceTimersByTime(250);
    expect(acts(reader)).toEqual(["next", "prev"]);
    vi.useRealTimers();
  });

  it("performs the held action before a second gesture that is a drag", () => {
    vi.useFakeTimers();
    const { element, reader } = make();
    tap(element, [0.9, 0.5]);
    gesture(element, at(0.9, 0.5), at(0.2, 0.5));
    expect(acts(reader)).toEqual(["next", "next"]);
    vi.advanceTimersByTime(1000);
    expect(acts(reader)).toEqual(["next", "next"]);
    vi.useRealTimers();
  });

  it("performs the held action first on a key press or wheel", () => {
    vi.useFakeTimers();
    const a = make();
    tap(a.element, [0.9, 0.5]);
    a.element.ownerDocument.fire("keydown", key({ key: "ArrowLeft" }));
    expect(acts(a.reader)).toEqual(["next", "prev"]);
    const b = make();
    tap(b.element, [0.9, 0.5]);
    b.element.fire("wheel", {
      deltaY: -100,
      deltaMode: 0,
      clientX: 150,
      clientY: 100,
    });
    expect(acts(b.reader)[0]).toBe("next");
    vi.advanceTimersByTime(1000);
    expect(acts(b.reader).filter((c) => c === "next")).toHaveLength(1);
    vi.useRealTimers();
  });

  it("is off with enabled false, delay 0, or a target without the methods", () => {
    for (const options of [{ enabled: false }, { delay: 0 }]) {
      const { element, reader } = make({ doubleTap: options });
      tap(element, [0.9, 0.5]);
      expect(acts(reader)).toEqual(["next"]);
    }
    const { element, reader } = setup();
    tap(element, [0.9, 0.5]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("respects a custom delay", () => {
    vi.useFakeTimers();
    const { element, reader } = make({ doubleTap: { delay: 400 } });
    tap(element, [0.9, 0.5]);
    vi.advanceTimersByTime(399);
    expect(acts(reader)).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(acts(reader)).toEqual(["next"]);
    vi.useRealTimers();
  });

  it("starts fresh on a third tap", () => {
    vi.useFakeTimers();
    const { element, reader } = make();
    tap(element, [0.9, 0.5]);
    tap(element, [0.9, 0.5]);
    tap(element, [0.9, 0.5]);
    expect(acts(reader)).toHaveLength(1);
    vi.advanceTimersByTime(250);
    expect(acts(reader)).toEqual([`double ${0.9 * 300} ${0.5 * 600}`, "next"]);
    vi.useRealTimers();
  });

  it("drops a held tap on detach without performing it", () => {
    vi.useFakeTimers();
    const { element, reader, detach } = make();
    tap(element, [0.9, 0.5]);
    detach();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(acts(reader)).toEqual([]);
    vi.useRealTimers();
  });

  it("cancels the ghost click for a held tap and for the double-tap", () => {
    vi.useFakeTimers();
    const { element } = make({ onMenu: () => undefined });
    tap(element, [0.9, 0.5]);
    expect(element.fire("touchend").defaultPrevented).toBe(true);
    gesture(element, at(0.9, 0.5), at(0.9, 0.5));
    expect(element.fire("touchend").defaultPrevented).toBe(true);
    expect(element.fire("touchend").defaultPrevented).toBe(false);
    vi.useRealTimers();
  });

  it("leaves the click of a held tap in no zone alone", () => {
    vi.useFakeTimers();
    const { element } = make({ tapZones: [] });
    tap(element, [0.9, 0.5]);
    expect(element.fire("touchend").defaultPrevented).toBe(false);
    vi.useRealTimers();
  });
});

describe("direction changes", () => {
  it("apply to the next gesture without re-attaching", () => {
    const { element, reader } = setup();
    const [x, y] = at(0.9, 0.5);
    gesture(element, [x, y], [x, y]);
    reader.readingDirection = "rtl";
    gesture(element, [x, y], [x, y]);
    expect(reader.calls).toEqual(["next", "prev"]);
  });
});

describe("touch-action and detach", () => {
  it("sets touch-action and restores the previous value", () => {
    const element = new FakeElement();
    element.style.touchAction = "manipulation";
    const detach = attachInput(
      element as unknown as HTMLElement,
      new FakeReader(),
    );
    expect(element.style.touchAction).toBe("none");
    detach();
    expect(element.style.touchAction).toBe("manipulation");
  });

  it("removes every listener, and is idempotent", () => {
    const { element, document, detach } = setup();
    expect(element.count() + document.count()).toBeGreaterThan(0);
    detach();
    detach();
    expect(element.count()).toBe(0);
    expect(document.count()).toBe(0);
  });

  it("removes keyTarget listeners and does not restore twice", () => {
    const keyTarget = new Fake();
    const { element, detach } = setup({
      keyTarget: keyTarget as unknown as EventTarget,
    });
    detach();
    element.style.touchAction = "none";
    detach();
    expect(keyTarget.count()).toBe(0);
    expect(element.style.touchAction).toBe("none");
  });

  it("drops a gesture in progress", () => {
    const { element, document, reader, detach } = setup();
    const [x, y] = at(0.9, 0.5);
    element.fire("pointerdown", pointer({ clientX: x, clientY: y }));
    detach();
    document.fire("pointerup", pointer({ clientX: x, clientY: y }));
    expect(reader.calls).toEqual([]);
  });

  it("does nothing after detach", () => {
    const { element, document, reader, detach } = setup();
    detach();
    const [x, y] = at(0.9, 0.5);
    gesture(element, [x, y], [x, y]);
    document.fire("keydown", key({}));
    expect(reader.calls).toEqual([]);
  });
});

/** Zoomed 2x onto the left half of the element: it shows x 100..250. */
function zoomedLeft(): FakeViewport {
  const viewport = new FakeViewport();
  viewport.scale = 2;
  viewport.offsetLeft = 100;
  viewport.offsetTop = 50;
  viewport.width = 150;
  viewport.height = 300;
  return viewport;
}

describe("zoom", () => {
  it("allows panning in every direction while zoomed, and sets it at attach", () => {
    const viewport = zoomedLeft();
    const { element } = setup({}, viewport);
    expect(element.style.touchAction).toBe("pan-x pan-y pinch-zoom");
    viewport.scale = 1;
    viewport.fire("resize");
    expect(element.style.touchAction).toBe("none");
    viewport.scale = 3;
    viewport.fire("resize");
    expect(element.style.touchAction).toBe("pan-x pan-y pinch-zoom");
  });

  it("treats a scale within the tolerance as unzoomed", () => {
    const viewport = new FakeViewport();
    viewport.scale = 1.005;
    const { element } = setup({}, viewport);
    expect(element.style.touchAction).toBe("none");
  });

  it("never swipes while zoomed", () => {
    const { element, reader } = setup({}, zoomedLeft());
    const [x, y] = [180, 200];
    gesture(element, [x, y], [x - 80, y]);
    gesture(element, [x, y], [x + 60, y]);
    expect(reader.calls).toEqual([]);
  });

  it("swipes again at normal scale without re-attaching", () => {
    const viewport = zoomedLeft();
    const { element, reader } = setup({}, viewport);
    gesture(element, [180, 200], [100, 200]);
    expect(reader.calls).toEqual([]);
    viewport.scale = 1;
    gesture(element, [180, 200], [100, 200]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("counts a gesture that starts or ends zoomed as zoomed", () => {
    const viewport = new FakeViewport();
    const { element, reader } = setup({}, viewport);
    clock += 10_000;
    element.fire("pointerdown", pointer({ clientX: 300, clientY: 200 }));
    viewport.scale = 2;
    element.fire("pointerup", pointer({ clientX: 220, clientY: 200 }));
    viewport.scale = 2;
    clock += 10_000;
    element.fire("pointerdown", pointer({ clientX: 300, clientY: 200 }));
    viewport.scale = 1;
    element.fire("pointerup", pointer({ clientX: 220, clientY: 200 }));
    expect(reader.calls).toEqual([]);
  });

  it("taps in the visible part of the element while zoomed", () => {
    const viewport = zoomedLeft();
    const { element, reader } = setup({}, viewport);
    // x = 220 is 40% across the element but 80% across what is visible.
    gesture(element, [220, 200], [220, 200]);
    expect(reader.calls).toEqual(["next"]);
    reader.readingDirection = "rtl";
    gesture(element, [220, 200], [220, 200]);
    expect(reader.calls).toEqual(["next", "prev"]);
  });

  it("uses the whole element when not zoomed, whatever the viewport", () => {
    // A keyboard shrinks the viewport but not the scale.
    const viewport = new FakeViewport();
    viewport.height = 100;
    viewport.width = 120;
    const { element, reader } = setup({}, viewport);
    gesture(element, [390, 600], [390, 600]);
    gesture(element, [220, 200], [220, 200]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("ignores a gesture when nothing of the element is visible", () => {
    const viewport = zoomedLeft();
    viewport.offsetLeft = 1000;
    const { element, reader } = setup({}, viewport);
    gesture(element, [220, 200], [220, 200]);
    expect(reader.calls).toEqual([]);
  });

  it("scales the tap limit by the zoom", () => {
    const viewport = zoomedLeft();
    const { element, reader } = setup({}, viewport);
    gesture(element, [220, 200], [224, 200]);
    expect(reader.calls).toEqual(["next"]);
    // 6 CSS px is 12 screen px at 2x: too far to be a tap.
    gesture(element, [220, 200], [226, 200]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("keeps mouse taps and arrow keys working while zoomed", () => {
    const { element, document, reader } = setup({}, zoomedLeft());
    gesture(element, [220, 200], [220, 200], { pointerType: "mouse" });
    document.fire("keydown", key({ key: "ArrowLeft" }));
    expect(reader.calls).toEqual(["next", "prev"]);
  });

  it("behaves as unzoomed without a visualViewport", () => {
    const { element, reader } = setup();
    gesture(element, [390, 200], [310, 200]);
    expect(element.style.touchAction).toBe("none");
    expect(reader.calls).toEqual(["next"]);
    const noWindow = new FakeElement();
    noWindow.ownerDocument.defaultView = null;
    const detach = attachInput(
      noWindow as unknown as HTMLElement,
      new FakeReader(),
    );
    expect(noWindow.style.touchAction).toBe("none");
    detach();
  });

  it("removes its viewport listener and restores the inline value", () => {
    const viewport = zoomedLeft();
    const element = new FakeElement();
    element.ownerDocument.defaultView = { visualViewport: viewport };
    element.style.touchAction = "manipulation";
    const detach = attachInput(
      element as unknown as HTMLElement,
      new FakeReader(),
    );
    expect(viewport.count()).toBe(1);
    detach();
    expect(viewport.count()).toBe(0);
    viewport.fire("resize");
    expect(element.style.touchAction).toBe("manipulation");
  });
});

const move = (
  target: Fake,
  id: number,
  x: number,
  y: number,
  extra: Props = {},
) =>
  target.fire(
    "pointermove",
    pointer({
      pointerId: id,
      isPrimary: id === 1,
      clientX: x,
      clientY: y,
      ...extra,
    }),
  );
const down = (
  element: FakeElement,
  id: number,
  x: number,
  y: number,
  extra: Props = {},
) =>
  element.fire(
    "pointerdown",
    pointer({
      pointerId: id,
      isPrimary: id === 1,
      clientX: x,
      clientY: y,
      ...extra,
    }),
  );
const up = (target: Fake, id: number, x: number, y: number) =>
  target.fire(
    "pointerup",
    pointer({ pointerId: id, isPrimary: id === 1, clientX: x, clientY: y }),
  );

describe("pinch", () => {
  /** Two fingers 100 apart, midpoint (300, 300): (250,300) and (350,300). */
  function pinching() {
    const t = setup();
    clock += 10_000;
    down(t.element, 1, 250, 300);
    down(t.element, 2, 350, 300);
    return t;
  }

  it("zooms by the distance ratio about the midpoint, then pans by its move", () => {
    const { document, reader } = pinching();
    reader.calls.length = 0;
    move(document, 2, 450, 300);
    // Distance 100 -> 200; midpoint (300,300) -> (350,300).
    // Zoom is about the previous midpoint (300,300), i.e. (200,250) in the element.
    expect(reader.calls).toEqual(["zoomAt 200 250 2", "panBy 50 0"]);
  });

  it("keeps the content under the fingers under them while the midpoint drifts", () => {
    const element = new FakeElement();
    // A reader applying the camera math: screen = offset + scale * content.
    class CameraReader extends FakeReader {
      ox = 0;
      oy = 0;
      scale = 1;
      override zoomAt(x: number, y: number, factor: number): void {
        this.ox = x - factor * (x - this.ox);
        this.oy = y - factor * (y - this.oy);
        this.scale *= factor;
      }
      override panBy(dx: number, dy: number): void {
        this.ox += dx;
        this.oy += dy;
      }
    }
    const reader = new CameraReader();
    attachInput(element as unknown as HTMLElement, reader);
    clock += 10_000;
    down(element, 1, 250, 300);
    down(element, 2, 350, 300);
    // Content point under the midpoint (300,300), in element coordinates.
    const px = (200 - reader.ox) / reader.scale;
    const py = (250 - reader.oy) / reader.scale;
    const doc = element.ownerDocument;
    // Spread while the midpoint drifts, in several steps.
    move(doc, 2, 400, 320);
    move(doc, 1, 230, 330);
    move(doc, 2, 470, 340);
    const mid = { x: (230 + 470) / 2 - 100, y: (330 + 340) / 2 - 50 };
    expect(reader.ox + reader.scale * px).toBeCloseTo(mid.x, 6);
    expect(reader.oy + reader.scale * py).toBeCloseTo(mid.y, 6);
    expect(reader.scale).toBeGreaterThan(1);
  });

  it("never taps or swipes, and settles once", () => {
    const { document, reader } = pinching();
    reader.calls.length = 0;
    move(document, 2, 450, 300);
    up(document, 2, 450, 300);
    up(document, 1, 250, 300);
    expect(reader.calls.filter((c) => c === "settle")).toHaveLength(1);
    expect(reader.calls).not.toContain("next");
    expect(reader.calls).not.toContain("prev");
    expect(reader.calls.at(-1)).toBe("settle");
  });

  it("carries on as a one-finger pan when one finger lifts", () => {
    const { document, reader } = pinching();
    reader.calls.length = 0;
    up(document, 2, 350, 300);
    expect(reader.calls).toEqual([]);
    move(document, 1, 260, 310);
    expect(reader.calls).toEqual(["panBy 10 10"]);
    up(document, 1, 260, 310);
    expect(reader.calls).toEqual(["panBy 10 10", "settle"]);
  });

  it("carries on when the first finger lifts", () => {
    const { document, reader } = pinching();
    reader.calls.length = 0;
    up(document, 1, 250, 300);
    move(document, 2, 340, 300);
    up(document, 2, 340, 300);
    expect(reader.calls).toEqual(["panBy -10 0", "settle"]);
  });

  it("pointercancel ends the pinch once", () => {
    const { document, reader } = pinching();
    reader.calls.length = 0;
    document.fire("pointercancel", pointer({ pointerId: 1 }));
    document.fire("pointercancel", pointer({ pointerId: 2, isPrimary: false }));
    up(document, 1, 250, 300);
    expect(reader.calls).toEqual(["settle"]);
  });

  it("is ignored while the page is browser-zoomed", () => {
    const viewport = zoomedLeft();
    const { element, document, reader } = setup({}, viewport);
    down(element, 1, 150, 200);
    down(element, 2, 200, 200);
    move(document, 2, 220, 200);
    up(document, 2, 220, 200);
    up(document, 1, 150, 200);
    expect(reader.calls).toEqual([]);
  });

  it("does not disturb the next gesture", () => {
    const { element, document, reader } = pinching();
    up(document, 2, 350, 300);
    up(document, 1, 250, 300);
    reader.calls.length = 0;
    const [x, y] = at(0.9, 0.5);
    gesture(element, [x, y], [x, y]);
    expect(reader.calls).toEqual(["next"]);
  });

  it("ignores a third finger", () => {
    const { element, document, reader } = pinching();
    reader.calls.length = 0;
    down(element, 3, 100, 100, { isPrimary: false });
    move(document, 3, 120, 100);
    expect(reader.calls).toEqual([]);
  });
});

describe("drag while zoomed in", () => {
  it("pans after passing the tap slop, and never swipes or taps", () => {
    const { element, document, reader } = setup();
    reader.zoom = 2;
    clock += 10_000;
    const [x, y] = at(0.5, 0.5);
    down(element, 1, x, y);
    move(document, 1, x + 5, y);
    expect(reader.calls).toEqual([]);
    move(document, 1, x - 60, y + 4);
    move(document, 1, x - 80, y + 4);
    up(document, 1, x - 80, y + 4);
    expect(reader.calls).toEqual(["panBy -60 4", "panBy -20 0", "settle"]);
  });

  it("pans with the mouse too", () => {
    const { element, document, reader } = setup();
    reader.zoom = 1.5;
    const [x, y] = at(0.5, 0.5);
    down(element, 1, x, y, { pointerType: "mouse" });
    move(document, 1, x, y + 30, { pointerType: "mouse" });
    up(document, 1, x, y + 30);
    expect(reader.calls).toEqual(["panBy 0 30", "settle"]);
  });

  it("still taps for a short touch while zoomed", () => {
    const { element, document, reader } = setup();
    reader.zoom = 3;
    const [x, y] = at(0.9, 0.5);
    down(element, 1, x, y);
    move(document, 1, x + 3, y);
    up(document, 1, x + 3, y);
    expect(reader.calls).toEqual(["next"]);
  });

  it("does not pan at fit; a drag there is a swipe as before", () => {
    const { element, document, reader } = setup();
    const [x, y] = at(0.5, 0.5);
    down(element, 1, x, y);
    move(document, 1, x - 80, y);
    up(document, 1, x - 80, y);
    expect(reader.calls).toEqual(["next"]);
  });

  it("settles once on pointercancel", () => {
    const { element, document, reader } = setup();
    reader.zoom = 2;
    const [x, y] = at(0.5, 0.5);
    down(element, 1, x, y);
    move(document, 1, x + 30, y);
    document.fire("pointercancel", pointer({}));
    up(document, 1, x + 30, y);
    expect(reader.calls).toEqual(["panBy 30 0", "settle"]);
  });

  it("works the same in a right-to-left book", () => {
    const { element, document, reader } = setup();
    reader.readingDirection = "rtl";
    reader.zoom = 2;
    const [x, y] = at(0.9, 0.5);
    down(element, 1, x, y);
    move(document, 1, x - 50, y);
    up(document, 1, x - 50, y);
    expect(reader.calls).toEqual(["panBy -50 0", "settle"]);
  });
});

describe("wheel", () => {
  const wheel = (element: FakeElement, props: Props = {}) =>
    element.fire("wheel", {
      clientX: 200,
      clientY: 150,
      deltaY: -100,
      deltaMode: 0,
      ...props,
    });

  it("zooms about the cursor and stops the page from scrolling", () => {
    vi.useFakeTimers();
    try {
      const { element, reader } = setup();
      expect(element.registered["wheel"]).toEqual({ passive: false });
      const event = wheel(element);
      expect(event.defaultPrevented).toBe(true);
      expect(reader.calls).toHaveLength(1);
      expect(reader.calls[0]).toMatch(/^zoomAt 100 100 1\.\d+/);
      wheel(element, { ctrlKey: true });
      expect(reader.calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves the wheel to the browser when the page is browser-zoomed", () => {
    vi.useFakeTimers();
    try {
      const viewport = new FakeViewport();
      viewport.scale = 2;
      const { element, reader } = setup({}, viewport);
      const event = wheel(element);
      expect(event.defaultPrevented).toBe(false);
      expect(reader.calls).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
      viewport.scale = 1;
      viewport.fire("resize");
      expect(wheel(element).defaultPrevented).toBe(true);
      expect(reader.calls).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("settles once, after the wheel has been still", () => {
    vi.useFakeTimers();
    try {
      const { element, reader } = setup();
      wheel(element);
      vi.advanceTimersByTime(100);
      wheel(element);
      vi.advanceTimersByTime(100);
      expect(reader.calls).not.toContain("settle");
      vi.advanceTimersByTime(60);
      expect(reader.calls.filter((c) => c === "settle")).toHaveLength(1);
      vi.advanceTimersByTime(1000);
      expect(reader.calls.filter((c) => c === "settle")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels the pending settle and the listener on detach", () => {
    vi.useFakeTimers();
    try {
      const { element, reader, detach } = setup();
      wheel(element);
      detach();
      vi.advanceTimersByTime(1000);
      expect(reader.calls.filter((c) => c === "settle")).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(element.count()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("pinch and drag cleanup", () => {
  it("detach drops a pinch in progress", () => {
    const { element, document, reader, detach } = setup();
    down(element, 1, 250, 300);
    down(element, 2, 350, 300);
    reader.calls.length = 0;
    detach();
    move(document, 2, 450, 300);
    up(document, 2, 450, 300);
    up(document, 1, 250, 300);
    expect(reader.calls).toEqual([]);
    expect(document.count()).toBe(0);
  });
});
