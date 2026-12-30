// Dev-only demo for CW-9's polygon morphing; not part of the production build.
import "./morph-demo.css";
import {
  alignPolygons,
  interpolate,
  rectToPolygon,
  type Point,
} from "@panelwalker/geometry";

/** Page size in view units: height 1, width about 0.65. */
const PAGE_W = 0.65;
const PAGE_H = 1;

interface Preset {
  name: string;
  a: Point[];
  b: Point[];
}

const PRESETS: Preset[] = [
  {
    name: "Wide rect to tall rect",
    a: rectToPolygon({ x: 0.04, y: 0.08, w: 0.55, h: 0.25 }),
    b: rectToPolygon({ x: 0.3, y: 0.4, w: 0.28, h: 0.52 }),
  },
  {
    name: "Rect to irregular hexagon",
    a: rectToPolygon({ x: 0.05, y: 0.05, w: 0.55, h: 0.4 }),
    b: [
      [0.08, 0.5],
      [0.4, 0.46],
      [0.6, 0.58],
      [0.56, 0.9],
      [0.28, 0.95],
      [0.06, 0.8],
    ],
  },
  {
    name: "Pentagon to hexagon (opposite winding)",
    a: [
      [0.06, 0.08],
      [0.36, 0.04],
      [0.58, 0.2],
      [0.5, 0.42],
      [0.12, 0.38],
    ],
    b: [
      [0.1, 0.55],
      [0.08, 0.82],
      [0.3, 0.96],
      [0.56, 0.88],
      [0.6, 0.64],
      [0.36, 0.5],
    ],
  },
  {
    name: "L-shape to rect",
    a: [
      [0.05, 0.05],
      [0.35, 0.05],
      [0.35, 0.35],
      [0.6, 0.35],
      [0.6, 0.6],
      [0.05, 0.6],
    ],
    b: rectToPolygon({ x: 0.1, y: 0.65, w: 0.5, h: 0.3 }),
  },
  {
    name: "Full page to small rect",
    a: rectToPolygon({ x: 0, y: 0, w: PAGE_W, h: PAGE_H }),
    b: rectToPolygon({ x: 0.2, y: 0.35, w: 0.25, h: 0.2 }),
  },
];

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
}

const presetEl = byId<HTMLSelectElement>("preset");
const viewEl = byId<HTMLSelectElement>("view");
const durationEl = byId<HTMLInputElement>("duration");
const playEl = byId<HTMLButtonElement>("play");
const swapEl = byId<HTMLButtonElement>("swap");
const tEl = byId<HTMLInputElement>("t");
const tValueEl = byId<HTMLOutputElement>("t-value");
const stageEl = byId<HTMLDivElement>("stage");
const canvas = byId<HTMLCanvasElement>("canvas");
const ctx = canvas.getContext("2d");
if (!ctx) throw new Error("2D canvas unavailable");

PRESETS.forEach((p, i) => presetEl.add(new Option(p.name, String(i))));

let reversed = false;
let startShape: Point[] = [];
let endShape: Point[] = [];
let from: Point[] = [];
let to: Point[] = [];
let t = 0; // the eased value currently drawn
let playing = false;
let playStart = 0; // timestamp at which progress was 0
let rafId = 0;

const ease = (p: number): number => p * p * (3 - 2 * p);
/** Inverse of `ease`, so playback can resume from a dragged slider value. */
const unease = (v: number): number => 0.5 - Math.sin(Math.asin(1 - 2 * v) / 3);

/** Align the current preset in the current direction. Not called per frame. */
function realign(): void {
  const preset = PRESETS[Number(presetEl.value)]!;
  startShape = reversed ? preset.b : preset.a;
  endShape = reversed ? preset.a : preset.b;
  ({ from, to } = alignPolygons(startShape, endShape));
}

function pathOf(ctx2: CanvasRenderingContext2D, pts: readonly Point[]): void {
  pts.forEach(([x, y], i) => (i === 0 ? ctx2.moveTo(x, y) : ctx2.lineTo(x, y)));
  ctx2.closePath();
}

/** Simple stand-in for page content: a header band, text lines and a picture. */
function drawPage(c: CanvasRenderingContext2D): void {
  c.fillStyle = "#f6f1e4";
  c.fillRect(0, 0, PAGE_W, PAGE_H);
  c.fillStyle = "#6c8ebf";
  c.fillRect(0.04, 0.04, PAGE_W - 0.08, 0.08);
  c.fillStyle = "#e0a96d";
  c.fillRect(0.04, 0.16, 0.3, 0.3);
  c.fillStyle = "#8aa86b";
  c.fillRect(0.38, 0.16, 0.23, 0.3);
  c.fillStyle = "#555";
  for (let y = 0.5; y < 0.96; y += 0.04) {
    c.fillRect(
      0.04,
      y,
      PAGE_W - 0.08 - (Math.round(y * 100) % 3) * 0.06,
      0.012,
    );
  }
}

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  const pxW = Math.max(1, Math.round(cssW * dpr));
  const pxH = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }
  const scale = pxH / PAGE_H;
  const c = ctx!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, PAGE_W, PAGE_H);
  const px = 1 / scale; // one device pixel in view units
  const frame = interpolate(from, to, t);

  if (viewEl.value === "mask") {
    drawPage(c);
    c.beginPath();
    c.rect(0, 0, PAGE_W, PAGE_H);
    pathOf(c, frame);
    c.fillStyle = "#15161a";
    c.fill("evenodd");
  } else {
    c.fillStyle = "#f4f4f4";
    c.fillRect(0, 0, PAGE_W, PAGE_H);
    c.lineWidth = 1.5 * px;
    c.setLineDash([4 * px, 3 * px]);
    c.beginPath();
    pathOf(c, startShape);
    c.strokeStyle = "rgba(42, 127, 255, 0.45)";
    c.stroke();
    c.beginPath();
    pathOf(c, endShape);
    c.strokeStyle = "rgba(232, 89, 12, 0.45)";
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    pathOf(c, frame);
    c.fillStyle = "rgba(255, 216, 168, 0.8)";
    c.fill();
    c.lineWidth = 2 * px;
    c.lineJoin = "round";
    c.strokeStyle = "#212529";
    c.stroke();
    frame.forEach(([x, y], i) => {
      c.beginPath();
      c.arc(x, y, (i === 0 ? 6 : 2.5) * px, 0, Math.PI * 2);
      c.fillStyle = i === 0 ? "#d6336c" : "#212529";
      c.fill();
      if (i === 0) {
        c.lineWidth = 1.5 * px;
        c.strokeStyle = "#fff";
        c.stroke();
      }
    });
  }
}

function setT(value: number): void {
  t = Math.min(Math.max(value, 0), 1);
  tEl.value = String(t);
  tValueEl.value = t.toFixed(3);
  draw();
}

function setPlaying(on: boolean): void {
  playing = on;
  playEl.textContent = on ? "Pause" : "Play";
  cancelAnimationFrame(rafId);
  if (on) {
    if (t >= 1) t = 0;
    const duration = Math.max(1, Number(durationEl.value) || 400);
    playStart = performance.now() - unease(t) * duration;
    rafId = requestAnimationFrame(tick);
  }
}

function tick(now: number): void {
  const duration = Math.max(1, Number(durationEl.value) || 400);
  const p = Math.min((now - playStart) / duration, 1);
  setT(ease(p));
  if (p >= 1) setPlaying(false);
  else rafId = requestAnimationFrame(tick);
}

/** Fit the canvas below the controls without scrolling, keeping page aspect. */
function resize(): void {
  const maxH = Math.max(240, window.innerHeight - stageEl.offsetTop - 24);
  const w = Math.min(stageEl.clientWidth, maxH * (PAGE_W / PAGE_H));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${w * (PAGE_H / PAGE_W)}px`;
  draw();
}

presetEl.addEventListener("change", () => {
  setPlaying(false);
  realign();
  setT(0);
});
viewEl.addEventListener("change", draw);
playEl.addEventListener("click", () => setPlaying(!playing));
swapEl.addEventListener("click", () => {
  const wasPlaying = playing;
  setPlaying(false);
  reversed = !reversed;
  realign();
  setT(1 - t); // keep the drawn shape unchanged across the swap
  if (wasPlaying) setPlaying(true);
});
tEl.addEventListener("input", () => {
  setPlaying(false);
  setT(Number(tEl.value));
});
new ResizeObserver(resize).observe(stageEl);
window.addEventListener("resize", resize);

realign();
setT(0);
resize();
