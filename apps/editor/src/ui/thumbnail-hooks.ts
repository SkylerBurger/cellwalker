import {
  createContext,
  useContext,
  useEffect,
  useState,
  type RefObject,
} from "react";
import type { PageReader } from "../book/page-source.js";
import {
  createThumbnailProvider,
  type ThumbnailProvider,
  type ThumbnailState,
} from "../thumbnails/provider.js";
import { renderBrowserThumbnail } from "../thumbnails/render.js";
import type { VisibilityHub } from "./visibility.js";

export interface ThumbnailSource {
  /** New for each provider. Key a list by it, so no thumbnail outlives its provider. */
  id: number;
  provider: ThumbnailProvider;
}

/** The open book's thumbnails, or null while there is no provider yet. */
export const ThumbnailSourceContext = createContext<ThumbnailSource | null>(
  null,
);
export const VisibilityContext = createContext<VisibilityHub | null>(null);

export function createBrowserThumbnailProvider(
  reader: PageReader,
): ThumbnailProvider {
  return createThumbnailProvider({
    readPage: (path) => reader.readPage(path),
    makeThumbnail: renderBrowserThumbnail,
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
  });
}

/** True while the element is near the strip's visible area. */
export function useNearVisible(ref: RefObject<Element | null>): boolean {
  const hub = useContext(VisibilityContext);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!hub || !element) return;
    return hub.observe(element, setNear);
  }, [hub, ref]);
  return near;
}

/** The thumbnail state for a page, requested only while `wanted` is true. */
export function useThumbnail(
  path: string,
  wanted: boolean,
): ThumbnailState | undefined {
  const provider = useContext(ThumbnailSourceContext)?.provider;
  const [state, setState] = useState<ThumbnailState>();
  useEffect(() => {
    if (!provider || !wanted) return;
    return provider.request(path, setState);
  }, [provider, path, wanted]);
  return state;
}
