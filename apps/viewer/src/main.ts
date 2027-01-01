import { CbzError, openCbz } from "@panelwalker/cbz";
import {
  Reader,
  attachInput,
  createFullscreen,
  type ReaderEvent,
} from "@panelwalker/player";
import { COVER_SLIDE_MS, createCover, type CoverSlide } from "./cover.js";
import { consumeLaunchParam } from "./launch-param.js";
import { listenForLaunches } from "./launch-queue.js";
import { createBookOpener } from "./open-book.js";
import { setUpPageJump } from "./page-jump.js";
import { createPositionSaver } from "./position-saver.js";
import { browserStorage, createPositionStore } from "./position-store.js";
import {
  loadReading,
  saveReading,
  toStepMs,
  type ReadingSettings,
} from "./reading-settings.js";
import { fetchSampleComic } from "./sample-comic.js";
import { findSavedStart } from "./saved-start.js";
import { takeSharedComic } from "./shared-comic.js";
import { layoutFor, layoutZones } from "./tap-zone-layouts.js";
import { setUpTapZoneSettings } from "./tap-zone-settings.js";
import { loadTapZones, saveTapZones } from "./tap-zone-store.js";
import {
  applyTheme,
  loadTheme,
  saveTheme,
  styleSystemBars,
  type CapacitorWindow,
  type Theme,
} from "./theme.js";
import {
  EMPTY_BOOK_MESSAGE,
  PAGE_ERROR_MESSAGE,
  SAMPLE_ERROR_MESSAGE,
  SHARE_ERROR_MESSAGE,
  fallbackNotice,
  formatPosition,
  fullscreenLabel,
  modeToggleLabel,
  openErrorMessage,
  otherMode,
  showModeToggle,
} from "./view-state.js";

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} element`);
  return found as T;
}

const canvas = el<HTMLCanvasElement>("player-canvas");
const toolbar = el("toolbar");
const bookName = el("book-name");
const modeButton = el<HTMLButtonElement>("mode-button");
const modeLabel = el("mode-label");
const pageIcon = el("page-icon");
const guidedIcon = el("guided-icon");
const position = el("position");
const fullscreenButton = el<HTMLButtonElement>("fullscreen-button");
const enterIcon = el("enter-icon");
const leaveIcon = el("leave-icon");
const emptyState = el("empty-state");
const loadingState = el("loading-state");
const cover = createCover(el<HTMLImageElement>("cover"), slideSplashOff);
const message = el("message");
const fileInput = el<HTMLInputElement>("file-input");
const settings = el<HTMLDialogElement>("settings");
const pageJump = el<HTMLDialogElement>("page-jump");

const fullscreen = createFullscreen();
/** Whether the toolbar was hidden before fullscreen, to put it back so. */
let toolbarWasHidden = false;

let messageTimer: ReturnType<typeof setTimeout> | undefined;
function showMessage(text: string, tone: "info" | "error" = "info"): void {
  message.textContent = text;
  message.className = tone;
  message.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => (message.hidden = true), 6000);
}

/** What the splash covered, to put back when it goes away. */
let covered: { toolbar: boolean; emptyState: boolean } | null = null;
/** Opens that have started and not yet settled. The splash is up while any. */
let pendingOpens = 0;
/** A book is open, but its first page is not on screen yet. */
let awaitingPage = false;

function showLoading(): void {
  cover.reset();
  if (covered === null) {
    covered = {
      toolbar: toolbar.hasAttribute("hidden"),
      emptyState: emptyState.hasAttribute("hidden"),
    };
  }
  toolbar.hidden = true;
  emptyState.hidden = true;
  loadingState.hidden = false;
}

function hideLoading(): void {
  awaitingPage = false;
  cover.reset();
  loadingState.hidden = true;
  uncover();
}

/** Puts back what the splash covered, under it if it is still up. */
function uncover(): void {
  if (covered === null) return;
  toolbar.hidden = covered.toolbar;
  emptyState.hidden = covered.emptyState;
  covered = null;
}

/**
 * Slides the splash, with the cover filling it, off the page underneath, the
 * way a page turn goes: to the left, or to the right in a right-to-left book.
 */
function slideSplashOff(): CoverSlide | null {
  if (!reader.animate) return null;
  const x = reader.readingDirection === "rtl" ? "100%" : "-100%";
  return loadingState.animate(
    { transform: ["none", `translateX(${x})`] },
    // Stays off until the splash is hidden, so it cannot blink back.
    { duration: COVER_SLIDE_MS, easing: "ease-in-out", fill: "forwards" },
  );
}

/** The first page is up, or there is none: the splash goes, after the cover. */
function firstPageSettled(): void {
  if (!awaitingPage) return;
  awaitingPage = false;
  cover.finish(uncover, hideLoading);
}

/**
 * Counts pages in guided mode too, as "Go to page" does. Hidden until something
 * is shown, as there is then no page to go from either.
 */
function showPosition(): void {
  const page = reader.index === null ? null : reader.pageIndex;
  position.textContent = formatPosition(page, reader.pageCount);
  position.hidden = position.textContent === "";
}

function updateToolbar(): void {
  // The toggle follows where the reader is heading, so it can reverse a switch.
  const mode = reader.targetMode;
  modeButton.hidden = mode === null || !showModeToggle(reader.canGuide);
  if (mode !== null) {
    modeLabel.textContent = modeToggleLabel(mode);
    // SVG elements have no `hidden` property, only the attribute.
    pageIcon.toggleAttribute("hidden", otherMode(mode) !== "page");
    guidedIcon.toggleAttribute("hidden", otherMode(mode) !== "guided");
  }
  showPosition();
}

/** Never throws, so a rejected `Reader.load` or `setMode` is not ours. */
function onEvent(event: ReaderEvent): void {
  try {
    handleEvent(event);
  } catch (error) {
    console.error(error);
  }
}

function handleEvent(event: ReaderEvent): void {
  switch (event.type) {
    case "loaded": {
      const notice = fallbackNotice(event.fallback);
      if (event.stepCount === 0) {
        hideLoading();
        showMessage(EMPTY_BOOK_MESSAGE, "error");
      } else {
        // The splash stays until the first page is up; this is what it hides.
        covered = { toolbar: fullscreen.isActive(), emptyState: true };
        toolbarWasHidden = false; // A new book starts with it.
        if (notice) showMessage(notice);
      }
      updateToolbar();
      break;
    }
    case "mode":
      updateToolbar();
      break;
    case "position":
      showPosition();
      if (reader.mode !== null) {
        saver.record({ mode: reader.mode, index: event.index });
      }
      firstPageSettled();
      break;
    case "loading":
      // Done waiting with nothing shown: no page of the book can be. (A canvas
      // without a size stops the waiting too.)
      if (
        awaitingPage &&
        !event.loading &&
        reader.index === null &&
        canvas.clientWidth > 0 &&
        canvas.clientHeight > 0
      ) {
        covered = { toolbar: true, emptyState: false };
        firstPageSettled();
        showMessage(EMPTY_BOOK_MESSAGE, "error");
      }
      break;
    case "error":
      showMessage(PAGE_ERROR_MESSAGE, "error");
      break;
  }
}

type Cbz = Awaited<ReturnType<typeof openCbz>>;
const storage = browserStorage();
const store = createPositionStore(storage);
const saver = createPositionSaver((fp, pos) => store.put(fp, pos));

const reader = new Reader({ canvas, onEvent });

let reading = loadReading(storage);
const motionPicker = el<HTMLSelectElement>("motion");
const ownSpeedBox = el<HTMLInputElement>("own-speed");
const stepMsField = el<HTMLInputElement>("step-ms");
const marginsBox = el<HTMLInputElement>("margins");
motionPicker.value = reading.motion;
ownSpeedBox.checked = reading.ownSpeed;
marginsBox.checked = reading.margins;

const defaultPadding = reader.padding;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
function applyReading(): void {
  const { motion, ownSpeed, stepMs, margins } = reading;
  const animate =
    motion === "system" ? !reducedMotion.matches : motion === "on";
  reader.animate = animate;
  reader.stepMs = ownSpeed ? stepMs : null;
  reader.padding = margins ? defaultPadding : 0;
  ownSpeedBox.disabled = !animate;
  stepMsField.disabled = !(animate && ownSpeed);
  // What was typed may have been out of range, or not a number.
  stepMsField.valueAsNumber = stepMs;
  el("speed-note").hidden = animate;
}
applyReading();
reducedMotion.addEventListener("change", applyReading);
el("reading").addEventListener("change", () => {
  reading = {
    motion: motionPicker.value as ReadingSettings["motion"],
    ownSpeed: ownSpeedBox.checked,
    stepMs: toStepMs(stepMsField.valueAsNumber, reading.stepMs),
    margins: marginsBox.checked,
  };
  applyReading();
  saveReading(storage, reading);
});

const open = createBookOpener<Cbz>({
  openCbz: (file) => openCbz(file),
  findStart: (book) =>
    findSavedStart(book, (fingerprint) => {
      // It may be the open book, with a page turn not written yet.
      saver.flush();
      return store.get(fingerprint);
    }),
  reader,
  onLoading: (book, { start }) => {
    showLoading();
    awaitingPage = true;
    // Picking a book up again: its cover first, then the page.
    if (start && start.index > 0) void cover.show(book);
    saver.suspend();
  },
  onLoaded: (_book, file, { fingerprint }) => {
    bookName.textContent = file.name;
    document.title = `${file.name} - panelwalker`;
    updateToolbar();
    if (fingerprint !== undefined) saver.begin(fingerprint);
  },
  onError: (error) => {
    if (!(error instanceof CbzError)) console.error(error);
    showMessage(openErrorMessage(error), "error");
  },
});

/**
 * Opens a file behind the splash. It stays up until every open in flight has
 * settled and the first page of the book is on screen.
 */
async function openWithSplash(file: File | Promise<File>): Promise<boolean> {
  pendingOpens++;
  // They would cover the splash: a file can be dropped or launched over them.
  settings.close();
  pageJump.close();
  showLoading();
  try {
    return await open(file);
  } finally {
    if (--pendingOpens === 0 && !awaitingPage) hideLoading();
  }
}

/** Opens a comic that has to be fetched first, with a message if it can't be. */
async function openFetched(
  file: Promise<File>,
  errorMessage: string,
): Promise<void> {
  try {
    await openWithSplash(file);
  } catch (error) {
    console.error(error);
    showMessage(errorMessage, "error");
  }
}

let openingSample = false;
/** Once at a time: a link that starts the installed app asks for it twice. */
async function openSample(): Promise<void> {
  if (openingSample) return;
  openingSample = true;
  await openFetched(fetchSampleComic(), SAMPLE_ERROR_MESSAGE);
  openingSample = false;
}

listenForLaunches(openWithSplash, openSample);
const sharedKey = consumeLaunchParam("share");
if (sharedKey !== null)
  void openFetched(takeSharedComic(sharedKey), SHARE_ERROR_MESSAGE);
if (consumeLaunchParam("sample") !== null) void openSample();

function resize(): void {
  reader.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio);
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener("resize", resize);
resize();

// The splash hides the page, so keys must not turn it. Nor behind a dialog,
// where focus can be on the body (each dialog handles the keys inside it).
// Capturing on the window comes before the reader's own listener on the
// document.
window.addEventListener(
  "keydown",
  (event) => {
    const dialog = document.querySelector("dialog[open]");
    const behindDialog = dialog && !dialog.contains(event.target as Node);
    if (!loadingState.hidden || behindDialog) event.stopPropagation();
  },
  { capture: true },
);

let tapZones = loadTapZones(storage);
setUpTapZoneSettings(settings, tapZones, (changed) => {
  tapZones = changed;
  saveTapZones(storage, changed);
});

// The script in index.html has already applied it to the page.
const themePicker = settings.querySelector<HTMLSelectElement>("#theme select")!;
themePicker.value = loadTheme(storage);

/** The bars are over the comic, black by default, when nothing covers it. */
function styleBars(): void {
  const reading = covers.every((cover) => cover.hidden);
  const theme = reading ? "dark" : (themePicker.value as Theme);
  styleSystemBars(theme, window as CapacitorWindow);
}
const covers = [toolbar, emptyState, loadingState];
const coverObserver = new MutationObserver(styleBars);
for (const cover of covers) {
  coverObserver.observe(cover, { attributeFilter: ["hidden"] });
}
styleBars();

themePicker.addEventListener("change", () => {
  const theme = themePicker.value as Theme;
  applyTheme(theme, document);
  styleBars();
  saveTheme(storage, theme);
});
el("settings-button").addEventListener("click", () => settings.showModal());

const openPageJump = setUpPageJump(pageJump, position, reader);
document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key.toLowerCase() !== "g" || position.hidden) return;
  event.preventDefault(); // Else the G is typed into the field.
  openPageJump();
});

function showFullscreen(): void {
  const active = fullscreen.isActive();
  const label = fullscreenLabel(active);
  fullscreenButton.ariaLabel = label;
  fullscreenButton.title = `${label} (F)`;
  enterIcon.toggleAttribute("hidden", active);
  leaveIcon.toggleAttribute("hidden", !active);
}
// Capacitor's Android shell says it can, then cancels every request.
fullscreenButton.hidden =
  !fullscreen.supported || import.meta.env.MODE === "mobile";
showFullscreen();
fullscreen.subscribe(() => {
  showFullscreen();
  // The page gets the whole screen; a tap on the menu zone shows the toolbar.
  // Without a book there is none to hide, and the splash puts it back later.
  const hiddenNow = (hidden: boolean): boolean => {
    if (!fullscreen.isActive()) return toolbarWasHidden;
    toolbarWasHidden = hidden;
    return true;
  };
  if (covered?.emptyState) covered.toolbar = hiddenNow(covered.toolbar);
  else if (covered === null && emptyState.hidden)
    toolbar.hidden = hiddenNow(toolbar.hasAttribute("hidden"));
});
fullscreenButton.addEventListener("click", () => void fullscreen.toggle());
document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key.toLowerCase() !== "f") return;
  if (document.querySelector("dialog[open]")) return;
  // Entering needs a book, as the button does. Leaving always works.
  if (emptyState.hidden || fullscreen.isActive()) void fullscreen.toggle();
});

attachInput(canvas, reader, {
  // Asked at every tap, so a change works at once.
  tapZones: (direction) => layoutZones(layoutFor(tapZones, direction)),
  onMenu: () => {
    if (emptyState.hidden) toolbar.hidden = !toolbar.hidden;
  },
});

modeButton.addEventListener("click", () => {
  const target = reader.targetMode;
  if (target === null) return;
  void reader.setMode(otherMode(target));
  // targetMode already says where it heads; the mode event covers the end.
  updateToolbar();
});

const chooseFile = (): void => fileInput.click();
el("open-button").addEventListener("click", chooseFile);
el("open-comic").addEventListener("click", chooseFile);
el("open-sample").addEventListener("click", openSample);
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void openWithSplash(file);
});

document.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
document.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) document.body.classList.remove("dragging");
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const file = e.dataTransfer?.files[0];
  if (file) void openWithSplash(file);
});

window.addEventListener("pagehide", () => saver.flush());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saver.flush();
});
