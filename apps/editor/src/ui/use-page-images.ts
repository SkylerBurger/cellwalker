import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createPageImages,
  type PageImages,
  type PageImageState,
} from "../canvas/page-images.js";

/** What the images are read from. */
interface PageImageReader {
  readPage(path: string): Promise<Blob>;
}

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
    attach(reader: PageImageReader) {
      const images = createPageImages({
        readPage: (path) => reader.readPage(path),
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
 * The page images from a book's reader: keeps the `current` pages loaded
 * first, then the `near` ones, and returns what has loaded. The set is
 * rebuilt when the reader changes and disposed on unmount.
 */
export function usePageImages(
  reader: PageImageReader,
  current: readonly string[],
  near: readonly string[],
): Snapshot {
  const [host] = useState(createHost);
  useEffect(() => {
    host.attach(reader);
    return () => host.detach();
  }, [host, reader]);
  useEffect(() => {
    host.setWindow(current, near);
  }, [host, current, near]);
  return useSyncExternalStore(host.subscribe, host.getSnapshot);
}
