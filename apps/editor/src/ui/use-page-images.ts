import { useEffect, useState, useSyncExternalStore } from "react";
import type { Cbz } from "@cellwalker/cbz";
import {
  createPageImages,
  type PageImages,
  type PageImageState,
} from "../canvas/page-images.js";

type Snapshot = ReadonlyMap<string, PageImageState>;
const EMPTY: Snapshot = new Map();

/**
 * Holds the current page images, which are made when a book is attached and
 * disposed when it is detached. Remembers the wanted window across that, so
 * StrictMode's detach and attach leaves the same pages loading.
 */
function createHost() {
  let inner: PageImages | null = null;
  let stop = () => undefined as void;
  let window: [readonly string[], readonly string[]] = [[], []];
  let snapshot: Snapshot = EMPTY;
  const listeners = new Set<() => void>();
  const set = (next: Snapshot) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    attach(cbz: Cbz) {
      const images = createPageImages({
        readPage: (path) => cbz.readPage(path),
        createObjectURL: (blob) => URL.createObjectURL(blob),
        revokeObjectURL: (url) => URL.revokeObjectURL(url),
      });
      inner = images;
      stop = images.subscribe(() => set(images.getSnapshot()));
      images.setWindow(...window);
    },
    detach() {
      stop();
      inner?.dispose();
      inner = null;
      set(EMPTY);
    },
    setWindow(current: readonly string[], near: readonly string[]) {
      window = [current, near];
      inner?.setWindow(current, near);
    },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * The page images for a book's archive: keeps the `current` pages loaded
 * first, then the `near` ones, and returns what has loaded. The set is
 * rebuilt when the book changes and disposed on unmount.
 */
export function usePageImages(
  cbz: Cbz,
  current: readonly string[],
  near: readonly string[],
): Snapshot {
  const [host] = useState(createHost);
  useEffect(() => {
    host.attach(cbz);
    return () => host.detach();
  }, [host, cbz]);
  useEffect(() => {
    host.setWindow(current, near);
  }, [host, current, near]);
  return useSyncExternalStore(host.subscribe, host.getSnapshot);
}
