import { describe, expect, it, vi } from "vitest";
import {
  createAppUpdate,
  type UpdateRegistration,
  type UpdateWorker,
} from "./app-update.js";
import { hasUnsavedWork } from "./unsaved-work.js";

class FakeWorker implements UpdateWorker {
  listeners: (() => void)[] = [];
  postMessage = vi.fn();
  constructor(public state: string) {}
  addEventListener(_type: string, listener: () => void) {
    this.listeners.push(listener);
  }
  become(state: string) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

class FakeRegistration implements UpdateRegistration {
  active: FakeWorker | null = new FakeWorker("activated");
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  found = () => {};
  addEventListener(_type: string, listener: () => void) {
    this.found = listener;
  }
  /** A new version downloads and waits. */
  download() {
    const worker = new FakeWorker("installing");
    this.installing = worker;
    this.found();
    this.installing = null;
    this.waiting = worker;
    worker.become("installed");
    return worker;
  }
  /** The waiting version takes over, whichever window asked. */
  activate() {
    const worker = this.waiting!;
    this.waiting = null;
    this.active = worker;
    worker.become("activated");
  }
}

function openWindow(registration: FakeRegistration) {
  const page = { unsaved: false, reload: vi.fn() };
  const { store, watch } = createAppUpdate({
    hasUnsavedWork: () => page.unsaved,
    reload: page.reload,
  });
  watch(registration);
  return Object.assign(page, { state: () => store.getState() });
}

describe("createAppUpdate", () => {
  it("does not call the first install an update", () => {
    const registration = new FakeRegistration();
    registration.active = null;
    const page = openWindow(registration);
    registration.download();
    expect(page.state().ready).toBe(false);
  });

  it("offers a version that downloads while the window is open", () => {
    const registration = new FakeRegistration();
    const page = openWindow(registration);
    expect(page.state().ready).toBe(false);
    registration.download();
    expect(page.state().ready).toBe(true);
    expect(page.reload).not.toHaveBeenCalled();
  });

  it("offers a version that was already waiting", () => {
    const registration = new FakeRegistration();
    registration.download();
    expect(openWindow(registration).state().ready).toBe(true);
  });

  it("reloads once the new version is active, not before", () => {
    const registration = new FakeRegistration();
    const page = openWindow(registration);
    const worker = registration.download();
    page.state().update();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(page.reload).not.toHaveBeenCalled();
    registration.activate();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it("does nothing while work is unsaved", () => {
    const registration = new FakeRegistration();
    const page = openWindow(registration);
    const worker = registration.download();
    page.unsaved = true;
    page.state().update();
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it("does not reload over an edit made while the version activates", () => {
    const registration = new FakeRegistration();
    const page = openWindow(registration);
    registration.download();
    page.state().update();
    page.unsaved = true;
    registration.activate();
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.state().ready).toBe(true);
  });

  it("leaves other windows alone, and lets them update later", () => {
    const registration = new FakeRegistration();
    registration.download();
    const asked = openWindow(registration);
    const other = openWindow(registration);
    asked.state().update();
    registration.activate();
    expect(asked.reload).toHaveBeenCalledTimes(1);
    expect(other.reload).not.toHaveBeenCalled();
    expect(other.state().ready).toBe(true);
    other.state().update();
    expect(other.reload).toHaveBeenCalledTimes(1);
  });

  it("hides the offer until later", () => {
    const registration = new FakeRegistration();
    const page = openWindow(registration);
    registration.download();
    page.state().later();
    expect(page.state().ready).toBe(false);
  });
});

describe("hasUnsavedWork", () => {
  const saved = { edited: false, saving: false, writingFiles: 0 };
  it("covers edits, a running save and files being written", () => {
    expect(hasUnsavedWork(saved)).toBe(false);
    expect(hasUnsavedWork({ ...saved, edited: true })).toBe(true);
    expect(hasUnsavedWork({ ...saved, saving: true })).toBe(true);
    expect(hasUnsavedWork({ ...saved, writingFiles: 1 })).toBe(true);
  });
});
