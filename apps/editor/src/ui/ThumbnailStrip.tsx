import type { Cbz } from "@cellwalker/cbz";
import type { Walkthrough } from "@cellwalker/format";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { GripVertical, SquarePlus } from "lucide-react";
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
import { pageOrderOf, pageSizesOf } from "../state/editor-store.js";
import {
  addUnusedPageAsView,
  beginStripDrag,
  dropStripItem,
  type StripDrag,
} from "../state/strip-actions.js";
import { LAYOUT_LABELS, pageCaptions } from "../state/view-text.js";
import { IconButton } from "./IconButton.js";
import { LayoutChip } from "./LayoutChip.js";
import { PageTools } from "./PageTools.js";
import { ResizablePanel } from "./ResizablePanel.js";
import { ThumbnailProviderGate } from "./ThumbnailProviderGate.js";
import {
  VisibilityContext,
  useNearVisible,
  useThumbnail,
} from "./thumbnail-hooks.js";
import { usePageReader } from "./use-page-reader.js";
import { useReorderDrag } from "./use-reorder-drag.js";
import { useSteadyScroll } from "./use-steady-scroll.js";
import { createVisibilityHub } from "./visibility.js";

/** Used for pages whose size is unknown. */
const FALLBACK_ASPECT = 2 / 3;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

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

const PageNames = ({ pages }: { pages: StripPage[] }) =>
  pageCaptions(pages).map((line, i) => (
    <span key={`${i}:${line}`} className="strip-name">
      {line}
    </span>
  ));

const itemClass = (base: string, isDragging: boolean) =>
  isDragging ? `${base} is-dragging` : base;

const ViewItem = memo(function ViewItem({
  item,
  index,
  selected,
  editing,
  onSelect,
}: {
  item: StripViewItem;
  /** Position in the strip, unused pages included. */
  index: number;
  selected: boolean;
  /** Whether it can be moved, and shows its grip. */
  editing: boolean;
  onSelect(index: number): void;
}) {
  const { ref, handleRef, isDragging } = useSortable({
    id: item.key,
    index,
    disabled: !editing,
  });
  const n = item.viewIndex + 1;
  const label =
    `View ${n}, ${item.pages.length === 1 ? "page" : "pages"} ` +
    item.pages.map((p) => p.number ?? `${p.file} (missing)`).join(" and ") +
    `, ${LAYOUT_LABELS[item.layout].long.toLowerCase()}` +
    (item.cellCount > 0 ? `, ${plural(item.cellCount, "cell", "cells")}` : "");
  return (
    <li
      // Without its grip, the whole item would be the drag handle, and be
      // announced as a disabled button.
      ref={editing ? ref : undefined}
      className={itemClass("strip-item", isDragging)}
      data-view-index={item.viewIndex}
    >
      <button
        type="button"
        className="strip-view"
        aria-current={selected ? "true" : undefined}
        aria-label={label}
        tabIndex={selected ? 0 : -1}
        onClick={() => onSelect(item.viewIndex)}
      >
        <span className="strip-pages">
          {/* A view can list the same page twice. */}
          {item.pages.map((page, i) => (
            <Thumb key={`${i}:${page.file}`} page={page} />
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
      {editing && (
        <IconButton
          ref={handleRef}
          className="strip-grip"
          label={`Reorder view ${n}`}
          icon={GripVertical}
          tabIndex={selected ? 0 : -1}
        />
      )}
    </li>
  );
});

const UnusedItem = memo(function UnusedItem({
  item,
  index,
  editing,
  onAdd,
}: {
  item: StripUnusedItem;
  index: number;
  editing: boolean;
  onAdd(file: string): void;
}) {
  const { ref, handleRef, isDragging } = useSortable({
    id: item.key,
    index,
    disabled: !editing,
  });
  const reasonId = `unused-reason-${item.page.number}`;
  return (
    <li
      ref={editing ? ref : undefined}
      className={itemClass("strip-item strip-unused", isDragging)}
    >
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
      {editing && (
        <IconButton
          ref={handleRef}
          className="strip-grip"
          label={`Reorder unused page ${item.page.number}`}
          icon={GripVertical}
        />
      )}
    </li>
  );
});

function StripList() {
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const pageOrder = useEditor((s) => s.pageOrder);
  const blankPages = useEditor((s) => s.blankPages);
  const deletedPages = useEditor((s) => s.deletedPages);
  const selected = useEditor((s) => s.selectedView);
  const open = usePreferences((s) => s.panels.pages);
  const editing = useEditor((s) => s.editingPages);
  const listRef = useRef<HTMLOListElement>(null);
  const rememberPlace = useSteadyScroll(listRef);
  const build = useState(createStripBuilder)[0];
  const [hub] = useState(() => createVisibilityHub());
  useEffect(() => () => hub.disconnect(), [hub]);

  const items = useMemo(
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

  const viewButton = (index: number) =>
    listRef.current?.querySelector<HTMLElement>(
      `[data-view-index="${index}"] .strip-view`,
    );

  /** Part of the items' keys: a new number puts them back in their real order. */
  const [round, setRound] = useState(0);
  /** The walkthrough a drop made, which must not scroll the strip. */
  const dropped = useRef<Walkthrough | null>(null);
  const dragHandlers = useReorderDrag<StripDrag>({
    open: open && editing,
    // Items let go of their elements only while nothing is dragged. Make them
    // anew, or they would stay registered as draggable without their grips.
    onHidden: () => setRound((n) => n + 1),
    begin: (key) => beginStripDrag(editorStore, key),
    drop: (drag, to) => {
      const before = editorStore.getState().walkthrough;
      // The drag already moved the element. If the strip did not follow, React
      // would not put it back, so make the items anew.
      if (!dropStripItem(editorStore, drag, to)) setRound((n) => n + 1);
      const after = editorStore.getState().walkthrough;
      if (after !== before) dropped.current = after;
    },
  });

  // Bring the selected view into sight when it changes from elsewhere, or when
  // an edit moves it (pairing shifts the items even if the index stays). A
  // hidden strip can't scroll, so catch up when it opens. After a drop, stay
  // with the item that was dropped.
  useEffect(() => {
    const stay = dropped.current !== null && dropped.current === walkthrough;
    dropped.current = null;
    if (!stay) {
      listRef.current
        ?.querySelector(`[data-view-index="${selected}"]`)
        ?.scrollIntoView?.({ block: "nearest" });
    }
    rememberPlace();
  }, [selected, walkthrough, open, rememberPlace]);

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
    // On a grip, the arrow keys move the item.
    if (
      event.target instanceof Element &&
      event.target.closest(".strip-grip")
    ) {
      return;
    }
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
      <DragDropProvider {...dragHandlers}>
        {/* The strip is a list of buttons; arrow keys move the selection. */}
        <ol
          ref={(element) => {
            listRef.current = element;
            hub.setRoot(element);
          }}
          className="strip-list"
          aria-label="Views"
          onKeyDown={onKeyDown}
        >
          {items.map((item, index) =>
            item.kind === "view" ? (
              <ViewItem
                key={`${round}:${item.key}`}
                item={item}
                index={index}
                selected={item.viewIndex === selected}
                editing={editing}
                onSelect={onSelect}
              />
            ) : (
              <UnusedItem
                key={`${round}:${item.key}`}
                item={item}
                index={index}
                editing={editing}
                onAdd={onAdd}
              />
            ),
          )}
        </ol>
      </DragDropProvider>
    </VisibilityContext.Provider>
  );
}

function StripThumbnails({ cbz }: { cbz: Cbz }) {
  return (
    <ThumbnailProviderGate reader={usePageReader(cbz)}>
      <StripList />
    </ThumbnailProviderGate>
  );
}

export function ThumbnailStrip() {
  const cbz = useEditor((s) => s.book?.cbz);
  if (!cbz) return null;
  return (
    <ResizablePanel
      panel="pages"
      as="nav"
      className="strip"
      label="Pages and views"
    >
      <div className="strip-content">
        <PageTools />
        <StripThumbnails cbz={cbz} />
      </div>
    </ResizablePanel>
  );
}
