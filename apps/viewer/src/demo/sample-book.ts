import {
  FORMAT_ID,
  FORMAT_VERSION,
  parseWalkthrough,
  type Cell,
  type FullShape,
  type PolygonShape,
  type ReadingDirection,
  type RectShape,
  type View,
} from "@panelwalker/format";
import type { ReaderBook } from "@panelwalker/player";
import type { Content } from "./content.js";

// A book drawn at load time, with every kind of step the player has to handle.
// Panels are drawn from the same shapes the cells use, so the art lines up
// with the masks. All coordinates are in view space (page height = 1).

type Pt = [number, number];
type PanelShape = RectShape | PolygonShape | FullShape;

interface Panel {
  shape: PanelShape;
  /** Where the panel's number goes; default near the top left. */
  at?: Pt;
  hue: number;
  /** Drawn but not a cell. */
  decor?: boolean;
  background?: string;
  transitionMs?: number;
}

interface PageSpec {
  file: string;
  title: string;
  mime: "image/jpeg" | "image/png";
  width: number;
  height: number;
  /** Paper colour. */
  paper: string;
  hue: number;
  panels: Panel[];
}

const rect = (x: number, y: number, w: number, h: number): RectShape => ({
  type: "rect",
  x,
  y,
  w,
  h,
});
const poly = (...points: Pt[]): PolygonShape => ({ type: "polygon", points });

const H = 3000;
const W = 2000 / H;

function points(shape: PanelShape): Pt[] | null {
  if (shape.type === "rect") {
    const { x, y, w, h } = shape;
    return [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
  }
  return shape.type === "polygon" ? shape.points : null;
}

function bounds(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Draws a page (or a spread) in view space onto a canvas of `width` units. */
function drawArt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  specs: { title: string; paper: string; hue: number; panels: Panel[] },
  pageNumbers: { label: string; x: number }[],
): void {
  const px = 1 / height; // one device pixel in view units
  ctx.save();
  ctx.setTransform(height, 0, 0, height, 0, 0);
  ctx.lineJoin = "round";
  // Paper
  const paper = ctx.createLinearGradient(0, 0, width, 1);
  paper.addColorStop(0, specs.paper);
  paper.addColorStop(1, `hsl(${specs.hue} 25% 78%)`);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, 1);
  // Fine grid with coordinates: blur and seams show up against it.
  ctx.lineWidth = px * 1.2;
  ctx.strokeStyle = "rgba(0,0,0,0.12)";
  ctx.beginPath();
  for (let x = 0; x <= width; x += 0.02) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1);
  }
  for (let y = 0; y <= 1; y += 0.02) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.lineWidth = px * 3;
  ctx.strokeStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath();
  for (let x = 0; x <= width; x += 0.1) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1);
  }
  for (let y = 0; y <= 1; y += 0.1) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.font = `${0.012}px system-ui, sans-serif`;
  for (let x = 0.1; x < width; x += 0.1) {
    for (let y = 0.1; y < 1; y += 0.2) {
      ctx.fillText(`${x.toFixed(1)},${y.toFixed(1)}`, x + 0.003, y - 0.004);
    }
  }
  // Panels
  specs.panels.forEach((panel, i) => {
    const pts = points(panel.shape);
    ctx.save();
    const full = pts === null;
    const outline = full
      ? ([
          [0, 0],
          [width, 0],
          [width, 1],
          [0, 1],
        ] as Pt[])
      : pts;
    const path = new Path2D();
    outline.forEach(([x, y], k) =>
      k === 0 ? path.moveTo(x, y) : path.lineTo(x, y),
    );
    path.closePath();
    const b = bounds(outline);
    const fill = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    fill.addColorStop(0, `hsl(${panel.hue} 70% 82%)`);
    fill.addColorStop(0.5, `hsl(${panel.hue + 30} 65% 62%)`);
    fill.addColorStop(1, `hsl(${panel.hue + 60} 60% 30%)`);
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.clip(path);
    // Hatching and thin lines
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = px * 2;
    ctx.beginPath();
    for (let x = b.x - b.h; x < b.x + b.w; x += 0.016) {
      ctx.moveTo(x, b.y);
      ctx.lineTo(x + b.h, b.y + b.h);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = px * 1;
    ctx.beginPath();
    for (let y = b.y; y < b.y + b.h; y += 0.008) {
      ctx.moveTo(b.x, y);
      ctx.lineTo(b.x + b.w, y);
    }
    ctx.stroke();
    // Circles: curves show blur and jaggies.
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = px * 4;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    for (let r = 0.02; r < Math.min(b.w, b.h) / 2; r += 0.03) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Lettering
    ctx.fillStyle = "rgba(0,0,0,0.85)";
    ctx.font = `bold ${0.016}px system-ui, sans-serif`;
    const [lx, ly] = panel.at ?? [b.x + 0.03, b.y + 0.1];
    const lines = [
      "THE QUICK BROWN FOX",
      "jumps over 0123456789",
      "the lazy dog, AGAIN.",
    ];
    lines.forEach((line, k) => ctx.fillText(line, lx, ly + 0.03 + k * 0.02));
    // Panel number
    ctx.font = `bold ${0.07}px system-ui, sans-serif`;
    ctx.lineWidth = px * 6;
    ctx.strokeStyle = "#fff";
    ctx.strokeText(`${i + 1}`, lx, ly);
    ctx.fillStyle = "#111";
    ctx.fillText(`${i + 1}`, lx, ly);
    ctx.restore();
    // Border
    ctx.lineWidth = px * 8;
    ctx.strokeStyle = "#111";
    if (!full) ctx.stroke(path);
  });
  // Header and page numbers
  ctx.fillStyle = "#111";
  ctx.font = `bold ${0.022}px system-ui, sans-serif`;
  ctx.fillText(specs.title, 0.02, 0.025);
  ctx.font = `bold ${0.03}px system-ui, sans-serif`;
  for (const { label, x } of pageNumbers) {
    ctx.fillText(label, x, 0.99);
  }
  ctx.restore();
}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, mime: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("The canvas gave no image")),
      mime,
      0.88,
    );
  });
}

// --- the book -------------------------------------------------------------

const PAGE_SPECS: PageSpec[] = [
  {
    file: "p01.jpg",
    title: "Page 1: rectangles",
    mime: "image/jpeg",
    width: 2000,
    height: H,
    paper: "#f4efe4",
    hue: 210,
    panels: [
      { shape: rect(0.04, 0.05, 0.59, 0.28), hue: 200 },
      { shape: rect(0.04, 0.36, 0.28, 0.3), hue: 340 },
      { shape: rect(0.35, 0.36, 0.28, 0.3), hue: 100 },
      { shape: rect(0.04, 0.69, 0.59, 0.25), hue: 30 },
    ],
  },
  {
    file: "p02.png",
    title: "Page 2: slanted polygons and an L",
    mime: "image/png",
    width: 2000,
    height: H,
    paper: "#e8f0f4",
    hue: 20,
    panels: [
      {
        shape: poly([0.04, 0.05], [0.62, 0.05], [0.62, 0.21], [0.04, 0.29]),
        hue: 10,
      },
      {
        shape: poly([0.04, 0.33], [0.62, 0.25], [0.62, 0.46], [0.04, 0.46]),
        hue: 60,
        at: [0.07, 0.43],
      },
      {
        shape: poly(
          [0.04, 0.5],
          [0.36, 0.5],
          [0.36, 0.72],
          [0.62, 0.72],
          [0.62, 0.94],
          [0.04, 0.94],
        ),
        hue: 160,
      },
      { shape: rect(0.4, 0.54, 0.22, 0.14), hue: 280 },
    ],
  },
  {
    file: "p03.jpg",
    title: "Page 3: deep concave, tiny and full width",
    mime: "image/jpeg",
    width: 2000,
    height: H,
    paper: "#f0ece0",
    hue: 130,
    panels: [
      {
        shape: poly(
          [0.04, 0.05],
          [0.62, 0.05],
          [0.62, 0.18],
          [0.18, 0.18],
          [0.18, 0.42],
          [0.62, 0.42],
          [0.62, 0.56],
          [0.04, 0.56],
        ),
        hue: 130,
      },
      { shape: rect(0.3, 0.26, 0.05, 0.04), hue: 0, at: [0.31, 0.29] },
      { shape: rect(0.46, 0.29, 0.04, 0.07), hue: 220, at: [0.465, 0.33] },
      { shape: rect(0, 0.6, W, 0.12), hue: 50 },
      { shape: rect(0.04, 0.76, 0.58, 0.19), hue: 300 },
    ],
  },
  {
    file: "p04.jpg",
    title: "Page 4: a full cell",
    mime: "image/jpeg",
    width: 2000,
    height: H,
    paper: "#e4ecf4",
    hue: 280,
    panels: [
      { shape: { type: "full" }, hue: 280 },
      { shape: rect(0.1, 0.1, 0.3, 0.2), hue: 90, decor: true },
    ],
  },
  {
    file: "p05.jpg",
    title: "Page 5: backgrounds",
    mime: "image/jpeg",
    width: 1800,
    height: H,
    paper: "#fbf3de",
    hue: 40,
    panels: [
      { shape: rect(0.05, 0.05, 0.5, 0.2), hue: 220, background: "#16213e" },
      {
        shape: rect(0.05, 0.3, 0.3, 0.3),
        hue: 0,
        background: "#7a1f1f",
        transitionMs: 1200,
      },
      {
        shape: rect(0.38, 0.65, 0.2, 0.28),
        hue: 60,
        background: "#ffffff",
        transitionMs: 0,
      },
    ],
  },
  {
    file: "p08.jpg",
    title: "Page 8: no cells",
    mime: "image/jpeg",
    width: 2200,
    height: H,
    paper: "#f6e4e4",
    hue: 0,
    panels: [{ shape: { type: "full" }, hue: 350, decor: true }],
  },
];

/** The two halves of the spread, left page then right page, as one drawing. */
const SPREAD_TITLE = "Pages 6 and 7: a spread";
const spreadPanels = (direction: ReadingDirection): Panel[] => {
  const crossing = rect(0.3, 0.06, 0.74, 0.3);
  const diagonal = poly([0.2, 0.4], [1.1, 0.38], [1.1, 0.6], [0.2, 0.64]);
  const left = { shape: rect(0.08, 0.68, 0.52, 0.26), hue: 150 };
  const right = { shape: rect(0.75, 0.68, 0.52, 0.26), hue: 20 };
  return [
    { shape: crossing, hue: 190 },
    { shape: diagonal, hue: 320, at: [0.24, 0.55] },
    ...(direction === "rtl" ? [right, left] : [left, right]),
  ];
};

function drawSpreadLines(ctx: CanvasRenderingContext2D, width: number): void {
  // Lines that run across the gutter: any seam or jump shows on them.
  ctx.save();
  ctx.setTransform(H, 0, 0, H, 0, 0);
  ctx.strokeStyle = "#c0392b";
  ctx.lineWidth = 6 / H;
  ctx.beginPath();
  ctx.moveTo(0, 0.37);
  ctx.lineTo(width, 0.37);
  ctx.moveTo(0, 0.1);
  ctx.lineTo(width, 0.9);
  ctx.moveTo(0, 0.9);
  ctx.lineTo(width, 0.1);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(width / 2, 0.5, 0.2, 0, Math.PI * 2);
  ctx.arc(width / 2, 0.5, 0.12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

interface Pages {
  blobs: Map<string, Blob>;
}

let pagesPromise: Promise<Pages> | null = null;

/** Draws and encodes every page once; later calls share the result. */
function samplePages(): Promise<Pages> {
  pagesPromise ??= buildPages().catch((error: unknown) => {
    pagesPromise = null;
    throw error;
  });
  return pagesPromise;
}

async function buildPages(): Promise<Pages> {
  const blobs = new Map<string, Blob>();
  for (const spec of PAGE_SPECS) {
    const canvas = newCanvas(spec.width, spec.height);
    const ctx = canvas.getContext("2d")!;
    const width = spec.width / spec.height;
    drawArt(ctx, width, spec.height, spec, [
      { label: `p. ${spec.file.slice(1, 3)}`, x: width / 2 - 0.03 },
    ]);
    blobs.set(spec.file, await toBlob(canvas, spec.mime));
    canvas.width = 0;
  }
  // Spread: drawn once as one wide image, then cut at the gutter, so lines
  // meet exactly there. The panels are the same in both reading directions.
  const spreadWidth = 2 * W;
  const big = newCanvas(4000, H);
  const bigCtx = big.getContext("2d")!;
  drawArt(
    bigCtx,
    spreadWidth,
    H,
    {
      title: SPREAD_TITLE,
      paper: "#eaf0e4",
      hue: 150,
      panels: spreadPanels("ltr"),
    },
    [
      { label: "p. 06", x: W / 2 - 0.03 },
      { label: "p. 07", x: W + W / 2 - 0.03 },
    ],
  );
  drawSpreadLines(bigCtx, spreadWidth);
  for (const [file, sx] of [
    ["p06.jpg", 0],
    ["p07.jpg", 2000],
  ] as const) {
    const half = newCanvas(2000, H);
    half.getContext("2d")!.drawImage(big, sx, 0, 2000, H, 0, 0, 2000, H);
    blobs.set(file, await toBlob(half, "image/jpeg"));
    half.width = 0;
  }
  big.width = 0;
  return { blobs };
}

const cellOf = (panel: Panel): Cell => ({
  shape: panel.shape,
  ...(panel.background ? { background: panel.background } : {}),
  ...(panel.transitionMs !== undefined
    ? { transitionMs: panel.transitionMs }
    : {}),
});

const cellsOf = (panels: Panel[]): Cell[] =>
  panels.filter((p) => !p.decor).map(cellOf);

/** The walkthrough as plain JSON, to go through `parseWalkthrough`. */
function sampleWalkthroughJson(direction: ReadingDirection): unknown {
  const byFile = new Map(PAGE_SPECS.map((s) => [s.file, s]));
  const spec = (file: string) => byFile.get(file)!;
  const pageList = [
    "p01.jpg",
    "p02.png",
    "p03.jpg",
    "p04.jpg",
    "p05.jpg",
    "p06.jpg",
    "p07.jpg",
    "p08.jpg",
  ];
  // The spread halves have no spec: they are 2000 x 3000 like most pages.
  const size = (file: string) => {
    const s = byFile.get(file);
    return { width: s?.width ?? 2000, height: s?.height ?? H };
  };
  // The first page of a spread is on the right when reading right to left.
  const spread =
    direction === "rtl" ? ["p07.jpg", "p06.jpg"] : ["p06.jpg", "p07.jpg"];
  const views: View[] = [
    {
      id: "rects",
      pages: ["p01.jpg"],
      showFullPage: "before",
      cells: cellsOf(spec("p01.jpg").panels),
    },
    {
      id: "polygons",
      pages: ["p02.png"],
      showFullPage: "after",
      background: "#2a1414",
      cells: cellsOf(spec("p02.png").panels),
    },
    {
      id: "scales",
      pages: ["p03.jpg"],
      cells: cellsOf(spec("p03.jpg").panels),
    },
    {
      id: "full",
      pages: ["p04.jpg"],
      showFullPage: "both",
      transitionMs: 900,
      cells: [{ shape: rect(0.1, 0.1, 0.3, 0.2) }, { shape: { type: "full" } }],
    },
    {
      id: "backgrounds",
      pages: ["p05.jpg"],
      background: "#f2e6c8",
      cells: cellsOf(spec("p05.jpg").panels),
    },
    {
      id: "spread",
      pages: spread,
      showFullPage: "both",
      background: "#0b2b2b",
      cells: cellsOf(spreadPanels(direction)),
    },
    { id: "splash", pages: ["p08.jpg"], cells: [] },
  ];
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    readingDirection: direction,
    defaults: { background: "#101018", transitionMs: 500 },
    pages: pageList.map((file) => ({ file, ...size(file) })),
    views,
  };
}

export const SAMPLE_BOOK_NAMES: Record<ReadingDirection, string> = {
  ltr: "Sample book (left to right)",
  rtl: "Sample book (right to left)",
};

/**
 * Draws the sample book and returns it as content. Rejects if drawing or
 * encoding fails, or if the walkthrough does not parse.
 */
export async function buildSampleBook(
  direction: ReadingDirection,
): Promise<Content> {
  const { blobs } = await samplePages();
  const parsed = parseWalkthrough(sampleWalkthroughJson(direction));
  if (!parsed.ok) {
    throw new Error(
      `The sample walkthrough did not parse: ${parsed.issues.map((i) => i.message).join("; ")}`,
    );
  }
  const { walkthrough } = parsed;
  const book: ReaderBook = {
    pages: walkthrough.pages.map((page) => ({ path: page.file })),
    readPage: async (file) => {
      const blob = blobs.get(file);
      if (!blob) throw new Error(`No sample page ${file}`);
      return blob;
    },
    readPageSize: async (file) => {
      const page = walkthrough.pages.find((p) => p.file === file);
      return page && { width: page.width, height: page.height };
    },
    readWalkthrough: async () => parsed,
  };
  return {
    name: SAMPLE_BOOK_NAMES[direction],
    book,
    notes: [],
    dispose: async () => {},
  };
}
