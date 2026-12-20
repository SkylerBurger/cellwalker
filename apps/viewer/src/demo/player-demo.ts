// Dev-only demo for CW-10's playback engine; not part of the production build.
import "./player-demo.css";
import { Player, type PlayerEvent } from "@cellwalker/player";
import { formatBenchmark } from "./benchmark-report.js";
import { loadCbzContent } from "./cbz-content.js";
import { describeIssues, type Content } from "./content.js";
import { FrameMonitor } from "./frame-monitor.js";
import { measureRefreshHz } from "./frame-stats.js";
import { StatusMessage } from "./status-message.js";
import { buildSampleBook, SAMPLE_BOOK_NAMES } from "./sample-book.js";
import { withTransitionMs } from "./walkthrough-tools.js";

/** Pause after a transition before auto-play moves on. */
const AUTO_PAUSE_MS = 900;
/** Most transitions one benchmark plays. */
const BENCHMARK_LIMIT = 60;
const BENCHMARK_PAUSE_MS = 150;
/** Animation frames measured to find the display's refresh rate. */
const IDLE_TICKS = 60;
/** Gives up measuring the refresh rate after this long. */
const IDLE_TIMEOUT_MS = 3000;
/** Gives up waiting for a step (pages that never load). */
const STEP_TIMEOUT_MS = 20_000;

function $<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

const canvas = $<HTMLCanvasElement>("canvas");
const stage = $("stage");
const statusLine = $("status");
const panel = $("panel");
const showPanel = $<HTMLButtonElement>("show-panel");
const hidePanel = $<HTMLButtonElement>("hide-panel");
const prevButton = $<HTMLButtonElement>("prev");
const nextButton = $<HTMLButtonElement>("next");
const autoButton = $<HTMLButtonElement>("auto");
const positionOut = $<HTMLOutputElement>("position");
const settingsToggle = $<HTMLButtonElement>("settings-toggle");
const settings = $("settings");
const contentSelect = $<HTMLSelectElement>("content");
const fileInput = $<HTMLInputElement>("file");
const durationInput = $<HTMLInputElement>("duration");
const benchmarkButton = $<HTMLButtonElement>("benchmark");
const liveStats = $<HTMLOutputElement>("live-stats");
const notesLine = $("notes");
const resultBox = $("result");
const resultText = $<HTMLTextAreaElement>("result-text");
const copyButton = $<HTMLButtonElement>("copy");
const copyNote = $("copy-note");

const monitor = new FrameMonitor();

// --- state ------------------------------------------------------------------

let content: Content | null = null;
let player: Player | null = null;
/** Bumped for every player built; events of older ones are ignored. */
let generation = 0;
/** Bumped for every content choice; results of older loads are dropped. */
let contentToken = 0;
let overrideMs: number | null = null;
let openedFile: File | null = null;
let auto = false;
let autoToken = 0;
let benchmarkRun: { cancelled: boolean } | null = null;
let size = { width: 0, height: 0, pixelRatio: 1 };

// --- small helpers ------------------------------------------------------------

const status = new StatusMessage();

function renderStatus(): void {
  const { text, tone } = status.view();
  statusLine.textContent = text;
  statusLine.dataset.tone = tone;
  statusLine.hidden = text === "";
}

/** Replaces the current message; page-failure messages stay. */
function setStatus(text: string, tone: "info" | "error" = "info"): void {
  status.set(text, tone);
  renderStatus();
}

/** Page-failure messages stay until the next user action or content change. */
function addPageError(text: string): void {
  status.addPageError(text);
  renderStatus();
}

function clearPageErrors(): void {
  status.clearPageErrors();
  renderStatus();
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Resolves after `ms`, or at once when `isCancelled` turns true. */
function sleep(ms: number, isCancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    const timer = setInterval(() => {
      if (isCancelled() || performance.now() - start >= ms) {
        clearInterval(timer);
        resolve();
      }
    }, 50);
  });
}

function updatePosition(): void {
  const total = player?.steps.length ?? 0;
  const index = player?.index;
  positionOut.textContent =
    total === 0
      ? "- / -"
      : `${index === null || index === undefined ? "-" : index + 1} / ${total}`;
}

function updateStats(): void {
  const stats = monitor.recorder.stats();
  liveStats.textContent = stats
    ? `${stats.avgFps.toFixed(1)} fps avg, ${stats.droppedPercent.toFixed(1)}% dropped (${stats.frames} frames)`
    : "";
}

// --- waiting for one move to finish -------------------------------------------

type Outcome = "moved" | "boundary" | "lost" | "timeout";

interface Waiter {
  generation: number;
  /** The step event arrived; waiting for the frames to stop. */
  settling: boolean;
  done(outcome: Outcome): void;
}

let waiter: Waiter | null = null;

function cancelWaiter(outcome: Outcome): void {
  waiter?.done(outcome);
}

/**
 * Runs `action` and resolves when the player has shown the step it led to and
 * its transition has ended (the frame loop went idle), or when the move hit a
 * boundary, the player was replaced, or too much time passed.
 */
function move(action: () => void): Promise<Outcome> {
  cancelWaiter("lost");
  return new Promise((resolve) => {
    const timer = setTimeout(() => done("timeout"), STEP_TIMEOUT_MS);
    const me: Waiter = {
      generation,
      settling: false,
      done: (outcome) => {
        clearTimeout(timer);
        if (waiter === me) waiter = null;
        resolve(outcome);
      },
    };
    const done = me.done;
    waiter = me;
    action();
  });
}

monitor.onIdle = () => {
  updateStats();
  if (waiter?.settling) waiter.done("moved");
};

// --- events from the player ---------------------------------------------------

function handleEvent(event: PlayerEvent): void {
  switch (event.type) {
    case "step":
      updatePosition();
      setStatus("");
      if (waiter && waiter.generation === generation) {
        // The frame loop is already running if the step has a transition.
        if (monitor.running) waiter.settling = true;
        else waiter.done("moved");
      }
      break;
    case "loading":
      setStatus(
        event.loading ? `Loading pages for step ${event.index + 1}...` : "",
      );
      break;
    case "error":
      addPageError(
        `Skipped view ${event.viewIndex + 1}: ${event.file} failed to load (${errorText(event.cause)})`,
      );
      break;
    case "boundary":
      setStatus(
        event.edge === "start" ? "Start of the book" : "End of the book",
      );
      if (waiter && waiter.generation === generation) waiter.done("boundary");
      break;
  }
}

// --- the player ---------------------------------------------------------------

function clearCanvas(): void {
  // An empty backing store shows nothing; the next resize brings it back.
  canvas.width = 0;
  canvas.height = 0;
}

function destroyPlayer(): void {
  cancelWaiter("lost");
  generation++;
  player?.destroy();
  player = null;
  clearCanvas();
  updatePosition();
}

function applySize(): void {
  const rect = stage.getBoundingClientRect();
  const width = Math.max(0, Math.floor(rect.width * 100) / 100);
  const height = Math.max(0, Math.floor(rect.height * 100) / 100);
  size = { width, height, pixelRatio: window.devicePixelRatio || 1 };
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  player?.resize(width, height, size.pixelRatio);
}

/** Builds a fresh player for the current content, starting at a step. */
function buildPlayer(startIndex: number): void {
  destroyPlayer();
  if (!content) return;
  const mine = generation;
  const walkthrough =
    overrideMs === null
      ? content.walkthrough
      : withTransitionMs(content.walkthrough, overrideMs);
  try {
    player = new Player({
      canvas,
      walkthrough,
      source: content.source,
      missingFiles: content.missingFiles,
      startIndex,
      clock: monitor.clock,
      onEvent: (event) => {
        if (mine === generation) handleEvent(event);
      },
    });
  } catch (error) {
    // A start index that no longer fits, for example.
    if (startIndex !== 0) return buildPlayer(0);
    setStatus(`Could not start the player: ${errorText(error)}`, "error");
    return;
  }
  updatePosition();
  if (player.steps.length === 0) {
    setStatus(
      "Nothing to play: the walkthrough has no playable view.",
      "error",
    );
  }
  applySize();
}

// --- content ------------------------------------------------------------------

function stopAuto(): void {
  auto = false;
  autoToken++;
  autoButton.setAttribute("aria-pressed", "false");
}

function stopBenchmark(): void {
  if (benchmarkRun) benchmarkRun.cancelled = true;
}

function showNotes(next: Content | null): void {
  if (!next) {
    notesLine.textContent = "";
    return;
  }
  const lines = [...next.notes];
  const issues = describeIssues(next.issues);
  if (issues) lines.push(issues);
  notesLine.textContent = lines.join("\n");
}

async function loadContent(
  label: string,
  loader: () => Promise<Content>,
): Promise<void> {
  const token = ++contentToken;
  clearPageErrors();
  stopAuto();
  stopBenchmark();
  destroyPlayer();
  const old = content;
  content = null;
  showNotes(null);
  resultBox.hidden = true;
  monitor.recorder.reset();
  updateStats();
  setStatus(`Loading ${label}...`);
  await old?.dispose();
  let next: Content;
  try {
    next = await loader();
  } catch (error) {
    if (token === contentToken) setStatus(errorText(error), "error");
    return;
  }
  if (token !== contentToken) {
    // The choice changed while this one was loading.
    await next.dispose();
    return;
  }
  content = next;
  showNotes(next);
  setStatus("");
  buildPlayer(0);
}

function loadChoice(value: string): void {
  if (value === "ltr" || value === "rtl") {
    void loadContent(SAMPLE_BOOK_NAMES[value], () => buildSampleBook(value));
  } else if (value === "file" && openedFile) {
    const file = openedFile;
    void loadContent(file.name, () => loadCbzContent(file));
  }
}

contentSelect.append(
  new Option(SAMPLE_BOOK_NAMES.ltr, "ltr"),
  new Option(SAMPLE_BOOK_NAMES.rtl, "rtl"),
);
contentSelect.addEventListener("change", () => loadChoice(contentSelect.value));

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  openedFile = file;
  let option = contentSelect.querySelector<HTMLOptionElement>(
    'option[value="file"]',
  );
  if (!option) {
    option = new Option("", "file");
    contentSelect.append(option);
  }
  option.textContent = `File: ${file.name}`;
  contentSelect.value = "file";
  loadChoice("file");
});

durationInput.addEventListener("change", () => {
  const text = durationInput.value.trim();
  const value = Number(text);
  overrideMs =
    text === "" || !Number.isFinite(value) || value < 0
      ? null
      : Math.round(value);
  if (overrideMs === null) durationInput.value = "";
  if (!content) return;
  clearPageErrors();
  stopAuto();
  buildPlayer(player?.index ?? 0);
});

// --- navigation -----------------------------------------------------------------

function userMove(delta: 1 | -1): void {
  clearPageErrors();
  stopAuto();
  if (delta > 0) player?.next();
  else player?.previous();
}

prevButton.addEventListener("click", () => userMove(-1));
nextButton.addEventListener("click", () => userMove(1));

canvas.addEventListener("click", (event) => {
  const rect = canvas.getBoundingClientRect();
  userMove(event.clientX < rect.left + rect.width / 2 ? -1 : 1);
});

document.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement | null;
  if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "ArrowRight") userMove(1);
  else if (event.key === "ArrowLeft") userMove(-1);
  else return;
  event.preventDefault();
});

async function runAuto(token: number): Promise<void> {
  const cancelled = () => token !== autoToken;
  while (!cancelled()) {
    await sleep(AUTO_PAUSE_MS, cancelled);
    if (cancelled() || !player) return;
    const outcome = await move(() => player?.next());
    if (cancelled() || outcome === "lost") return;
    if (outcome === "boundary" || outcome === "timeout") {
      await sleep(AUTO_PAUSE_MS, cancelled);
      if (cancelled() || !player) return;
      const back = await move(() => player?.goTo(0));
      if (cancelled() || back === "lost") return;
    }
  }
}

autoButton.addEventListener("click", () => {
  if (auto) {
    stopAuto();
    return;
  }
  clearPageErrors();
  auto = true;
  autoButton.setAttribute("aria-pressed", "true");
  void runAuto(++autoToken);
});

// --- benchmark ------------------------------------------------------------------

function setBusy(busy: boolean): void {
  for (const element of [
    prevButton,
    nextButton,
    autoButton,
    contentSelect,
    fileInput,
    durationInput,
  ]) {
    element.disabled = busy;
  }
  benchmarkButton.textContent = busy ? "Stop benchmark" : "Run benchmark";
}

/**
 * Timestamps of about `IDLE_TICKS` animation frames while nothing animates.
 * Gives up after `IDLE_TIMEOUT_MS` (frames stop in a hidden tab) or when
 * cancelled, and returns what it has.
 */
function idleFrameTimestamps(isCancelled: () => boolean): Promise<number[]> {
  return new Promise((resolve) => {
    const timestamps: number[] = [];
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(timestamps);
    };
    const timer = setTimeout(finish, IDLE_TIMEOUT_MS);
    const tick = (timestamp: number) => {
      if (finished) return;
      timestamps.push(timestamp);
      if (timestamps.length >= IDLE_TICKS || isCancelled()) finish();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function runBenchmark(): Promise<void> {
  if (!content) return;
  clearPageErrors();
  stopAuto();
  const run = { cancelled: false };
  benchmarkRun = run;
  const token = contentToken;
  const aborted = () => run.cancelled || token !== contentToken;
  setBusy(true);
  resultBox.hidden = true;
  setStatus("Benchmark: starting...");
  try {
    // Start from the first step, shown without a transition.
    buildPlayer(0);
    const mine = generation;
    if (player?.index === null) await move(() => {});
    // Let the pages next to the first one decode before measuring.
    await sleep(600, aborted);
    // Nothing is animating now: measure the display's rate from idle frames,
    // so the run is not judged by its own frames.
    setStatus("Benchmark: measuring the display refresh rate...");
    const refreshHz = measureRefreshHz(await idleFrameTimestamps(aborted));
    monitor.recorder.reset();
    updateStats();
    const total = player?.steps.length ?? 0;
    const planned = Math.min(total - 1, BENCHMARK_LIMIT);
    const durations: number[] = [];
    let played = 0;
    while (played < planned && !aborted() && player && mine === generation) {
      setStatus(`Benchmark: transition ${played + 1} of ${planned}...`);
      const outcome = await move(() => player?.next());
      if (outcome !== "moved") break;
      const index = player?.index;
      if (index !== null && index !== undefined) {
        durations.push(player!.steps[index]!.transitionMs);
      }
      played++;
      await sleep(BENCHMARK_PAUSE_MS, aborted);
    }
    if (aborted() || !player || mine !== generation) {
      setStatus("Benchmark stopped.");
      return;
    }
    const stats = monitor.recorder.stats(refreshHz ?? undefined);
    resultText.value = formatBenchmark({
      content: content.name,
      stepsPlayed: played,
      stepCount: total,
      transitions: monitor.recorder.runs,
      canvasWidth: size.width,
      canvasHeight: size.height,
      pixelRatio: size.pixelRatio,
      overrideMs,
      durationsMs: durations,
      userAgent: navigator.userAgent,
      stats,
    });
    copyNote.textContent = "";
    resultBox.hidden = false;
    setSettingsOpen(true);
    setStatus(
      played < planned
        ? `Benchmark ended early after ${played} of ${planned} transitions.`
        : "Benchmark done.",
    );
    resultText.scrollIntoView({ block: "nearest" });
  } finally {
    if (benchmarkRun === run) benchmarkRun = null;
    setBusy(false);
  }
}

benchmarkButton.addEventListener("click", () => {
  if (benchmarkRun) stopBenchmark();
  else void runBenchmark();
});

copyButton.addEventListener("click", async () => {
  const text = resultText.value;
  resultText.focus();
  resultText.select();
  resultText.setSelectionRange(0, text.length);
  // The clipboard API needs https or localhost; a phone on the local network
  // uses plain http, so fall back to the old command, then to the selection.
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      copyNote.textContent = "Copied.";
      return;
    }
  } catch {
    // Try the fallback.
  }
  try {
    if (document.execCommand("copy")) {
      copyNote.textContent = "Copied.";
      return;
    }
  } catch {
    // Leave the text selected.
  }
  copyNote.textContent = "Text selected: use the Copy command of your device.";
});

// --- panel ------------------------------------------------------------------------

function setSettingsOpen(open: boolean): void {
  settings.hidden = !open;
  settingsToggle.setAttribute("aria-expanded", String(open));
}

settingsToggle.addEventListener("click", () =>
  setSettingsOpen(Boolean(settings.hidden)),
);

hidePanel.addEventListener("click", () => {
  panel.hidden = true;
  showPanel.hidden = false;
  showPanel.focus();
});
showPanel.addEventListener("click", () => {
  panel.hidden = false;
  showPanel.hidden = true;
  nextButton.focus();
});

// --- size ---------------------------------------------------------------------------

new ResizeObserver(applySize).observe(stage);
window.addEventListener("resize", applySize);
window.addEventListener("orientationchange", applySize);
/** The pixel ratio changes with browser zoom or a move to another display. */
function watchPixelRatio(): void {
  const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  query.addEventListener(
    "change",
    () => {
      applySize();
      watchPixelRatio();
    },
    { once: true },
  );
}
watchPixelRatio();

updatePosition();
loadChoice("ltr");
