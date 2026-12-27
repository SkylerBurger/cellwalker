import { describe, expect, it } from "vitest";
import {
  placeTooltip,
  TOOLTIP_GAP,
  TOOLTIP_MARGIN,
} from "./tooltip-position.js";

const viewport = { width: 1000, height: 600 };
const tooltip = { width: 100, height: 30 };
const button = (left: number, top: number) => ({
  left,
  top,
  width: 40,
  height: 40,
});

describe("placeTooltip", () => {
  it("centres the tooltip below the button", () => {
    expect(placeTooltip(button(500, 100), tooltip, viewport)).toEqual({
      left: 470,
      top: 140 + TOOLTIP_GAP,
    });
  });

  it("stays inside the left and right edges", () => {
    expect(placeTooltip(button(0, 100), tooltip, viewport).left).toBe(
      TOOLTIP_MARGIN,
    );
    expect(placeTooltip(button(960, 100), tooltip, viewport).left).toBe(
      1000 - 100 - TOOLTIP_MARGIN,
    );
  });

  it("goes above the button when there is no room below", () => {
    expect(placeTooltip(button(500, 550), tooltip, viewport).top).toBe(
      550 - TOOLTIP_GAP - 30,
    );
  });

  it("stays below when there is no room above either", () => {
    const short = { width: 1000, height: 60 };
    expect(placeTooltip(button(500, 10), tooltip, short).top).toBe(
      50 + TOOLTIP_GAP,
    );
  });

  it("keeps the start of a tooltip wider than the window visible", () => {
    const wide = { width: 1200, height: 30 };
    expect(placeTooltip(button(500, 100), wide, viewport).left).toBe(
      TOOLTIP_MARGIN,
    );
  });

  describe("on the right", () => {
    it("centres the tooltip beside the button", () => {
      expect(placeTooltip(button(10, 100), tooltip, viewport, "right")).toEqual(
        { left: 50 + TOOLTIP_GAP, top: 105 },
      );
    });

    it("stays inside the top and bottom edges", () => {
      const tall = { width: 100, height: 80 };
      expect(placeTooltip(button(10, 0), tall, viewport, "right").top).toBe(
        TOOLTIP_MARGIN,
      );
      expect(placeTooltip(button(10, 560), tall, viewport, "right").top).toBe(
        600 - 80 - TOOLTIP_MARGIN,
      );
    });

    it("goes below when there is no room on the right", () => {
      const anchor = button(900, 100);
      expect(placeTooltip(anchor, tooltip, viewport, "right")).toEqual(
        placeTooltip(anchor, tooltip, viewport),
      );
    });
  });
});
