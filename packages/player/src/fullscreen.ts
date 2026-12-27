/** `navigator.keyboard`, in Chromium only and not in TypeScript's DOM types. */
interface KeyboardLock {
  lock?(keys: string[]): Promise<void>;
  unlock?(): void;
}

export interface FullscreenOptions {
  /** Default: the global document. */
  document?: Document;
  /**
   * Sends Esc to the page while fullscreen, where the browser can and the user
   * allows it; holding Esc then leaves. Elsewhere Esc leaves fullscreen, as it
   * does without this. Default: off.
   */
  lockEscape?: boolean;
}

export interface Fullscreen {
  /** Whether the browser lets this page go fullscreen. */
  readonly supported: boolean;
  /** Whether the page is fullscreen now. */
  isActive(): boolean;
  /**
   * Enters or leaves fullscreen. Call it from a click or a key press, or the
   * browser refuses. Never rejects: a refusal changes nothing.
   */
  toggle(): Promise<void>;
  /** Calls `listener` after each change, however it came. Returns the undo. */
  subscribe(listener: () => void): () => void;
}

/**
 * Fullscreen for the whole page, so toolbars and menus stay visible. Read the
 * state from `isActive` and `subscribe`, not from `toggle`: Esc and the browser
 * can leave fullscreen too. Create it once per page.
 */
export function createFullscreen(options: FullscreenOptions = {}): Fullscreen {
  const doc = options.document ?? document;
  const isActive = (): boolean => Boolean(doc.fullscreenElement);

  if (options.lockEscape) {
    const keyboard = (
      doc.defaultView?.navigator as { keyboard?: KeyboardLock } | undefined
    )?.keyboard;
    doc.addEventListener("fullscreenchange", () => {
      if (isActive()) keyboard?.lock?.(["Escape"]).catch(() => {});
      else keyboard?.unlock?.();
    });
  }

  return {
    // Missing on iPhones, and false where a frame or a setting forbids it.
    supported: Boolean(doc.fullscreenEnabled),
    isActive,
    async toggle() {
      try {
        if (isActive()) await doc.exitFullscreen();
        else await doc.documentElement.requestFullscreen();
      } catch {
        // Refused: no change event comes, so the state shown stays right.
      }
    },
    subscribe(listener) {
      doc.addEventListener("fullscreenchange", listener);
      return () => doc.removeEventListener("fullscreenchange", listener);
    },
  };
}
