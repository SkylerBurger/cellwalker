import { useMemo } from "react";
import type { Walkthrough } from "@panelwalker/format";
import type { LoadedBook } from "../book/load-book.js";
import type { PageImageState } from "../canvas/page-images.js";
import { buildScene, type Scene } from "../canvas/scene.js";
import type { PreviewSource } from "../preview/preview-book.js";
import { useEditor } from "../state/app-store.js";
import { pageSizesOf } from "../state/editor-store.js";
import { usePageImages } from "./use-page-images.js";

/** The pages of a view, for Preview's magnifier. */
export interface LensScene {
  scene: Scene;
  states: ReadonlyMap<string, PageImageState>;
}

const NO_PAGES: readonly string[] = [];

/**
 * The pages of view `viewIndex`, without its cells. Preview's own page is drawn
 * by the player, at the camera's zoom only, so the magnifier loads the images
 * itself. With null there is no magnifier, and nothing is loaded.
 */
export function useLensScene(
  { book, source }: { book: LoadedBook; source: PreviewSource },
  walkthrough: Walkthrough,
  viewIndex: number | null,
): LensScene | null {
  const blankPages = useEditor((s) => s.blankPages);
  const deletedPages = useEditor((s) => s.deletedPages);
  const scene = useMemo(() => {
    if (viewIndex === null) return null;
    const built = buildScene({
      walkthrough,
      viewIndex,
      archivePaths: new Set(source.pages.map((p) => p.path)),
      sizes: pageSizesOf({ book, blankPages, deletedPages }),
    });
    return built && { ...built, outlines: [] };
  }, [book, source, walkthrough, viewIndex, blankPages, deletedPages]);
  const files = useMemo(
    () => scene?.pages.filter((p) => p.exists).map((p) => p.file) ?? NO_PAGES,
    [scene],
  );
  const states = usePageImages(source, files, NO_PAGES);
  return useMemo(() => scene && { scene, states }, [scene, states]);
}
