// Builds the sample comics: numbered pages with coloured panels, plus
// walkthroughs for them. Pure and deterministic, with no Node-only APIs, so it
// runs in Node (see make-samples.mjs) and in tests. Erasable TypeScript only.

export interface SampleEntry {
  path: string;
  data: Uint8Array | string;
}

export interface Sample {
  fileName: string;
  entries: SampleEntry[];
}

// Kept as literals so Node can run this file without building the format
// package. The tests check them against the real constants.
export const SAMPLE_FORMAT_ID = "cellwalker-walkthrough";
export const SAMPLE_FORMAT_VERSION = "0.1";

type Rgb = readonly [number, number, number];

/** A panel as drawn on the art: x, y, w, h in page-height units. */
export type Panel = readonly [number, number, number, number];

/** Panels in left-to-right reading order, two rows of two. */
export const PANELS: readonly Panel[] = [
  [0.03, 0.03, 0.29, 0.45],
  [0.35, 0.03, 0.28, 0.45],
  [0.03, 0.52, 0.29, 0.45],
  [0.35, 0.52, 0.28, 0.45],
];

const PANEL_COLORS: readonly Rgb[] = [
  [231, 111, 81],
  [42, 157, 143],
  [233, 196, 106],
  [90, 120, 200],
];
const INK: Rgb = [20, 20, 20];
const PAPER: Rgb = [250, 247, 240];

// 3x5 digit glyphs, one string per row.
const GLYPHS: Record<number, readonly string[]> = {
  1: ["010", "110", "010", "010", "111"],
  2: ["111", "001", "111", "100", "111"],
  3: ["111", "001", "111", "001", "111"],
  4: ["101", "101", "111", "001", "001"],
  5: ["111", "100", "111", "001", "111"],
  6: ["111", "100", "111", "101", "111"],
  7: ["111", "001", "010", "010", "010"],
  8: ["111", "101", "111", "101", "111"],
};

const PAGE_COUNT = 8;
const WIDE_PAGE = 7;
const PAGE_HEIGHT = 1200;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(body, 4);
  view.setUint32(8 + data.length, crc32(body));
  return out;
}

async function renderPage(
  n: number,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const stride = width * 3 + 1; // each row starts with a filter byte (0)
  const raw = new Uint8Array(stride * height);
  const box = (x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
    const a = Math.max(0, x0);
    const b = Math.min(width, x1);
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) {
      for (let x = a; x < b; x++) raw.set(c, y * stride + 1 + x * 3);
    }
  };
  box(0, 0, width, height, PAPER);
  PANELS.forEach(([x, y, w, h], i) => {
    const [x0, y0, x1, y1] = [x, y, x + w, y + h].map((v) =>
      Math.round(v * height),
    ) as [number, number, number, number];
    box(x0, y0, x1, y1, INK);
    box(x0 + 6, y0 + 6, x1 - 6, y1 - 6, PANEL_COLORS[i % 4]!);
  });
  const cell = 40;
  const gx = Math.floor(width / 2) - 60;
  const gy = Math.floor(height / 2) - 100;
  box(gx - 20, gy - 20, gx + 140, gy + 220, [255, 255, 255]);
  GLYPHS[n]!.forEach((line, r) => {
    [...line].forEach((ch, c) => {
      if (ch === "1")
        box(
          gx + c * cell,
          gy + r * cell,
          gx + (c + 1) * cell,
          gy + (r + 1) * cell,
          INK,
        );
    });
  });

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, no interlace
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk("IHDR", header),
    chunk("IDAT", await deflate(raw)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    png.set(p, offset);
    offset += p.length;
  }
  return png;
}

interface PageInfo {
  file: string;
  width: number;
  height: number;
}

interface Cell {
  id?: string;
  shape: Record<string, unknown>;
}

interface View {
  id: string;
  pages: string[];
  cells: Cell[];
}

interface Walkthrough {
  format: string;
  version: string;
  readingDirection: "ltr" | "rtl";
  pages: PageInfo[];
  views: View[];
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
const pageName = (n: number) => `${String(n).padStart(3, "0")}.png`;

/** Panel indexes in reading order: rows top to bottom, then along the row. */
function panelOrder(direction: "ltr" | "rtl"): number[] {
  return direction === "ltr" ? [0, 1, 2, 3] : [1, 0, 3, 2];
}

function buildWalkthrough(
  direction: "ltr" | "rtl",
  allPages: readonly PageInfo[],
): Walkthrough {
  const byNumber = (n: number) => allPages[n - 1]!;
  const widthOf = (p: PageInfo) => p.width / p.height;

  /**
   * The cells of one view. Pages are in reading order; on screen the first is
   * on the left for ltr and on the right for rtl. Cell coordinates are view
   * space (format spec 5.2): offsets are summed along the screen order.
   */
  function viewOf(
    id: string,
    numbers: number[],
    extra: (
      offsets: Map<string, number>,
      pages: PageInfo[],
    ) => Cell[] = () => [],
    withPanels = true,
  ): View {
    const pages = numbers.map(byNumber);
    const screen = direction === "rtl" ? [...pages].reverse() : pages;
    const offsets = new Map<string, number>();
    let x = 0;
    for (const p of screen) {
      offsets.set(p.file, x);
      x += widthOf(p);
    }
    const cells: Cell[] = [];
    const panelCells = (page: PageInfo, prefix: string): Cell[] =>
      panelOrder(direction).map((panelIndex, i) => {
        const [px, py, w, h] = PANELS[panelIndex]!;
        return {
          id: `${prefix}-c${i + 1}`,
          shape: {
            type: "rect",
            x: round4(px + offsets.get(page.file)!),
            y: py,
            w,
            h,
          },
        };
      });
    pages.forEach((page, i) => {
      if (withPanels) cells.push(...panelCells(page, `p${numbers[i]}`));
      // The gutter-crossing cell sits between the pages' cells.
      if (i === 0) cells.push(...extra(offsets, pages));
    });
    return { id, pages: pages.map((p) => p.file), cells };
  }

  const crossing = (
    offsets: Map<string, number>,
    pages: PageInfo[],
  ): Cell[] => {
    // Spans the last top-row panel of the first-read page and the first
    // top-row panel of the second-read page, which meet at the gutter.
    const [first, second] = pages as [PageInfo, PageInfo];
    const order = panelOrder(direction);
    const a = PANELS[order[1]!]!; // last panel of the top row, first-read page
    const b = PANELS[order[0]!]!; // first panel of the top row, second page
    const ax = offsets.get(first.file)! + a[0];
    const bx = offsets.get(second.file)! + b[0];
    const x0 = Math.min(ax, bx);
    const x1 = Math.max(ax + a[2], bx + b[2]);
    return [
      {
        id: "cross",
        shape: {
          type: "rect",
          x: round4(x0),
          y: a[1],
          w: round4(x1 - x0),
          h: a[3],
        },
      },
    ];
  };

  const full: Cell = { id: "full", shape: { type: "full" } };
  const v3 = viewOf("v3", [5, 6]);
  v3.cells.push(full);

  return {
    format: SAMPLE_FORMAT_ID,
    version: SAMPLE_FORMAT_VERSION,
    readingDirection: direction,
    // Page 4 is deliberately left out: an unused page, like an ad.
    pages: allPages.filter((p) => p.file !== pageName(4)),
    views: [
      viewOf("v1", [1], undefined, false),
      viewOf("v2", [2, 3], crossing),
      v3,
      viewOf("v4", [7], undefined, false),
      viewOf("v5", [8]),
    ],
  };
}

/** A walkthrough that gives exactly four notices when loaded. */
function quirk(base: Walkthrough): Walkthrough {
  const doc: Walkthrough = structuredClone(base);
  doc.pages[1]!.width = 900; // a resized page
  doc.pages.push({ file: "099.png", width: 800, height: 1200 });
  doc.views.push({ id: "v6", pages: ["099.png"], cells: [] }); // missing page
  const v5 = doc.views[4]!;
  v5.cells[1]!.id = v5.cells[0]!.id; // a repeated id
  v5.cells.push({ shape: { type: "rect", x: "oops" } }); // an ignored part
  return doc;
}

const toJson = (doc: Walkthrough) => JSON.stringify(doc, null, 2) + "\n";

/** Every sample comic, with its file name and archive entries. */
export async function buildSamples(): Promise<Sample[]> {
  const pngs: SampleEntry[] = [];
  const infos: PageInfo[] = [];
  for (let n = 1; n <= PAGE_COUNT; n++) {
    const width = n === WIDE_PAGE ? 1600 : 800;
    const file = pageName(n);
    infos.push({ file, width, height: PAGE_HEIGHT });
    pngs.push({ path: file, data: await renderPage(n, width, PAGE_HEIGHT) });
  }
  const ltr = buildWalkthrough("ltr", infos);
  const withJson = (doc: Walkthrough): SampleEntry[] => [
    ...pngs,
    { path: "walkthrough.json", data: toJson(doc) },
  ];
  return [
    { fileName: "sample-walkthrough.cbz", entries: withJson(ltr) },
    { fileName: "sample-quirky.cbz", entries: withJson(quirk(ltr)) },
    {
      fileName: "sample-rtl.cbz",
      entries: withJson(buildWalkthrough("rtl", infos)),
    },
    { fileName: "sample-plain.cbz", entries: pngs },
  ];
}
