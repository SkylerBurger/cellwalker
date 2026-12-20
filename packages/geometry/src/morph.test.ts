import { describe, expect, test } from "vitest";
import {
  alignPolygons,
  interpolate,
  polygonArea,
  rectToPolygon,
  resamplePolygon,
  signedPolygonArea,
  type Point,
} from "./index.js";

const square: Point[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

function expectPoints(actual: Point[], expected: Point[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(expected[i]![0], 9);
    expect(y).toBeCloseTo(expected[i]![1], 9);
  });
}

describe("resamplePolygon", () => {
  test("square to 4 points keeps the corners", () => {
    expectPoints(resamplePolygon(square, 4), square);
  });

  test("square to 8 points adds the edge midpoints", () => {
    expectPoints(resamplePolygon(square, 8), [
      [0, 0],
      [2, 0],
      [4, 0],
      [4, 2],
      [4, 4],
      [2, 4],
      [0, 4],
      [0, 2],
    ]);
  });

  test("even samples can miss the corners of a non-square rect", () => {
    // 6x2 rect, perimeter 16, spacing 4: samples at distances 0, 4, 8, 12.
    const rect: Point[] = [
      [0, 0],
      [6, 0],
      [6, 2],
      [0, 2],
    ];
    expectPoints(resamplePolygon(rect, 4), [
      [0, 0],
      [4, 0],
      [6, 2],
      [2, 2],
    ]);
    // Corner (6,0) is at distance 6 and (0,2) at 14: both are missed. Only
    // (6,2), at distance 8, happens to be sampled.
    const out = resamplePolygon(rect, 4);
    expect(out.some(([x, y]) => x === 6 && y === 0)).toBe(false);
    expect(out.some(([x, y]) => x === 0 && y === 2)).toBe(false);
  });

  test("spaces points equally by distance along the outline", () => {
    // Right triangle 3-4-5, perimeter 12, n = 6, spacing 2.
    const tri: Point[] = [
      [0, 0],
      [3, 0],
      [3, 4],
    ];
    expectPoints(resamplePolygon(tri, 6), [
      [0, 0],
      [2, 0],
      [3, 1],
      [3, 3],
      [2.4, 3.2], // 1 along the hypotenuse from (3,4) toward (0,0)
      [1.2, 1.6], // 3 along the hypotenuse
    ]);
  });

  test("keeps the start point and direction", () => {
    const ccw: Point[] = [
      [0, 0],
      [0, 4],
      [4, 4],
      [4, 0],
    ];
    const out = resamplePolygon(ccw, 8);
    expect(out[0]).toEqual([0, 0]);
    expectPoints(out.slice(0, 3), [
      [0, 0],
      [0, 2],
      [0, 4],
    ]);
    // A rotated start begins at that vertex.
    const rotated: Point[] = [square[2]!, square[3]!, square[0]!, square[1]!];
    expect(resamplePolygon(rotated, 4)[0]).toEqual([4, 4]);
  });

  test("tolerates duplicate consecutive points", () => {
    const dup: Point[] = [
      [0, 0],
      [4, 0],
      [4, 0],
      [4, 4],
      [4, 4],
      [0, 4],
      [0, 0],
    ];
    const out = resamplePolygon(dup, 8);
    expectPoints(out, resamplePolygon(square, 8));
    for (const [x, y] of out) {
      expect(Number.isNaN(x) || Number.isNaN(y)).toBe(false);
    }
  });

  test("does not mutate or alias the input", () => {
    const input: Point[] = square.map(([x, y]): Point => [x, y]);
    const out = resamplePolygon(input, 4);
    expect(input).toEqual(square);
    expect(out[0]).not.toBe(input[0]);
  });

  test("throws RangeError for invalid input", () => {
    expect(() => resamplePolygon(square.slice(0, 2), 4)).toThrow(RangeError);
    expect(() => resamplePolygon(square, 2)).toThrow(RangeError);
    expect(() => resamplePolygon(square, 4.5)).toThrow(RangeError);
    expect(() => resamplePolygon(square, NaN)).toThrow(RangeError);
    expect(() =>
      resamplePolygon(
        [
          [0, 0],
          [NaN, 0],
          [1, 1],
        ],
        4,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resamplePolygon(
        [
          [0, 0],
          [Infinity, 0],
          [1, 1],
        ],
        4,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resamplePolygon(
        [
          [1, 1],
          [1, 1],
          [1, 1],
        ],
        4,
      ),
    ).toThrow(RangeError);
  });
});

describe("interpolate", () => {
  const a: Point[] = [
    [0, 0],
    [4, 0],
    [4, 4],
  ];
  const b: Point[] = [
    [2, 2],
    [8, 0],
    [4, 10],
  ];

  test("returns the inputs' coordinates at 0 and 1", () => {
    expect(interpolate(a, b, 0)).toEqual(a);
    expect(interpolate(a, b, 1)).toEqual(b);
  });

  test("blends linearly at 0.5", () => {
    expect(interpolate(a, b, 0.5)).toEqual([
      [1, 1],
      [6, 0],
      [4, 7],
    ]);
  });

  test("clamps t below 0 and above 1", () => {
    expect(interpolate(a, b, -3)).toEqual(a);
    expect(interpolate(a, b, 7)).toEqual(b);
    expect(interpolate(a, b, -Infinity)).toEqual(a);
    expect(interpolate(a, b, Infinity)).toEqual(b);
  });

  test("returns new arrays and does not mutate the inputs", () => {
    const aCopy = a.map(([x, y]) => [x, y]);
    const bCopy = b.map(([x, y]) => [x, y]);
    for (const t of [0, 0.5, 1]) {
      const out = interpolate(a, b, t);
      expect(out).not.toBe(a);
      expect(out).not.toBe(b);
      for (let i = 0; i < out.length; i++) {
        expect(out[i]).not.toBe(a[i]);
        expect(out[i]).not.toBe(b[i]);
      }
    }
    expect(a).toEqual(aCopy);
    expect(b).toEqual(bCopy);
  });

  test("throws RangeError for invalid input", () => {
    expect(() => interpolate(a, b.slice(0, 2), 0.5)).toThrow(RangeError);
    expect(() => interpolate(a.slice(0, 2), b.slice(0, 2), 0.5)).toThrow(
      RangeError,
    );
    expect(() => interpolate([], [], 0.5)).toThrow(RangeError);
    expect(() => interpolate(a, b, NaN)).toThrow(RangeError);
  });
});

describe("alignPolygons", () => {
  const wide: Point[] = [
    [0, 0],
    [8, 0],
    [8, 2],
    [0, 2],
  ];
  const tall: Point[] = [
    [0, 0],
    [2, 0],
    [2, 8],
    [0, 8],
  ];
  // Four corners vs five, six, and so on: asymmetric so each best shift is unique.
  const rect: Point[] = [
    [0, 0],
    [10, 0],
    [10, 6],
    [0, 6],
  ];
  const triangle: Point[] = [
    [2, 1],
    [9, 2],
    [4, 8],
  ];
  const pentagon: Point[] = [
    [3, 0],
    [8, 3],
    [6, 8],
    [1, 7],
    [0, 3],
  ];
  const hexagon: Point[] = [
    [3, 0],
    [9, 1],
    [12, 5],
    [8, 9],
    [2, 8],
    [0, 4],
  ];
  const lShape: Point[] = [
    [0, 0],
    [6, 0],
    [6, 2],
    [2, 2],
    [2, 6],
    [0, 6],
  ];

  const rotate = (pts: Point[], k: number): Point[] => [
    ...pts.slice(k),
    ...pts.slice(0, k),
  ];
  const shift = (pts: Point[], dx: number, dy: number): Point[] =>
    pts.map(([x, y]): Point => [x + dx, y + dy]);
  const perimeter = (pts: Point[]): number =>
    pts.reduce((sum, [x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length]!;
      return sum + Math.hypot(nx - x, ny - y);
    }, 0);

  /** Every vertex of `vertices` appears exactly, in order, in `outline`. */
  function expectVerticesInOrder(outline: Point[], vertices: Point[]): void {
    const start = outline.findIndex(
      ([x, y]) => x === vertices[0]![0] && y === vertices[0]![1],
    );
    expect(start).toBeGreaterThanOrEqual(0);
    let k = 0;
    for (let i = 0; i < outline.length && k < vertices.length; i++) {
      const [x, y] = outline[(start + i) % outline.length]!;
      if (x === vertices[k]![0] && y === vertices[k]![1]) k++;
    }
    expect(k).toBe(vertices.length);
  }

  function expectValidAlignment(a: Point[], b: Point[]): void {
    const { from, to } = alignPolygons(a, b);
    expect(from.length).toBe(to.length);
    expect(from.length).toBeGreaterThanOrEqual(Math.max(a.length, b.length));
    expect(from.length).toBeLessThanOrEqual(a.length + b.length);
    expect(from[0]).toEqual(a[0]);
    expectVerticesInOrder(from, a);
    expectVerticesInOrder(to, b);
    expect(signedPolygonArea(from)).toBeCloseTo(signedPolygonArea(a), 9);
    expect(signedPolygonArea(to)).toBeCloseTo(signedPolygonArea(b), 9);
    // Same vertices in order plus the same perimeter means the extra points
    // lie on the original edges.
    expect(perimeter(from)).toBeCloseTo(perimeter(a), 9);
    expect(perimeter(to)).toBeCloseTo(perimeter(b), 9);
  }

  /** Pairs compare equal within float tolerance. */
  function expectSameAlignment(
    actual: { from: Point[]; to: Point[] },
    expected: { from: Point[]; to: Point[] },
    offset: Point = [0, 0],
  ): void {
    expectPoints(actual.from, expected.from);
    expectPoints(
      actual.to,
      expected.to.map(([x, y]): Point => [x + offset[0], y + offset[1]]),
    );
  }

  test("wide rect to tall rect pairs matching corners and stays a rect", () => {
    const { from, to } = alignPolygons(wide, tall);
    expect(from).toEqual(wide);
    expect(to).toEqual(tall);
    // At t the corners are (0,0), (8-6t,0), (8-6t,2+6t), (0,2+6t).
    expectPoints(interpolate(from, to, 0.5), [
      [0, 0],
      [5, 0],
      [5, 5],
      [0, 5],
    ]);
    for (const t of [0.25, 0.5, 0.75]) {
      const [p0, p1, p2, p3] = interpolate(from, to, t) as [
        Point,
        Point,
        Point,
        Point,
      ];
      expect(p1[0]).toBeCloseTo(8 - 6 * t, 9);
      expect(p2[1]).toBeCloseTo(2 + 6 * t, 9);
      expect(p0[0]).toBeCloseTo(p3[0], 9);
      expect(p1[0]).toBeCloseTo(p2[0], 9);
      expect(p0[1]).toBeCloseTo(p1[1], 9);
      expect(p2[1]).toBeCloseTo(p3[1], 9);
    }
  });

  test("opposite winding gives the same pairing", () => {
    expect(alignPolygons(wide, [...tall].reverse())).toEqual(
      alignPolygons(wide, tall),
    );
    expect(alignPolygons(rect, [...pentagon].reverse())).toEqual(
      alignPolygons(rect, pentagon),
    );
    // Reversing a instead keeps a's direction in `from` and reverses b.
    const { from, to } = alignPolygons([...rect].reverse(), pentagon);
    expect(from[0]).toEqual(rect[3]);
    expect(signedPolygonArea(from)).toBeLessThan(0);
    expect(signedPolygonArea(to)).toBeLessThan(0);
  });

  test("rotating b's start vertex gives the same pairing", () => {
    for (let k = 1; k < 4; k++) {
      expectSameAlignment(
        alignPolygons(wide, rotate(tall, k)),
        alignPolygons(wide, tall),
      );
    }
    const expected = alignPolygons(rect, pentagon);
    for (let k = 1; k < pentagon.length; k++) {
      expectSameAlignment(alignPolygons(rect, rotate(pentagon, k)), expected);
    }
  });

  test("moving b far away gives the same pairing", () => {
    expectSameAlignment(
      alignPolygons(wide, shift(tall, 100, 50)),
      alignPolygons(wide, tall),
      [100, 50],
    );
    expectSameAlignment(
      alignPolygons(rect, shift(pentagon, 100, 50)),
      alignPolygons(rect, pentagon),
      [100, 50],
    );
  });

  test("rect to triangle, rect to hexagon, L-shape to pentagon", () => {
    expectValidAlignment(rect, triangle);
    expectValidAlignment(rect, hexagon);
    expectValidAlignment(lShape, pentagon);
    expectValidAlignment(triangle, rect);
    expect(polygonArea(lShape)).toBe(20);
    expect(polygonArea(alignPolygons(lShape, pentagon).from)).toBeCloseTo(
      20,
      9,
    );
  });

  test("a square to itself with an extra edge midpoint reduces both to the corners", () => {
    const withMid: Point[] = [
      [0, 0],
      [2, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    for (const [a, b] of [
      [square, withMid],
      [withMid, square],
    ] as [Point[], Point[]][]) {
      const { from, to } = alignPolygons(a, b);
      expect(from).toEqual(square);
      expect(to).toEqual(square);
    }
  });

  test("a coincident corner is merged into one exact pair on the different-count path", () => {
    const tri: Point[] = [
      [0, 0],
      [10, 0],
      [5, 8],
    ];
    const quad: Point[] = [
      [0, 0],
      [10, 0],
      [12, 8],
      [-2, 9],
    ];
    const { from, to } = alignPolygons(tri, quad);
    expect(from.length).toBeLessThan(tri.length + quad.length);
    // At least one shared corner is merged into a single exact pair.
    const merged = from.filter(
      ([x, y], k) =>
        ((x === 10 && y === 0) || (x === 0 && y === 0)) &&
        to[k]![0] === x &&
        to[k]![1] === y,
    );
    expect(merged.length).toBeGreaterThanOrEqual(1);
  });

  describe("redundant points", () => {
    const plain = rectToPolygon({ x: 0, y: 0, w: 0.2, h: 0.6 });
    const wideRect: Point[] = [
      [0, 0],
      [0.6, 0],
      [0.6, 0.2],
      [0, 0.2],
    ];
    const midEdge: Point[] = [
      [0, 0],
      [0.3, 0],
      [0.6, 0],
      [0.6, 0.2],
      [0, 0.2],
    ];
    const nearClose: Point[] = [
      [0, 0],
      [0.6, 0],
      [0.6, 0.2],
      [0, 0.2],
      [1e-12, 1e-12],
    ];
    const atZero: Point[] = [
      [0.3, 0],
      [0.6, 0],
      [0.6, 0.2],
      [0, 0.2],
      [0, 0],
    ];
    const many: Point[] = [
      [0, 0],
      [0.1, 0],
      [0.2, 0],
      [0.45, 0],
      [0.6, 0],
      [0.6, 0.2],
      [0.3, 0.2],
      [0, 0.2],
    ];
    const shift = (pts: Point[], dx: number, dy: number): Point[] =>
      pts.map(([x, y]): Point => [x + dx, y + dy]);

    function expectAxisRect(pts: Point[]): void {
      expect(pts).toHaveLength(4);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      expect(new Set(xs.map((v) => v.toFixed(9))).size).toBe(2);
      expect(new Set(ys.map((v) => v.toFixed(9))).size).toBe(2);
      for (let i = 0; i < 4; i++) {
        const p = pts[i]!;
        const q = pts[(i + 1) % 4]!;
        const axis = Math.min(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]));
        expect(axis).toBeLessThan(1e-9);
      }
    }

    test.each([
      ["a mid-edge point", midEdge],
      ["a near-duplicate closing point", nearClose],
      ["a redundant point at index 0", atZero],
      ["several points on one edge", many],
    ])("%s morphs like the plain rect", (_name, redundant) => {
      for (const [a, b] of [
        [redundant, plain],
        [plain, redundant],
      ] as [Point[], Point[]][]) {
        const { from, to } = alignPolygons(a, b);
        expect(from).toHaveLength(4);
        expect(to).toHaveLength(4);
        for (const t of [0.25, 0.5, 0.75]) {
          expectAxisRect(interpolate(from, to, t));
        }
      }
    });

    test("redundant shape and plain shape give the same pairs", () => {
      const ref = alignPolygons(wideRect, plain);
      for (const r of [midEdge, nearClose, many]) {
        expect(alignPolygons(r, plain)).toEqual(ref);
      }
      const back = alignPolygons(plain, wideRect);
      for (const r of [midEdge, nearClose, many]) {
        expect(alignPolygons(plain, r)).toEqual(back);
      }
    });

    test("is unaffected by where the polygon sits", () => {
      for (const r of [midEdge, nearClose, atZero, many]) {
        const { from, to } = alignPolygons(shift(r, 100, 50), plain);
        expect(from).toHaveLength(4);
        expect(to).toHaveLength(4);
        for (const t of [0.25, 0.5, 0.75]) {
          const mid = interpolate(from, to, t);
          expectAxisRect(mid);
        }
      }
    });

    test("a point clearly off the line is a real corner", () => {
      const bumped: Point[] = [
        [0, 0],
        [0.3, 0.01],
        [0.6, 0],
        [0.6, 0.2],
        [0, 0.2],
      ];
      const { from } = alignPolygons(bumped, plain);
      expect(from.length).toBeGreaterThanOrEqual(5);
      expect(from).toContainEqual([0.3, 0.01]);
    });

    test("a concave L-shape keeps all 6 corners", () => {
      const l: Point[] = [
        [0, 0],
        [4, 0],
        [4, 2],
        [2, 2],
        [2, 4],
        [0, 4],
      ];
      const { from, to } = alignPolygons(l, l);
      expect(from).toEqual(l);
      expect(to).toEqual(l);
    });

    test("a fold-back spike tip is kept", () => {
      const spike: Point[] = [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
        [0, 2],
        [0, 6],
        [0, 2],
      ];
      const { from } = alignPolygons(spike, square);
      expect(from).toContainEqual([0, 6]);
    });

    test("a zero-area collinear outline does not throw", () => {
      const line: Point[] = [
        [0, 0],
        [1, 0],
        [2, 0],
      ];
      expect(() => alignPolygons(line, square)).not.toThrow();
      expect(() => alignPolygons(square, line)).not.toThrow();
    });
  });

  test("a polygon aligned with itself is the identity", () => {
    for (const poly of [wide, rect, pentagon, lShape]) {
      const { from, to } = alignPolygons(poly, poly);
      expect(from).toEqual(poly);
      expect(to).toEqual(poly);
    }
  });

  test("drops consecutive duplicate points", () => {
    const dup: Point[] = [
      [0, 0],
      [0, 0],
      [8, 0],
      [8, 2],
      [8, 2],
      [0, 2],
      [0, 0],
    ];
    expect(alignPolygons(dup, tall)).toEqual(alignPolygons(wide, tall));
    expect(
      alignPolygons(rect, [...pentagon, pentagon[0]!, pentagon[0]!]),
    ).toEqual(alignPolygons(rect, pentagon));
  });

  test("does not mutate or alias the inputs", () => {
    for (const [a, b] of [
      [wide, tall],
      [rect, [...pentagon].reverse()],
      [rect, pentagon],
    ] as [Point[], Point[]][]) {
      const aCopy = a.map(([x, y]): Point => [x, y]);
      const bCopy = b.map(([x, y]): Point => [x, y]);
      const { from, to } = alignPolygons(a, b);
      expect(a).toEqual(aCopy);
      expect(b).toEqual(bCopy);
      for (const p of [...from, ...to]) {
        expect(a).not.toContain(p);
        expect(b).not.toContain(p);
      }
      expect(from).not.toBe(a);
      expect(to).not.toBe(b);
    }
  });

  test("throws RangeError for invalid input", () => {
    expect(() => alignPolygons(wide.slice(0, 2), tall)).toThrow(RangeError);
    expect(() => alignPolygons(wide, tall.slice(0, 2))).toThrow(RangeError);
    expect(() => alignPolygons([], tall)).toThrow(RangeError);
    const bad = (v: number): Point[] => [
      [0, 0],
      [v, 0],
      [1, 1],
    ];
    expect(() => alignPolygons(bad(NaN), tall)).toThrow(RangeError);
    expect(() => alignPolygons(wide, bad(Infinity))).toThrow(RangeError);
    // Too few distinct points once duplicates are dropped.
    const collapsed: Point[] = [
      [0, 0],
      [0, 0],
      [1, 1],
      [1, 1],
    ];
    expect(() => alignPolygons(collapsed, tall)).toThrow(RangeError);
    expect(() => alignPolygons(wide, collapsed)).toThrow(RangeError);
    expect(() =>
      alignPolygons(
        [
          [0, 0],
          [1, 1],
          [0, 0],
        ],
        tall,
      ),
    ).toThrow(RangeError);
    expect(() =>
      alignPolygons(
        [
          [2, 2],
          [2, 2],
          [2, 2],
        ],
        tall,
      ),
    ).toThrow(RangeError);
  });
});
