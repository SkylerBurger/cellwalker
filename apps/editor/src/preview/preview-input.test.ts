import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachEditInput,
  WHEEL_SETTLE_MS,
  type EditInputTarget,
} from "./preview-input.js";

/** Just enough of an element: listeners by type, and a place on the page. */
class FakeNode {
  readonly listeners = new Map<string, Set<(event: never) => void>>();
  ownerDocument!: FakeNode;
  defaultView: { visualViewport: FakeNode & { scale: number } } | null = null;
  style = { touchAction: "auto" };
  captured: number[] = [];
  addEventListener(type: string, listener: (event: never) => void) {
    const set = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, set.add(listener));
  }
  removeEventListener(type: string, listener: (event: never) => void) {
    this.listeners.get(type)?.delete(listener);
  }
  setPointerCapture(id: number) {
    this.captured.push(id);
  }
  getBoundingClientRect() {
    // No size, like the real surface: its children are positioned.
    return { left: 100, top: 50, width: 0, height: 0 };
  }
  fire(type: string, props: Record<string, unknown>) {
    const event = {
      type,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...props,
    };
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as never);
    }
    return event;
  }
  count() {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }
}

function setup() {
  const document = new FakeNode();
  const surface = new FakeNode();
  surface.ownerDocument = document;
  const browser = Object.assign(new FakeNode(), { scale: 1 });
  document.defaultView = { visualViewport: browser };
  const calls: string[] = [];
  const state = { space: false, dragging: false };
  const round = (n: number) => +n.toFixed(4) + 0;
  const target: EditInputTarget = {
    viewport: () => ({ width: 800, height: 600 }),
    panBy: (dx, dy) => calls.push(`pan ${round(dx)} ${round(dy)}`),
    zoomAt: ([x, y], f) => calls.push(`zoom ${x} ${y} ${round(f)}`),
    settle: () => calls.push("settle"),
    spaceHeld: () => state.space,
    handleDragging: () => state.dragging,
    onPanning: (on) => calls.push(on ? "panning" : "idle"),
    onTap: () => calls.push("tap"),
  };
  const detach = attachEditInput(surface as never, target);
  const at = (x: number, y: number, more: object = {}) => ({
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
    target: { closest: () => null },
    ...more,
  });
  const onHandle = { target: { closest: () => ({}) } };
  const wheel = (props: object) =>
    surface.fire("wheel", {
      deltaX: 0,
      deltaY: 0,
      deltaMode: 0,
      clientX: 300,
      clientY: 250,
      ...props,
    });
  return {
    document,
    surface,
    browser,
    calls,
    state,
    detach,
    at,
    onHandle,
    wheel,
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("attachEditInput wheel", () => {
  it("pans on a plain wheel and settles once it is still", () => {
    const h = setup();
    const event = h.wheel({ deltaX: 5, deltaY: 30 });
    h.wheel({ deltaY: 10 });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(h.calls).toEqual(["pan -5 -30", "pan 0 -10"]);
    vi.advanceTimersByTime(WHEEL_SETTLE_MS);
    expect(h.calls.slice(2)).toEqual(["settle"]);
  });

  it("pans sideways with Shift", () => {
    const h = setup();
    h.wheel({ deltaY: 30, shiftKey: true });
    expect(h.calls).toEqual(["pan -30 0"]);
  });

  it("pans and zooms with a wheel that scrolls by the page", () => {
    const h = setup();
    h.wheel({ deltaY: 1, deltaMode: 2 });
    h.wheel({ deltaY: 1, deltaMode: 2, ctrlKey: true });
    expect(h.calls).toEqual(["pan 0 -600", "zoom 200 200 0.7788"]);
  });

  it("zooms at the pointer with Ctrl or Cmd", () => {
    const h = setup();
    h.wheel({ deltaY: -10, ctrlKey: true });
    h.wheel({ deltaY: 10, metaKey: true });
    expect(h.calls).toEqual(["zoom 200 200 1.1052", "zoom 200 200 0.9048"]);
  });
});

describe("attachEditInput tap", () => {
  const touch = { pointerType: "touch" };

  it("reports one finger that lifts about where it landed", () => {
    const h = setup();
    h.surface.fire("pointerdown", h.at(200, 200, touch));
    h.document.fire("pointermove", h.at(205, 200, touch));
    h.document.fire("pointerup", h.at(205, 200, touch));
    expect(h.calls.filter((c) => c === "tap")).toHaveLength(1);
  });

  it("does not report a pan, even one that comes back", () => {
    const h = setup();
    h.surface.fire("pointerdown", h.at(200, 200, touch));
    h.document.fire("pointermove", h.at(230, 200, touch));
    h.document.fire("pointermove", h.at(200, 200, touch));
    h.document.fire("pointerup", h.at(200, 200, touch));
    expect(h.calls).not.toContain("tap");
  });

  it("does not report a pinch, a cancelled touch or a handle", () => {
    const h = setup();
    const second = { ...touch, pointerId: 2, isPrimary: false };
    h.surface.fire("pointerdown", h.at(200, 200, touch));
    h.surface.fire("pointerdown", h.at(300, 200, second));
    h.document.fire("pointerup", h.at(300, 200, second));
    h.document.fire("pointerup", h.at(200, 200, touch));
    h.surface.fire("pointerdown", h.at(200, 200, touch));
    h.document.fire("pointercancel", h.at(200, 200, touch));
    h.surface.fire("pointerdown", h.at(200, 200, { ...touch, ...h.onHandle }));
    h.document.fire("pointerup", h.at(200, 200, touch));
    expect(h.calls).not.toContain("tap");
  });

  it("does not report Space or a middle click", () => {
    const h = setup();
    h.surface.fire("pointerdown", h.at(200, 200, { button: 1 }));
    h.document.fire("pointerup", h.at(200, 200, { button: 1 }));
    h.state.space = true;
    h.surface.fire("pointerdown", h.at(200, 200));
    h.document.fire("pointerup", h.at(200, 200));
    expect(h.calls).not.toContain("tap");
  });
});

describe("attachEditInput mouse", () => {
  it("leaves a plain drag alone, on a handle or off it", () => {
    const h = setup();
    for (const more of [{}, h.onHandle]) {
      const event = h.surface.fire("pointerdown", h.at(200, 200, more));
      h.document.fire("pointermove", h.at(250, 200));
      h.document.fire("pointerup", h.at(250, 200));
      expect(event.stopPropagation).not.toHaveBeenCalled();
    }
    expect(h.calls).toEqual([]);
  });

  it("pans with the middle button or Space, keeping it from a handle", () => {
    for (const space of [true, false]) {
      const h = setup();
      h.state.space = space;
      const more = { ...h.onHandle, button: space ? 0 : 1 };
      const event = h.surface.fire("pointerdown", h.at(200, 200, more));
      expect(event.stopPropagation).toHaveBeenCalled();
      // Letting go of Space does not end the pan.
      h.state.space = false;
      h.document.fire("pointermove", h.at(210, 190));
      h.document.fire("pointerup", h.at(210, 190));
      h.document.fire("pointermove", h.at(300, 300));
      expect(h.calls).toEqual(["panning", "pan 10 -10", "idle", "settle"]);
    }
  });

  it("holds the camera still while a handle is dragged", () => {
    const h = setup();
    h.state.dragging = true;
    h.state.space = true;
    const event = h.wheel({ deltaY: 30 });
    h.surface.fire("pointerdown", h.at(200, 200, { button: 1 }));
    h.document.fire("pointermove", h.at(250, 200));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(h.calls).toEqual([]);
  });
});

describe("attachEditInput touch", () => {
  const finger = (id: number) => ({
    pointerType: "touch",
    pointerId: id,
    isPrimary: id === 1,
  });

  it("pans with one finger, but leaves a handle to the first finger", () => {
    const h = setup();
    const onHandle = { ...finger(1), ...h.onHandle };
    h.surface.fire("pointerdown", h.at(200, 200, onHandle));
    h.document.fire("pointermove", h.at(220, 200, finger(1)));
    expect(h.calls).toEqual([]);
    h.surface.fire("pointerdown", h.at(200, 200, finger(1)));
    h.document.fire("pointermove", h.at(220, 200, finger(1)));
    expect(h.calls).toEqual(["panning", "pan 20 0"]);
  });

  it("pinches about the midpoint, then carries on with one finger", () => {
    const h = setup();
    h.surface.fire("pointerdown", h.at(200, 250, finger(1)));
    // The second finger may land on a handle: it still pinches.
    const second = h.surface.fire(
      "pointerdown",
      h.at(300, 250, { ...finger(2), ...h.onHandle }),
    );
    expect(second.stopPropagation).toHaveBeenCalled();
    h.surface.fire("pointerdown", h.at(500, 500, finger(3)));
    h.document.fire("pointermove", h.at(400, 250, finger(2)));
    h.document.fire("pointerup", h.at(200, 250, finger(1)));
    h.document.fire("pointermove", h.at(410, 250, finger(2)));
    h.document.fire("pointercancel", h.at(410, 250, finger(2)));
    expect(h.calls).toEqual([
      "panning",
      "zoom 150 200 2",
      "pan 50 0",
      "pan 10 0",
      "idle",
      "settle",
    ]);
  });
});

describe("attachEditInput in a pinch-zoomed browser", () => {
  it("leaves touches and the wheel to the browser until it is back", () => {
    const h = setup();
    expect(h.surface.style.touchAction).toBe("none");
    h.browser.scale = 2;
    h.browser.fire("resize", {});
    expect(h.surface.style.touchAction).toBe("pan-x pan-y pinch-zoom");
    const touch = { pointerType: "touch" };
    const down = h.surface.fire("pointerdown", h.at(200, 200, touch));
    const wheel = h.wheel({ deltaY: 10 });
    expect(down.preventDefault).not.toHaveBeenCalled();
    expect(wheel.preventDefault).not.toHaveBeenCalled();
    expect(h.calls).toEqual([]);

    h.browser.scale = 1;
    h.browser.fire("resize", {});
    h.wheel({ deltaY: 10 });
    expect(h.calls).toEqual(["pan 0 -10"]);
  });
});

describe("attachEditInput detaching", () => {
  it("removes every listener and ends a pan", () => {
    const h = setup();
    h.wheel({ deltaY: 1 });
    h.surface.fire("pointerdown", h.at(200, 200, { button: 1 }));
    h.calls.length = 0;
    h.detach();
    expect(h.calls).toEqual(["idle", "settle"]);
    expect(h.surface.count() + h.document.count()).toBe(0);
    expect(h.browser.count()).toBe(0);
    expect(h.surface.style.touchAction).toBe("auto");
    vi.advanceTimersByTime(WHEEL_SETTLE_MS);
    expect(h.calls.length).toBe(2);
  });
});
