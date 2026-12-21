import { CbzError, openCbz } from "@cellwalker/cbz";
import { Reader, attachInput, type ReaderEvent } from "@cellwalker/player";
import { createBookOpener } from "./open-book.js";
import {
  EMPTY_BOOK_MESSAGE,
  PAGE_ERROR_MESSAGE,
  fallbackNotice,
  formatPosition,
  modeToggleLabel,
  openErrorMessage,
  otherMode,
  showModeToggle,
} from "./view-state.js";
import "./style.css";

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} element`);
  return found as T;
}

const canvas = el<HTMLCanvasElement>("player-canvas");
const toolbar = el("toolbar");
const bookName = el("book-name");
const modeButton = el<HTMLButtonElement>("mode-button");
const position = el("position");
const emptyState = el("empty-state");
const message = el("message");
const fileInput = el<HTMLInputElement>("file-input");

let messageTimer: ReturnType<typeof setTimeout> | undefined;
function showMessage(text: string, tone: "info" | "error" = "info"): void {
  message.textContent = text;
  message.className = tone;
  message.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => (message.hidden = true), 6000);
}

function updateToolbar(): void {
  const mode = reader.mode;
  modeButton.hidden = mode === null || !showModeToggle(reader.canGuide);
  if (mode !== null) modeButton.textContent = modeToggleLabel(mode);
  position.textContent = formatPosition(reader.index, reader.stepCount);
}

function onEvent(event: ReaderEvent): void {
  switch (event.type) {
    case "loaded": {
      const notice = fallbackNotice(event.fallback);
      if (event.stepCount === 0) showMessage(EMPTY_BOOK_MESSAGE, "error");
      else {
        emptyState.hidden = true;
        toolbar.hidden = false;
        if (notice) showMessage(notice);
      }
      updateToolbar();
      break;
    }
    case "mode":
      updateToolbar();
      break;
    case "position":
      position.textContent = formatPosition(event.index, event.stepCount);
      break;
    case "error":
    case "page-skipped":
      showMessage(PAGE_ERROR_MESSAGE, "error");
      break;
  }
}

const reader = new Reader({ canvas, onEvent });

const open = createBookOpener({
  openCbz: (file) => openCbz(file),
  reader,
  onLoaded: (_book, file) => {
    bookName.textContent = file.name;
    document.title = `${file.name} - cellwalker`;
    updateToolbar();
  },
  onError: (error) => {
    if (!(error instanceof CbzError)) console.error(error);
    showMessage(openErrorMessage(error), "error");
  },
});

function resize(): void {
  reader.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio);
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener("resize", resize);
resize();

attachInput(canvas, reader, {
  onMenu: () => {
    if (emptyState.hidden) toolbar.hidden = !toolbar.hidden;
  },
});

modeButton.addEventListener("click", () => {
  if (reader.mode !== null) void reader.setMode(otherMode(reader.mode));
});

const chooseFile = (): void => fileInput.click();
el("open-button").addEventListener("click", chooseFile);
el("open-comic").addEventListener("click", chooseFile);
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void open(file);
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
  if (file) void open(file);
});
