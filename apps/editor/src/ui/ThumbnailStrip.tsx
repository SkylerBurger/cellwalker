import { SquarePlus } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  createStripBuilder,
  type StripPage,
  type StripUnusedItem,
  type StripViewItem,
} from "../model/index.js";
import { usePreferences } from "../state/app-preferences.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { addUnusedPageAsView } from "../state/strip-actions.js";
import { THUMBNAIL_CSS_HEIGHT } from "../thumbnails/render.js";
import { LAYOUT_LABELS } from "../state/view-text.js";
import { LayoutChip } from "./LayoutChip.js";
import { PANEL_IDS } from "./panel-ids.js";
import { ThumbnailProviderGate } from "./ThumbnailProviderGate.js";
import {
  VisibilityContext,
  useNearVisible,
  useThumbnail,
} from "./thumbnail-hooks.js";
import { createVisibilityHub } from "./visibility.js";

/** Used for pages whose size is unknown. */
const FALLBACK_ASPECT = 2 / 3;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const pageLabel = (page: StripPage) =>
  page.number === null ? page.file : `${page.number} (${page.file})`;

function Thumb({ page }: { page: StripPage }) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearVisible(ref);
  const state = useThumbnail(page.file, near && page.exists);
  const style = {
    "--aspect": page.aspect ?? FALLBACK_ASPECT,
  } as CSSProperties;

  let content;
  if (!page.exists) {
    content = <span className="thumb-note">Missing from the archive</span>;
  } else if (state?.status === "ready") {
    content = <img src={state.url} alt="" draggable={false} />;
  } else if (state?.status === "unreadable") {
    content = <span className="thumb-note">Can’t read this page</span>;
  }
  return (
    <span ref={ref} className="thumb" style={style}>
      {content}
    </span>
  );
}

const PageNames = ({ pages }: { pages: StripPage[] }) => (
  <>
    {pages.map((page) => (
      <span key={page.file} className="strip-name" title={page.file}>
        {pageLabel(page)}
      </span>
    ))}
  </>
);

const ViewItem = memo(function ViewItem({
  item,
  selected,
  onSelect,
}: {
  item: StripViewItem;
  selected: boolean;
  onSelect(index: number): void;
}) {
  const n = item.viewIndex + 1;
  const label =
    `View ${n}, ${item.pages.length === 1 ? "page" : "pages"} ` +
    item.pages.map((p) => p.number ?? `${p.file} (missing)`).join(" and ") +
    `, ${LAYOUT_LABELS[item.layout].long.toLowerCase()}` +
    (item.cellCount > 0 ? `, ${plural(item.cellCount, "cell", "cells")}` : "");
  return (
    <li className="strip-item" data-view-index={item.viewIndex}>
      <button
        type="button"
        className="strip-view"
        aria-current={selected ? "true" : undefined}
        aria-label={label}
        tabIndex={selected ? 0 : -1}
        onClick={() => onSelect(item.viewIndex)}
      >
        <span className="strip-pages">
          {item.pages.map((page) => (
            <Thumb key={page.file} page={page} />
          ))}
        </span>
        <span className="strip-caption">
          <span className="strip-title">
            <span className="strip-heading">
              View {n} <LayoutChip kind={item.layout} />
            </span>
            {item.cellCount > 0 && (
              <span className="strip-cells">
                {plural(item.cellCount, "cell", "cells")}
              </span>
            )}
          </span>
          <PageNames pages={item.pages} />
        </span>
      </button>
    </li>
  );
});

const UnusedItem = memo(function UnusedItem({
  item,
  onAdd,
}: {
  item: StripUnusedItem;
  onAdd(file: string): void;
}) {
  const reasonId = `unused-reason-${item.page.number}`;
  return (
    <li className="strip-item strip-unused">
      <div className="strip-unused-page">
        <span className="strip-pages">
          <Thumb page={item.page} />
        </span>
        <span className="strip-caption">
          <span className="strip-title">Not in walkthrough</span>
          <PageNames pages={[item.page]} />
        </span>
      </div>
      <button
        type="button"
        className="button button-labelled strip-add"
        // Starts with the visible text, so voice control can find it.
        aria-label={`Add as view: ${item.page.file}`}
        disabled={item.size === null}
        aria-describedby={item.size === null ? reasonId : undefined}
        onClick={() => onAdd(item.page.file)}
      >
        <SquarePlus className="icon" aria-hidden="true" />
        Add as view
      </button>
      {item.size === null && (
        <p id={reasonId} className="strip-reason">
          Can’t add this page: its size is unknown.
        </p>
      )}
    </li>
  );
});

function StripList() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selected = useEditor((s) => s.selectedView);
  const open = usePreferences((s) => s.panels.pages);
  const listRef = useRef<HTMLOListElement>(null);
  const build = useState(createStripBuilder)[0];
  const [hub] = useState(() => createVisibilityHub());
  useEffect(() => () => hub.disconnect(), [hub]);

  const items = useMemo(
    () =>
      book && walkthrough
        ? build({
            walkthrough,
            archiveOrder: book.pages.map((p) => p.path),
            sizes: book.sizes,
          })
        : [],
    [build, book, walkthrough],
  );

  const viewButton = (index: number) =>
    listRef.current?.querySelector<HTMLElement>(
      `[data-view-index="${index}"] .strip-view`,
    );

  // Bring the selected view into sight when it changes from elsewhere, or when
  // an edit moves it (pairing shifts the items even if the index stays). A
  // hidden strip can't scroll, so catch up when it opens.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-view-index="${selected}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selected, walkthrough, open]);

  const onSelect = useCallback(
    (index: number) => editorStore.getState().selectView(index),
    [],
  );
  const onAdd = useCallback((file: string) => {
    const index = addUnusedPageAsView(editorStore, file);
    // The button that was clicked goes away; keep focus in the strip.
    if (index !== null) {
      requestAnimationFrame(() => viewButton(index)?.focus());
    }
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    const count = editorStore.getState().walkthrough?.views.length ?? 0;
    const target =
      event.key === "ArrowUp"
        ? selected - 1
        : event.key === "ArrowDown"
          ? selected + 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : null;
    if (target === null || count === 0 || event.altKey || event.ctrlKey) {
      return;
    }
    event.preventDefault();
    const next = Math.max(0, Math.min(target, count - 1));
    onSelect(next);
    viewButton(next)?.focus();
  }

  return (
    <VisibilityContext.Provider value={hub}>
      {/* The strip is a list of buttons; arrow keys move the selection. */}
      <ol
        ref={(element) => {
          listRef.current = element;
          hub.setRoot(element);
        }}
        className="strip-list"
        aria-label="Views"
        style={
          { "--thumb-height": `${THUMBNAIL_CSS_HEIGHT}px` } as CSSProperties
        }
        onKeyDown={onKeyDown}
      >
        {items.map((item) =>
          item.kind === "view" ? (
            <ViewItem
              key={item.key}
              item={item}
              selected={item.viewIndex === selected}
              onSelect={onSelect}
            />
          ) : (
            <UnusedItem key={item.key} item={item} onAdd={onAdd} />
          ),
        )}
      </ol>
    </VisibilityContext.Provider>
  );
}

export function ThumbnailStrip() {
  const cbz = useEditor((s) => s.book?.cbz);
  const open = usePreferences((s) => s.panels.pages);
  if (!cbz) return null;
  return (
    <nav
      id={PANEL_IDS.pages}
      className="strip"
      aria-label="Pages and views"
      hidden={!open}
    >
      <ThumbnailProviderGate cbz={cbz}>
        <StripList />
      </ThumbnailProviderGate>
    </nav>
  );
}
