export interface LeaveTarget {
  getState(): { edited: boolean; flushDraft(): void };
}

interface Listenable {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addEventListener(type: string, listener: (event: any) => void): void;
}

/**
 * Browser wiring: writes a pending draft as soon as the page is hidden or
 * closing, and asks before leaving while there are unsaved edits.
 */
export function installLeaveHandlers(
  store: LeaveTarget,
  doc: Listenable & { visibilityState: string },
  win: Listenable,
): void {
  const flush = () => store.getState().flushDraft();
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "hidden") flush();
  });
  win.addEventListener("pagehide", flush);
  win.addEventListener("beforeunload", (event: BeforeUnloadEvent) => {
    if (!store.getState().edited) return;
    event.preventDefault();
    event.returnValue = "";
  });
}
