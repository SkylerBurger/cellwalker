import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  type BadgePreferences,
} from "../state/preferences.js";
import { badgeFootprint, badgeOuterRadius, badgeStyle } from "./badge-style.js";
import {
  BADGE_INSET_PX,
  badgeAnchor,
  layoutBadges,
  type BadgeSlot,
} from "./badges.js";
import { shapeOutline } from "./outline.js";

const anchorOf = (shape: Parameters<typeof shapeOutline>[0], w = 2) => {
  const outline = shapeOutline(shape, w);
  if (!outline) throw new Error("no outline");
  return badgeAnchor(outline);
};

describe("badgeAnchor", () => {
  it("is a rect's top-left", () => {
    expect(anchorOf({ type: "rect", x: 0.2, y: 0.3, w: 0.4, h: 0.1 })).toEqual([
      0.2, 0.3,
    ]);
  });

  it("uses the normalised corner for a negative-size rect", () => {
    expect(
      anchorOf({ type: "rect", x: 0.75, y: 0.5, w: -0.5, h: -0.25 }),
    ).toEqual([0.25, 0.25]);
  });

  it("is the bounding box corner of a concave, slanted polygon", () => {
    // The min x and min y come from different points.
    expect(
      anchorOf({
        type: "polygon",
        points: [
          [0.5, 0.2],
          [0.9, 0.6],
          [0.5, 0.5],
          [0.1, 0.8],
        ],
      }),
    ).toEqual([0.1, 0.2]);
  });

  it("is the view's top-left for a full shape", () => {
    expect(anchorOf({ type: "full" }, 1.5)).toEqual([0, 0]);
  });
});

describe("layoutBadges", () => {
  const slot = (cell: number, x: number, y: number): BadgeSlot => ({
    cell,
    anchor: [x, y],
    width: 20,
    height: 20,
  });
  const at = (m: Map<number, [number, number]>, c: number) => m.get(c);

  it("leaves non-colliding badges unchanged", () => {
    const m = layoutBadges([slot(0, 0, 0), slot(1, 100, 0), slot(2, 0, 50)], 1);
    expect([at(m, 0), at(m, 1), at(m, 2)]).toEqual([
      [0, 0],
      [100, 0],
      [0, 50],
    ]);
  });

  it("slides a second badge at the same anchor to the right", () => {
    const m = layoutBadges([slot(0, 5, 5), slot(1, 5, 5)], 1);
    expect(at(m, 0)).toEqual([5, 5]);
    expect(at(m, 1)).toEqual([25, 5]);
  });

  it("chains three badges", () => {
    const m = layoutBadges([slot(0, 0, 0), slot(1, 0, 0), slot(2, 0, 0)], 1);
    expect([at(m, 1), at(m, 2)]).toEqual([
      [20, 0],
      [40, 0],
    ]);
  });

  it("keeps moving past a third badge it is pushed into", () => {
    // Badge 2 starts at 10, overlapping 0 (0..20), is pushed to 20, which
    // overlaps badge 1 (15..35), so it goes on to 35.
    const m = layoutBadges([slot(0, 0, 0), slot(1, 15, 0), slot(2, 10, 0)], 1);
    expect(at(m, 1)).toEqual([20, 0]);
    expect(at(m, 2)).toEqual([40, 0]);
    const n = layoutBadges([slot(0, 0, 0), slot(1, 20, 0), slot(2, 10, 0)], 1);
    expect(at(n, 2)).toEqual([40, 0]);
  });

  it("depends on zoom", () => {
    const slots = [slot(0, 0, 0), slot(1, 10, 0)];
    expect(at(layoutBadges(slots, 1), 1)).toEqual([20, 0]);
    expect(at(layoutBadges(slots, 4), 1)).toEqual([10, 0]);
  });

  it("does not move badges that only touch", () => {
    const m = layoutBadges([slot(0, 0, 0), slot(1, 20, 0), slot(2, 0, 20)], 1);
    expect(at(m, 1)).toEqual([20, 0]);
    expect(at(m, 2)).toEqual([0, 20]);
  });

  it("is decided by index order, not position", () => {
    const m = layoutBadges([slot(0, 10, 0), slot(1, 0, 0)], 1);
    expect(at(m, 0)).toEqual([10, 0]);
    expect(at(m, 1)).toEqual([30, 0]);
  });
});

describe("layoutBadges with drawn badges", () => {
  const looks: Record<string, Partial<BadgePreferences>> = {
    default: {},
    custom: { normalColor: "#ffff00", selectedColor: "#000080" },
    "selected color only": { selectedColor: "#ffffff" },
    "high contrast": { highContrast: true },
  };
  const cases = (["small", "medium", "large"] as const).flatMap((size) =>
    Object.entries(looks).map(([name, look]) => ({ size, name, look })),
  );

  it.each(cases)("never overlaps them: $size, $name", ({ size, look }) => {
    const preferences = { ...DEFAULT_PREFERENCES.badges, size, ...look };
    const footprint = badgeFootprint(preferences);
    const zoom = 2;
    const slots = [0, 1, 2, 3].map((cell) => ({
      cell,
      anchor: [5, 5] as const,
      width: footprint,
      height: footprint,
    }));
    const positions = layoutBadges(slots, zoom);
    for (const selectedCell of [0, 1, 2, 3]) {
      // The painted extent of each badge, in screen pixels.
      const boxes = [...positions].map(([cell, [x, y]]) => {
        const style = badgeStyle(preferences, cell === selectedCell);
        const outer = badgeOuterRadius(style);
        const centre = BADGE_INSET_PX + style.radius;
        return {
          left: x * zoom + centre - outer,
          right: x * zoom + centre + outer,
          top: y * zoom + centre - outer,
          bottom: y * zoom + centre + outer,
        };
      });
      boxes.forEach((a, i) => {
        // Nothing is painted above or left of the anchor.
        expect(a.left).toBeGreaterThanOrEqual(5 * zoom);
        expect(a.top).toBeGreaterThanOrEqual(5 * zoom);
        for (const b of boxes.slice(i + 1)) {
          const apart =
            a.right <= b.left ||
            b.right <= a.left ||
            a.bottom <= b.top ||
            b.bottom <= a.top;
          expect(apart).toBe(true);
        }
      });
    }
  });
});
