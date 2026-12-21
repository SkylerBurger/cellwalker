import { describe, expect, it } from "vitest";
import {
  collectCellIds,
  ensureCellIds,
  newCellId,
  type RandomBytes,
} from "./cell-ids.js";
import { deepFreeze, makeDoc, narrow, rect, view } from "./test-helpers.js";

/** Yields the given 8-byte chunks in order, then repeats the last one. */
function scripted(...chunks: number[][]): RandomBytes {
  let i = 0;
  return () => Uint8Array.from(chunks[Math.min(i++, chunks.length - 1)]!);
}

describe("newCellId", () => {
  it("is c- plus 8 base36 characters", () => {
    for (let i = 0; i < 50; i++) {
      expect(newCellId(new Set())).toMatch(/^c-[0-9a-z]{8}$/);
    }
  });

  it("maps bytes to base36 characters", () => {
    expect(newCellId(new Set(), scripted([0, 1, 10, 35, 36, 37, 71, 72]))).toBe(
      "c-01az01z0",
    );
  });

  it("retries on collision", () => {
    const taken = new Set(["c-00000000"]);
    const random = scripted([0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1, 1]);
    expect(newCellId(taken, random)).toBe("c-11111111");
  });

  it("skips biased bytes", () => {
    const random = scripted(
      [255, 0, 0, 0, 0, 0, 0, 0],
      [2, 2, 2, 2, 2, 2, 2, 2],
    );
    expect(newCellId(new Set(), random)).toBe("c-22222222");
  });
});

describe("ensureCellIds", () => {
  const pages = [narrow("a.png"), narrow("b.png")];

  it("returns the same object when every cell has an id", () => {
    const d = deepFreeze(
      makeDoc(pages, [
        view(["a.png"], [rect(0, 0, 1, 1, { id: "x" })]),
        view(["b.png"], []),
      ]),
    );
    expect(ensureCellIds(d)).toBe(d);
  });

  it("fills missing ids, keeps existing ones and untouched views", () => {
    const d = deepFreeze(
      makeDoc(pages, [
        view(["a.png"], [rect(0, 0, 1, 1, { id: "keep" }), rect(0, 0, 1, 1)]),
        view(["b.png"], [rect(0, 0, 1, 1, { id: "other" })]),
      ]),
    );
    const out = ensureCellIds(d);
    expect(out).not.toBe(d);
    expect(out.views[0]!.cells[0]).toBe(d.views[0]!.cells[0]);
    expect(out.views[0]!.cells[1]!.id).toMatch(/^c-[0-9a-z]{8}$/);
    expect(out.views[1]).toBe(d.views[1]);
  });

  it("gives every cell a distinct id, even when random collides", () => {
    const d = makeDoc(pages, [
      view(["a.png"], [rect(0, 0, 1, 1), rect(0, 0, 1, 1)]),
      view(["b.png"], [rect(0, 0, 1, 1, { id: "c-00000000" })]),
    ]);
    const random = scripted(
      [0, 0, 0, 0, 0, 0, 0, 0],
      [1, 1, 1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1, 1, 1],
      [2, 2, 2, 2, 2, 2, 2, 2],
    );
    const out = ensureCellIds(d, random);
    const ids = out.views.flatMap((v) => v.cells.map((c) => c.id));
    expect(ids).toEqual(["c-11111111", "c-22222222", "c-00000000"]);
  });

  it("preserves unknown keys on cells, views and the walkthrough", () => {
    const d = makeDoc(
      pages,
      [
        view(["a.png"], [rect(0, 0, 1, 1, { label: "L", extra: { n: 1 } })], {
          v: 2,
        }),
      ],
      { top: true },
    );
    const out = ensureCellIds(d);
    expect(out).toMatchObject({ top: true });
    expect(out.views[0]).toMatchObject({ v: 2 });
    expect(out.views[0]!.cells[0]).toMatchObject({
      label: "L",
      extra: { n: 1 },
      shape: { type: "rect" },
      id: expect.any(String) as string,
    });
  });

  it("re-ids later duplicates and keeps the first", () => {
    const d = deepFreeze(
      makeDoc(pages, [
        view(
          ["a.png"],
          [rect(0, 0, 1, 1, { id: "dup" }), rect(0, 0, 1, 1, { id: "dup" })],
        ),
        view(["b.png"], [rect(0, 0, 1, 1, { id: "dup" })]),
      ]),
    );
    const out = ensureCellIds(d);
    expect(out.views[0]!.cells[0]).toBe(d.views[0]!.cells[0]);
    const ids = out.views.flatMap((v) => v.cells.map((c) => c.id));
    expect(ids[0]).toBe("dup");
    expect(new Set(ids).size).toBe(3);
    expect(ensureCellIds(out)).toBe(out);
  });

  it("collectCellIds spans all views", () => {
    const d = makeDoc(pages, [
      view(["a.png"], [rect(0, 0, 1, 1, { id: "a" })]),
      view(["b.png"], [rect(0, 0, 1, 1, { id: "b" }), rect(0, 0, 1, 1)]),
    ]);
    expect([...collectCellIds(d)].sort()).toEqual(["a", "b"]);
  });
});
