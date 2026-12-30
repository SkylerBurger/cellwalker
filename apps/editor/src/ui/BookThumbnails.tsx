import type { Cbz } from "@panelwalker/cbz";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ThumbnailSourceContext,
  createBrowserThumbnailProvider,
  type ThumbnailSource,
} from "./thumbnail-hooks.js";
import { usePageReader } from "./use-page-reader.js";

/**
 * Gives its children one shared thumbnail provider for the book's pages, and
 * disposes it when the book changes or the component unmounts. The provider is
 * made in an effect, so StrictMode's second run gets a new one, never a
 * disposed one. Until then the source is null, and the children still render.
 */
export function BookThumbnails({
  cbz,
  children,
}: {
  cbz: Cbz;
  children: ReactNode;
}) {
  const reader = usePageReader(cbz);
  const [source, setSource] = useState<ThumbnailSource | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const provider = createBrowserThumbnailProvider(reader);
    setSource({ id: nextId.current++, provider });
    return () => {
      provider.dispose();
      setSource(null);
    };
  }, [reader]);

  return (
    <ThumbnailSourceContext.Provider value={source}>
      {children}
    </ThumbnailSourceContext.Provider>
  );
}
