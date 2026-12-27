import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PageReader } from "../book/page-source.js";
import type { ThumbnailProvider } from "../thumbnails/provider.js";
import {
  ProviderContext,
  createBrowserThumbnailProvider,
} from "./thumbnail-hooks.js";

/**
 * Gives its children a thumbnail provider for the book's pages, and disposes
 * it when the reader changes or the component unmounts. The provider is made in
 * an effect, so StrictMode's second run gets a new one, never a disposed one.
 */
export function ThumbnailProviderGate({
  reader,
  children,
}: {
  reader: PageReader;
  children: ReactNode;
}) {
  const [current, setCurrent] = useState<{
    id: number;
    provider: ThumbnailProvider;
  } | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const provider = createBrowserThumbnailProvider(reader);
    setCurrent({ id: nextId.current++, provider });
    return () => {
      provider.dispose();
      setCurrent(null);
    };
  }, [reader]);

  if (!current) return null;
  return (
    <ProviderContext.Provider key={current.id} value={current.provider}>
      {children}
    </ProviderContext.Provider>
  );
}
