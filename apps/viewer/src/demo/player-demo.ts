// Dev-only demo for the reader and its input; not part of the production build.
import "./player-demo.css";
import {
  attachInput,
  Reader,
  type InputTarget,
  type ReaderBook,
  type ReaderEvent,
  type ReaderMode,
  type Step,
  visibleArea,
  ZOOM_TOLERANCE,
} from "@cellwalker/player";
import { formatBenchmark } from "./benchmark-report.js";
import { loadCbzContent } from "./cbz-content.js";
import { describeIssues, type Content } from "./content.js";
import { FrameMonitor } from "./frame-monitor.js";
import { measureRefreshHz } from "./frame-stats.js";
import {
  describeLoaded,
  describePageSkipped,
  errorText,
  formatElapsed,
} from "./reader-status.js";
import { buildSampleBook, SAMPLE_BOOK_NAMES } from "./sample-book.js";
import { measuringLabel } from "../view-state.js";
import { StatusMessage } from "./status-message.js";
import {
  DEFAULT_PRESET_ID,
  findPreset,
  TAP_ZONE_PRESETS,
  zonesOnScreen,
} from "./tap-zone-presets.js";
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
const modeGroup = $("mode");
const guidedButton = $<HTMLButtonElement>("mode-guided");
const pageButton = $<HTMLButtonElement>("mode-page");
const timingOut = $<HTMLOutputElement>("timing");
const zoneOverlay = $("zone-overlay");
const zonePicker = $<HTMLSelectElement>("tap-zones");
const showZonesBox = $<HTMLInputElement>("show-zones");
const doubleTapBox = $<HTMLInputElement>("double-tap");
const doubleTapDelayInput = $<HTMLInputElement>("double-tap-delay");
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
/** Bumped for every `loaded` and `mode` event; a wait for an older one is void. */
let generation = 0;
/** Bumped for every content choice; results of older loads are dropped. */
let contentToken = 0;
/** Bumped for every mode switch asked for and every load. */
let switchToken = 0;
let overrideMs: number | null = null;
let openedFile: File | null = null;
let auto = false;
let autoToken = 0;
let benchmarkRun: { cancelled: boolean } | null = null;
let size = { width: 0, height: 0, pixelRatio: 1 };
/** The step the reader last moved to, for the benchmark's durations. */
let currentStep: Step | null = null;
/** The mode being switched to, while a switch is in progress. */
let switching: ReaderMode | null = null;
let loadStartedAt: number | null = null;
let switchStartedAt: number | null = null;
let loadMs: number | null = null;
let switchTiming: { mode: ReaderMode; ms: number } | null = null;
let menuTaps = 0;
let presetId = DEFAULT_PRESET_ID;
let detachInput: (() => void) | null = null;

// --- small helpers ------------------------------------------------------------

const status = new StatusMessage();

const reader = new Reader({
  canvas,
  clock: monitor.clock,
  onEvent: (event) => handleEvent(event),
});

/** Mode switches animate unless the user prefers reduced motion (0 = a cut). */
const modeSwitchDefaultMs = reader.modeSwitchMs;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const applyReducedMotion = (): void => {
  reader.modeSwitchMs = reducedMotion.matches ? 0 : modeSwitchDefaultMs;
};
applyReducedMotion();
reducedMotion.addEventListener("change", applyReducedMotion);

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

/** Notices stay until the next user action or content change. */
function addNotice(text: string): void {
  status.addNotice(text);
  renderStatus();
}

function clearSticky(): void {
  status.clearSticky();
  renderStatus();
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
  const total = reader.stepCount;
  const index = reader.index;
  positionOut.textContent =
    total === 0 ? "- / -" : `${index === null ? "-" : index + 1} / ${total}`;
  positionOut.dataset.mode = reader.mode ?? "";
  positionOut.dataset.index = index === null ? "" : String(index + 1);
  positionOut.dataset.total = String(total);
}

function updateModeControls(): void {
  const mode = reader.mode;
  // A switch can be reversed while it runs, so only a benchmark locks the
  // buttons; the pressed one is where the reader is heading.
  const target = reader.targetMode;
  const busy = benchmarkRun !== null;
  modeGroup.dataset.mode = mode ?? "";
  modeGroup.dataset.switching = switching ?? "";
  modeGroup.setAttribute("aria-busy", String(switching !== null));
  guidedButton.setAttribute("aria-pressed", String(target === "guided"));
  pageButton.setAttribute("aria-pressed", String(target === "page"));
  guidedButton.disabled = mode === null || !reader.canGuide || busy;
  pageButton.disabled = mode === null || busy;
  guidedButton.textContent =
    switching === "guided" ? "Guided (working...)" : "Guided";
  pageButton.textContent = switching === "page" ? "Page (working...)" : "Page";
}

function updateTiming(): void {
  const lines: string[] = [];
  if (loadMs !== null) lines.push(`Opened in ${formatElapsed(loadMs)}`);
  if (switchTiming) {
    lines.push(
      `Switched to ${switchTiming.mode} in ${formatElapsed(switchTiming.ms)}`,
    );
  }
  timingOut.textContent = lines.join("\n");
  timingOut.dataset.loadMs = loadMs === null ? "" : String(Math.round(loadMs));
  timingOut.dataset.switchMs = switchTiming
    ? String(Math.round(switchTiming.ms))
    : "";
  timingOut.dataset.switchMode = switchTiming?.mode ?? "";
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

// --- events from the reader ----------------------------------------------------

function handleEvent(event: ReaderEvent): void {
  switch (event.type) {
    case "loaded": {
      generation++;
      switchToken++;
      switching = null;
      currentStep = null;
      cancelWaiter("lost");
      // A replaced player may have left a loading message behind.
      setStatus("");
      const lines = describeLoaded(event);
      for (const line of lines) addNotice(line);
      if (loadStartedAt !== null) {
        loadMs = performance.now() - loadStartedAt;
        loadStartedAt = null;
      }
      switchTiming = null;
      switchStartedAt = null;
      const issues = describeIssues(event.issues);
      showNotes(content, issues ? [...lines, issues] : lines);
      updateTiming();
      updatePosition();
      updateModeControls();
      refreshZoneOverlay();
      break;
    }
    case "measuring":
      setStatus(measuringLabel(event.done, event.total));
      break;
    case "mode":
      generation++;
      switching = null;
      currentStep = null;
      cancelWaiter("lost");
      setStatus("");
      if (switchStartedAt !== null) {
        switchTiming = {
          mode: event.mode,
          ms: performance.now() - switchStartedAt,
        };
        switchStartedAt = null;
      }
      updateTiming();
      updatePosition();
      updateModeControls();
      break;
    case "position":
      currentStep = event.step;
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
    case "page-skipped":
      addPageError(describePageSkipped(event.file, event.cause));
      break;
    case "boundary":
      setStatus(
        event.edge === "start" ? "Start of the book" : "End of the book",
      );
      if (waiter && waiter.generation === generation) waiter.done("boundary");
      break;
  }
}

function applySize(): void {
  const rect = stage.getBoundingClientRect();
  const width = Math.max(0, Math.floor(rect.width * 100) / 100);
  const height = Math.max(0, Math.floor(rect.height * 100) / 100);
  size = { width, height, pixelRatio: window.devicePixelRatio || 1 };
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  reader.resize(width, height, size.pixelRatio);
  positionZoneOverlay();
}

/**
 * The content's book, with the duration override applied to its walkthrough.
 * The override changes how long steps take, not which steps there are.
 */
function bookFor(source: Content): ReaderBook {
  const { book } = source;
  const ms = overrideMs;
  if (ms === null) return book;
  return {
    pages: book.pages,
    readPage: (path) => book.readPage(path),
    readPageSize: (path) => book.readPageSize(path),
    readWalkthrough: async () => {
      const result = await book.readWalkthrough();
      return result?.ok
        ? { ...result, walkthrough: withTransitionMs(result.walkthrough, ms) }
        : result;
    },
  };
}

/** Opens the content in the reader, from the start. */
async function openContent(source: Content): Promise<void> {
  loadStartedAt = performance.now();
  loadMs = null;
  switchTiming = null;
  updateTiming();
  try {
    await reader.load(bookFor(source));
  } catch (error) {
    setStatus(`Could not open ${source.name}: ${errorText(error)}`, "error");
  }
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

function showNotes(shown: Content | null, extra: string[] = []): void {
  notesLine.textContent = shown ? [...shown.notes, ...extra].join("\n") : "";
}

async function loadContent(
  label: string,
  loader: () => Promise<Content>,
): Promise<void> {
  const token = ++contentToken;
  clearSticky();
  stopAuto();
  stopBenchmark();
  resultBox.hidden = true;
  setStatus(`Loading ${label}...`);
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
  const old = content;
  content = next;
  monitor.recorder.reset();
  updateStats();
  await openContent(next);
  // The reader has dropped the old book by now; only then is it closed.
  await old?.dispose();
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
  clearSticky();
  stopAuto();
  // The book starts over: the override changes the walkthrough it reads.
  void openContent(content);
});

// --- navigation -----------------------------------------------------------------

function userMove(delta: 1 | -1): void {
  clearSticky();
  stopAuto();
  if (delta > 0) reader.next();
  else reader.prev();
}

prevButton.addEventListener("click", () => userMove(-1));
nextButton.addEventListener("click", () => userMove(1));

// --- input -----------------------------------------------------------------------

/** What the input drives: user moves and zooms, which also stop auto-play. */
const inputTarget: InputTarget = {
  next: () => userMove(1),
  prev: () => userMove(-1),
  get readingDirection() {
    return reader.readingDirection;
  },
  get zoom() {
    return reader.zoom;
  },
  zoomAt: (x, y, factor) => {
    stopAuto();
    reader.zoomAt(x, y, factor);
  },
  panBy: (dx, dy) => {
    stopAuto();
    reader.panBy(dx, dy);
  },
  settleZoom: () => reader.settleZoom(),
  doubleTapTarget: (x, y) => reader.doubleTapTarget(x, y),
  doubleTapAt: (x, y) => {
    stopAuto();
    return reader.doubleTapAt(x, y);
  },
};

function onMenu(): void {
  menuTaps++;
  setStatus(`Menu tap ${menuTaps}: the menu zone was hit.`);
}

function attachZones(): void {
  detachInput?.();
  detachInput = attachInput(stage, inputTarget, {
    tapZones: findPreset(presetId).zones,
    onMenu,
    doubleTap: {
      enabled: doubleTapBox.checked,
      delay: Math.max(0, Number(doubleTapDelayInput.value) || 0),
    },
  });
}

const ACTION_LABELS = { previous: "Previous", next: "Next", menu: "Menu" };

function refreshZoneOverlay(): void {
  const { readingDirection } = reader;
  stage.dataset.direction = readingDirection;
  zoneOverlay.hidden = !showZonesBox.checked;
  zoneOverlay.replaceChildren();
  if (zoneOverlay.hidden) return;
  for (const zone of zonesOnScreen(
    findPreset(presetId).zones,
    readingDirection,
  )) {
    const box = document.createElement("div");
    box.className = "zone";
    box.dataset.action = zone.action;
    box.style.left = `${zone.x * 100}%`;
    box.style.top = `${zone.y * 100}%`;
    box.style.width = `${zone.w * 100}%`;
    box.style.height = `${zone.h * 100}%`;
    box.textContent = ACTION_LABELS[zone.action];
    zoneOverlay.append(box);
  }
  positionZoneOverlay();
}

/**
 * Lays the overlay over the part of the stage input hears taps in, so the
 * drawn zones match the real ones while zoomed and panned. Only the container
 * moves; the zones inside are fractions of it. Zoom scales everything on
 * screen, so the text and borders are shrunk by the zoom to stay readable.
 */
function positionZoneOverlay(): void {
  if (zoneOverlay.hidden) return;
  const viewport = window.visualViewport ?? null;
  const rect = stage.getBoundingClientRect();
  const area = visibleArea(rect, viewport);
  zoneOverlay.style.visibility = area === null ? "hidden" : "visible";
  if (area === null) return;
  const zoom =
    viewport !== null && viewport.scale > 1 + ZOOM_TOLERANCE
      ? viewport.scale
      : 1;
  zoneOverlay.style.left = `${area.left - rect.left}px`;
  zoneOverlay.style.top = `${area.top - rect.top}px`;
  zoneOverlay.style.width = `${area.width}px`;
  zoneOverlay.style.height = `${area.height}px`;
  zoneOverlay.style.setProperty("--zoom", String(zoom));
}
window.visualViewport?.addEventListener("resize", positionZoneOverlay);
window.visualViewport?.addEventListener("scroll", positionZoneOverlay);

for (const preset of TAP_ZONE_PRESETS) {
  zonePicker.append(new Option(preset.label, preset.id));
}
zonePicker.value = presetId;
zonePicker.addEventListener("change", () => {
  presetId = findPreset(zonePicker.value).id;
  attachZones();
  refreshZoneOverlay();
});
showZonesBox.addEventListener("change", refreshZoneOverlay);
function onDoubleTapChange(): void {
  doubleTapDelayInput.disabled = !doubleTapBox.checked;
  attachZones();
}
doubleTapBox.addEventListener("change", onDoubleTapChange);
doubleTapDelayInput.addEventListener("change", attachZones);

// --- mode ------------------------------------------------------------------------------

async function switchMode(mode: ReaderMode): Promise<void> {
  if (benchmarkRun || reader.mode === null || reader.targetMode === mode)
    return;
  clearSticky();
  stopAuto();
  const token = ++switchToken;
  const loadToken = contentToken;
  switching = mode;
  switchStartedAt = performance.now();
  updateModeControls();
  setStatus(
    mode === "page"
      ? "Switching to page mode (reading page sizes)..."
      : "Switching to guided mode...",
  );
  try {
    const done = reader.setMode(mode);
    // targetMode already says where it heads.
    updateModeControls();
    await done;
  } catch (error) {
    setStatus(`Mode switch failed: ${errorText(error)}`, "error");
  }
  if (token !== switchToken) return;
  switching = null;
  switchStartedAt = null;
  updateModeControls();
  if (reader.mode !== mode && loadToken === contentToken) {
    // The reader stayed where it was: no page has a usable size.
    setStatus(`Could not switch to ${mode} mode.`, "error");
  }
}

guidedButton.addEventListener("click", () => void switchMode("guided"));
pageButton.addEventListener("click", () => void switchMode("page"));

async function runAuto(token: number): Promise<void> {
  const cancelled = () => token !== autoToken;
  while (!cancelled()) {
    await sleep(AUTO_PAUSE_MS, cancelled);
    if (cancelled() || reader.mode === null) return;
    const outcome = await move(() => reader.next());
    if (cancelled() || outcome === "lost") return;
    if (outcome === "boundary" || outcome === "timeout") {
      await sleep(AUTO_PAUSE_MS, cancelled);
      if (cancelled() || reader.mode === null) return;
      const back = await move(() => {
        if (reader.stepCount > 0) reader.goTo(0);
      });
      if (cancelled() || back === "lost") return;
    }
  }
}

autoButton.addEventListener("click", () => {
  if (auto) {
    stopAuto();
    return;
  }
  clearSticky();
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
  updateModeControls();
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
  clearSticky();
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
    await openContent(content);
    if (aborted()) {
      setStatus("Benchmark stopped.");
      return;
    }
    const mine = generation;
    if (reader.index === null) await move(() => {});
    // Let the pages next to the first one decode before measuring.
    await sleep(600, aborted);
    // Nothing is animating now: measure the display's rate from idle frames,
    // so the run is not judged by its own frames.
    setStatus("Benchmark: measuring the display refresh rate...");
    const refreshHz = measureRefreshHz(await idleFrameTimestamps(aborted));
    monitor.recorder.reset();
    updateStats();
    const total = reader.stepCount;
    const planned = Math.min(total - 1, BENCHMARK_LIMIT);
    const durations: number[] = [];
    let played = 0;
    while (played < planned && !aborted() && mine === generation) {
      setStatus(`Benchmark: transition ${played + 1} of ${planned}...`);
      const outcome = await move(() => reader.next());
      if (outcome !== "moved") break;
      if (currentStep) durations.push(currentStep.transitionMs);
      played++;
      await sleep(BENCHMARK_PAUSE_MS, aborted);
    }
    if (aborted() || mine !== generation) {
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

attachZones();
updatePosition();
updateModeControls();
loadChoice("ltr");
