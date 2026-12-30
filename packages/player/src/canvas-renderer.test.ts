import { describe, expect, it } from "vitest";
import type { Point } from "@panelwalker/geometry";
import { layoutView, type PageSize } from "@panelwalker/geometry";
import {
  CanvasRenderer,
  type Frame,
  type ImageLookup,
  type PlaybackView,
} from "./index.js";

type Call =
  | { op: "fillRect"; args: number[]; fillStyle: string; alpha: number }
  | {
      op: "drawImage";
      image: unknown;
      args: number[];
      alpha: number;
    }
  | {
      op: "path";
      points: Point[];
      fillStyle: string;
      rule: string;
      alpha: number;
    };

/** Records what is drawn; just enough of the 2D context API. */
function makeFakeCanvas(options: { noContext?: boolean } = {}) {
  const calls: Call[] = [];
  const log: string[] = [];
  let path: Point[] = [];
  const ctx = {
    fillStyle: "#000000",
    globalAlpha: 1,
    fillRect(...args: number[]) {
      calls.push({
        op: "fillRect",
        args,
        fillStyle: ctx.fillStyle,
        alpha: ctx.globalAlpha,
      });
    },
    drawImage(image: unknown, ...args: number[]) {
      calls.push({ op: "drawImage", image, args, alpha: ctx.globalAlpha });
    },
    beginPath() {
      path = [];
    },
    moveTo(x: number, y: number) {
      path.push([x, y]);
    },
    lineTo(x: number, y: number) {
      path.push([x, y]);
    },
    closePath() {},
    fill(rule: string) {
      calls.push({
        op: "path",
        points: path,
        fillStyle: ctx.fillStyle,
        rule,
        alpha: ctx.globalAlpha,
      });
    },
  };
  const sizeWrites: string[] = [];
  let width = 300;
  let height = 150;
  const canvas = {
    get width() {
      return width;
    },
    set width(v: number) {
      width = v;
      sizeWrites.push("width");
    },
    get height() {
      return height;
    },
    set height(v: number) {
      height = v;
      sizeWrites.push("height");
    },
    getContext(type: string, attrs: unknown) {
      log.push(`${type}:${JSON.stringify(attrs)}`);
      return options.noContext ? null : ctx;
    },
  };
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    ctx,
    calls,
    log,
    sizeWrites,
  };
}

function makeView(
  files: string[],
  sizes: PageSize[],
  direction: "ltr" | "rtl" = "ltr",
): PlaybackView {
  return {
    viewIndex: 0,
    view: {} as PlaybackView["view"],
    files,
    layout: layoutView(sizes, direction),
  };
}

const SQUARE: PageSize = { width: 1000, height: 1000 };
const single = makeView(["a.jpg"], [SQUARE]);
const MASK: Point[] = [
  [0.25, 0.25],
  [0.75, 0.25],
  [0.75, 0.75],
];

function makeFrame(overrides: Partial<Frame> = {}): Frame {
  return {
    camera: { center: [0.5, 0.5], zoom: 100 },
    mask: MASK,
    background: "#112233",
    layers: [{ view: single, alpha: 1 }],
    ...overrides,
  };
}

const IMG_A = { name: "a" };
const IMG_B = { name: "b" };
const lookup =
  (map: Record<string, unknown>): ImageLookup =>
  (file) =>
    map[file] as CanvasImageSource | undefined;

function setup(viewport = { width: 200, height: 100 }, pixelRatio = 1) {
  const fake = makeFakeCanvas();
  const renderer = new CanvasRenderer(fake.canvas);
  renderer.resize(viewport, pixelRatio);
  return { ...fake, renderer };
}

const images = (c: Call[]) => c.filter((x) => x.op === "drawImage");

describe("CanvasRenderer setup", () => {
  it("requests an opaque 2d context", () => {
    const fake = makeFakeCanvas();
    new CanvasRenderer(fake.canvas);
    expect(fake.log).toEqual(['2d:{"alpha":false}']);
  });

  it("throws a clear error when there is no context", () => {
    const fake = makeFakeCanvas({ noContext: true });
    expect(() => new CanvasRenderer(fake.canvas)).toThrow(/2D context/);
  });

  it("throws when rendering before resize", () => {
    const fake = makeFakeCanvas();
    const renderer = new CanvasRenderer(fake.canvas);
    expect(() => renderer.render(makeFrame(), lookup({}))).toThrow(/resize/);
  });
});

describe("resize", () => {
  it("sizes the backing store by the pixel ratio", () => {
    const { canvas } = setup({ width: 200, height: 100 }, 2);
    expect([canvas.width, canvas.height]).toEqual([400, 200]);
  });

  it("rounds, and keeps at least 1x1", () => {
    const a = setup({ width: 100.4, height: 50.5 }, 1.5);
    expect([a.canvas.width, a.canvas.height]).toEqual([151, 76]);
    const b = setup({ width: 0.1, height: 0 }, 1);
    expect([b.canvas.width, b.canvas.height]).toEqual([1, 1]);
  });

  it("assigns sizes only when they change", () => {
    const { renderer, sizeWrites } = setup({ width: 200, height: 100 });
    expect(sizeWrites).toEqual(["width", "height"]);
    renderer.resize({ width: 200, height: 100 }, 1);
    expect(sizeWrites).toHaveLength(2);
    renderer.resize({ width: 200, height: 80 }, 1);
    expect(sizeWrites).toEqual(["width", "height", "height"]);
  });

  it("derives the scale from the actual backing size", () => {
    // 100.4 css px at ratio 1 rounds to 100 device px: scale 100 / 100.4.
    const { renderer, calls } = setup({ width: 100.4, height: 100 });
    renderer.render(
      makeFrame({ camera: { center: [0.5, 0.5], zoom: 100.4 } }),
      lookup({ "a.jpg": IMG_A }),
    );
    // Page spans view 0..1 at zoom 100.4: exactly the whole backing width.
    const draw = images(calls)[0]!.args;
    expect(draw[0]).toBeCloseTo(0, 9);
    expect(draw[2]).toBeCloseTo(100, 9);
  });
});

describe("render order and state", () => {
  it("fills the background, draws layers, then paints the mask cover", () => {
    const { renderer, calls } = setup();
    renderer.render(makeFrame(), lookup({ "a.jpg": IMG_A }));
    expect(calls.map((c) => c.op)).toEqual(["fillRect", "drawImage", "path"]);
    expect(calls[0]).toMatchObject({
      args: [0, 0, 200, 100],
      fillStyle: "#112233",
    });
    expect(calls[2]).toMatchObject({ fillStyle: "#112233", rule: "evenodd" });
  });

  it("draws layers bottom to top with their alphas, then resets alpha", () => {
    const other = makeView(["b.jpg"], [SQUARE]);
    const { renderer, calls, ctx } = setup();
    renderer.render(
      makeFrame({
        layers: [
          { view: single, alpha: 1 },
          { view: other, alpha: 0.4 },
        ],
      }),
      lookup({ "a.jpg": IMG_A, "b.jpg": IMG_B }),
    );
    const drawn = images(calls);
    expect(drawn.map((c) => (c as { image: unknown }).image)).toEqual([
      IMG_A,
      IMG_B,
    ]);
    expect(drawn.map((c) => c.alpha)).toEqual([1, 0.4]);
    // The background fill and the mask cover are opaque.
    expect(calls[0]).toMatchObject({ alpha: 1 });
    expect(ctx.globalAlpha).toBe(1);
  });
});

describe("mask", () => {
  it("is solid by default", () => {
    const { renderer, calls } = setup();
    renderer.render(makeFrame(), lookup({}));
    expect(calls.at(-1)).toMatchObject({ op: "path", alpha: 1 });
  });

  it.each([0.4, 0])("fades only the cover at opacity %d", (opacity) => {
    const { renderer, calls, ctx } = setup();
    renderer.maskOpacity = opacity;
    renderer.render(makeFrame(), lookup({ "a.jpg": IMG_A }));
    expect(calls.map((c) => [c.op, c.alpha])).toEqual([
      ["fillRect", 1],
      ["drawImage", 1],
      ["path", opacity],
    ]);
    // Otherwise the next frame's background would be see-through too.
    expect(ctx.globalAlpha).toBe(1);
  });

  it("is solid again once the opacity is back to 1", () => {
    const { renderer, calls } = setup();
    renderer.maskOpacity = 0.4;
    renderer.render(makeFrame(), lookup({}));
    renderer.maskOpacity = 1;
    renderer.render(makeFrame(), lookup({}));
    expect(calls.at(-1)).toMatchObject({ op: "path", alpha: 1 });
  });

  it("covers the canvas plus the mask polygon at a known camera", () => {
    const { renderer, calls } = setup({ width: 200, height: 100 });
    // Center (0.5, 0.5), zoom 100: view (x, y) -> (100 + (x - .5) * 100, 50 + (y - .5) * 100).
    renderer.render(makeFrame(), lookup({}));
    const path = calls.find((c) => c.op === "path")!;
    expect(path).toMatchObject({
      points: [
        [-2, -2],
        [202, -2],
        [202, 102],
        [-2, 102],
        [75, 25],
        [125, 25],
        [125, 75],
      ],
    });
  });

  it("scales mask points by the pixel ratio", () => {
    const { renderer, calls } = setup({ width: 200, height: 100 }, 2);
    renderer.render(makeFrame(), lookup({}));
    const path = calls.find((c) => c.op === "path")!;
    expect(path).toMatchObject({
      points: [
        [-2, -2],
        [402, -2],
        [402, 202],
        [-2, 202],
        [150, 50],
        [250, 50],
        [250, 150],
      ],
    });
  });
});

describe("pages", () => {
  it("stretches a single page to its rectangle", () => {
    const { renderer, calls } = setup({ width: 200, height: 100 }, 2);
    renderer.render(makeFrame(), lookup({ "a.jpg": IMG_A }));
    // Page spans view 0..1: device x 100 - 50*2 = 100 .. 300, y 0..200.
    expect(images(calls)[0]).toMatchObject({
      image: IMG_A,
      args: [100, 0, 200, 200],
    });
  });

  const wide: PageSize = { width: 2000, height: 1000 };

  function spreadDraws(direction: "ltr" | "rtl") {
    const view = makeView(["a.jpg", "b.jpg"], [SQUARE, wide], direction);
    const { renderer, calls } = setup({ width: 300, height: 100 });
    // View is 3 units wide; zoom 100 and center 1.5 fit it exactly.
    renderer.render(
      makeFrame({
        camera: { center: [1.5, 0.5], zoom: 100 },
        layers: [{ view, alpha: 1 }],
      }),
      lookup({ "a.jpg": IMG_A, "b.jpg": IMG_B }),
    );
    return images(calls) as Extract<Call, { op: "drawImage" }>[];
  }

  it("places a ltr spread, left page first, widened by a device pixel", () => {
    const [left, right] = spreadDraws("ltr");
    expect(left).toMatchObject({ image: IMG_A, args: [0, 0, 101, 100] });
    expect(right).toMatchObject({ image: IMG_B, args: [100, 0, 200, 100] });
  });

  it("places a rtl spread, drawing the left (second) page first", () => {
    const [left, right] = spreadDraws("rtl");
    // rtl: the second page (wide) is on the left.
    expect(left).toMatchObject({ image: IMG_B, args: [0, 0, 201, 100] });
    expect(right).toMatchObject({ image: IMG_A, args: [200, 0, 100, 100] });
  });

  it("does not widen a single page", () => {
    const { renderer, calls } = setup({ width: 100, height: 100 });
    renderer.render(makeFrame(), lookup({ "a.jpg": IMG_A }));
    expect(images(calls)[0]!.args).toEqual([0, 0, 100, 100]);
  });

  it("skips pages whose image is missing", () => {
    const view = makeView(["a.jpg", "b.jpg"], [SQUARE, SQUARE]);
    const { renderer, calls } = setup({ width: 200, height: 100 });
    renderer.render(
      makeFrame({
        camera: { center: [1, 0.5], zoom: 100 },
        layers: [{ view, alpha: 1 }],
      }),
      lookup({ "b.jpg": IMG_B }),
    );
    const drawn = images(calls);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toMatchObject({ image: IMG_B, args: [100, 0, 100, 100] });
    // The background and mask are still painted.
    expect(calls.map((c) => c.op)).toEqual(["fillRect", "drawImage", "path"]);
  });

  it("draws a reduced-size bitmap to the same rectangle", () => {
    const small = { width: 10, height: 10 };
    const big = { width: 4000, height: 4000 };
    const draws = [small, big].map((img) => {
      const { renderer, calls } = setup({ width: 200, height: 100 });
      renderer.render(makeFrame(), lookup({ "a.jpg": img }));
      return images(calls)[0]!.args;
    });
    expect(draws[0]).toEqual(draws[1]);
    expect(draws[0]).toEqual([50, 0, 100, 100]);
  });
});
