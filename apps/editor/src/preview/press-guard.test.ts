import { describe, expect, it } from "vitest";
import { attachPressGuard } from "./press-guard.js";

function setup() {
  const target = new EventTarget();
  const clock = { now: 1000 };
  const guard = attachPressGuard(target, () => clock.now);
  const seen: string[] = [];
  for (const type of ["pointerdown", "mousedown", "click", "dblclick"])
    target.addEventListener(type, () => seen.push(type));
  /** Whether the browser may still do what the event usually does. */
  const send = (type: string, detail = 1) =>
    target.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), { detail }),
    );
  return { clock, guard, seen, send };
}

describe("attachPressGuard", () => {
  it("lets presses through until it is armed", () => {
    const { seen, send } = setup();
    expect(send("pointerdown")).toBe(true);
    send("mousedown");
    send("click");
    expect(seen).toEqual(["pointerdown", "mousedown", "click"]);
  });

  it("ignores a whole press just after it is armed", () => {
    const { clock, guard, seen, send } = setup();
    guard.arm();
    clock.now += 150;
    for (const type of ["pointerdown", "mousedown", "click", "dblclick"])
      expect(send(type)).toBe(false);
    expect(seen).toEqual([]);
  });

  it("ignores the click of an ignored press that is released late", () => {
    const { clock, guard, seen, send } = setup();
    guard.arm();
    clock.now += 390;
    send("pointerdown");
    clock.now += 500;
    send("click");
    expect(seen).toEqual([]);
  });

  it("lets the next press through after a moment", () => {
    const { clock, guard, seen, send } = setup();
    guard.arm();
    clock.now += 100;
    send("pointerdown");
    clock.now += 300;
    send("pointerdown");
    send("click");
    expect(seen).toEqual(["pointerdown", "click"]);
  });

  it("lets keyboard clicks through", () => {
    const { guard, seen, send } = setup();
    guard.arm();
    send("pointerdown");
    send("click", 0);
    expect(seen).toEqual(["click"]);
  });

  it("stops when detached", () => {
    const { guard, seen, send } = setup();
    guard.arm();
    guard.detach();
    send("pointerdown");
    expect(seen).toEqual(["pointerdown"]);
  });
});
