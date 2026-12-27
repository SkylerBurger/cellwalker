import { useMemo, useState } from "react";
import { createStripBuilder, type StripItem } from "../model/index.js";
import { useEditor } from "../state/app-store.js";
import { pageOrderOf, pageSizesOf } from "../state/editor-store.js";

/** The book's views and unused pages, in order. Unchanged items stay the same objects. */
export function useStripItems(): StripItem[] {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const pageOrder = useEditor((s) => s.pageOrder);
  const blankPages = useEditor((s) => s.blankPages);
  const deletedPages = useEditor((s) => s.deletedPages);
  const build = useState(createStripBuilder)[0];
  return useMemo(
    () =>
      book && walkthrough
        ? build({
            walkthrough,
            archiveOrder: pageOrderOf({ book, pageOrder }),
            sizes: pageSizesOf({ book, blankPages, deletedPages }),
          })
        : [],
    [build, book, walkthrough, pageOrder, blankPages, deletedPages],
  );
}
