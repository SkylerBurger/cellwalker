import type { Walkthrough } from "@panelwalker/format";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { GripVertical, SquareMinus, SquarePlus, Trash2 } from "lucide-react";
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type { LoadedBook } from "../book/load-book.js";
import {
  deletePageBlock,
  leaveOutBlock,
  type DeletePageBlock,
  type LeaveOutBlock,
  type StripPage,
  type StripUnusedItem,
  type StripViewItem,
} from "../model/index.js";
import { usePreferences } from "../state/app-preferences.js";
import { editorStore, useEditor } from "../state/app-store.js";
import {
  checkDeletePage,
  deletePageFromBook,
} from "../state/delete-page-actions.js";
import {
  deletePageLabel,
  SPLIT_FIRST,
  type DeletePageTarget,
} from "../state/delete-page-text.js";
import { pageOrderOf } from "../state/editor-store.js";
import {
  checkLeavePageOut,
  leavePageOutOfWalkthrough,
} from "../state/leave-out-actions.js";
import { leaveOutLabel, SPLIT_TO_LEAVE_OUT } from "../state/leave-out-text.js";
import {
  addUnusedPageAsView,
  beginStripDrag,
  dropStripItem,
  type StripDrag,
} from "../state/strip-actions.js";
import { plural, viewLabel } from "../state/view-text.js";
import { DeletePageDialog } from "./DeletePageDialog.js";
import { IconButton } from "./IconButton.js";
import { LayoutChip } from "./LayoutChip.js";
import { LeaveOutDialog } from "./LeaveOutDialog.js";
import { PageTools } from "./PageTools.js";
import { ResizablePanel } from "./ResizablePanel.js";
import { PageNames, Thumb } from "./Thumb.js";
import {
  ThumbnailSourceContext,
  VisibilityContext,
} from "./thumbnail-hooks.js";
import { useReorderDrag } from "./use-reorder-drag.js";
import { useSteadyScroll } from "./use-steady-scroll.js";
import { useStripItems } from "./use-strip-items.js";
import { createVisibilityHub } from "./visibility.js";

const itemClass = (base: string, isDragging: boolean) =>
  isDragging ? `${base} is-dragging` : base;

/** Asks to delete the page of a strip item. Not there if the CBZ lacks the page. */
function DeleteButton({
  pages,
  block,
  tabIndex,
  onDelete,
}: {
  pages: StripPage[];
  /** Why the item's only page can't be deleted, if it can't. */
  block: DeletePageBlock | null;
  tabIndex?: number;
  onDelete(page: DeletePageTarget): void;
}) {
  const [page, second] = pages;
  if (!page || (!second && page.number === null)) return null;
  const target = { file: page.file, number: page.number ?? 0 };
  return (
    <IconButton
      className="strip-delete"
      label={second ? SPLIT_FIRST : deletePageLabel(target, block)}
      icon={Trash2}
      aria-haspopup="dialog"
      tabIndex={tabIndex}
      unavailable={second !== undefined || block !== null}
      onClick={() => onDelete(target)}
    />
  );
}

/** Asks to leave the page of a view out. Not there if the CBZ lacks the page. */
function LeaveOutButton({
  pages,
  block,
  tabIndex,
  onLeaveOut,
}: {
  pages: StripPage[];
  /** Why the view's only page can't be left out, if it can't. */
  block: LeaveOutBlock | null;
  tabIndex: number;
  onLeaveOut(page: DeletePageTarget): void;
}) {
  const [page, second] = pages;
  if (!page || (!second && page.number === null)) return null;
  const target = { file: page.file, number: page.number ?? 0 };
  return (
    <IconButton
      className="strip-leave-out"
      label={second ? SPLIT_TO_LEAVE_OUT : leaveOutLabel(target, block)}
      icon={SquareMinus}
      aria-haspopup="dialog"
      tabIndex={tabIndex}
      unavailable={second !== undefined || block !== null}
      onClick={() => onLeaveOut(target)}
    />
  );
}

const ViewItem = memo(function ViewItem({
  item,
  index,
  selected,
  editing,
  leaveBlock,
  deleteBlock,
  onSelect,
  onLeaveOut,
  onDelete,
}: {
  item: StripViewItem;
  /** Position in the strip, unused pages included. */
  index: number;
  selected: boolean;
  /** Whether it shows the controls to move it, leave it out and delete it. */
  editing: boolean;
  leaveBlock: LeaveOutBlock | null;
  deleteBlock: DeletePageBlock | null;
  onSelect(index: number): void;
  onLeaveOut(page: DeletePageTarget): void;
  onDelete(page: DeletePageTarget): void;
}) {
  const { ref, handleRef, isDragging } = useSortable({
    id: item.key,
    index,
    disabled: !editing,
  });
  const n = item.viewIndex + 1;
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
        aria-label={viewLabel(item)}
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
        <>
          <IconButton
            ref={handleRef}
            className="strip-grip"
            label={`Reorder view ${n}`}
            icon={GripVertical}
            tabIndex={selected ? 0 : -1}
          />
          <DeleteButton
            pages={item.pages}
            block={deleteBlock}
            tabIndex={selected ? 0 : -1}
            onDelete={onDelete}
          />
          <LeaveOutButton
            pages={item.pages}
            block={leaveBlock}
            tabIndex={selected ? 0 : -1}
            onLeaveOut={onLeaveOut}
          />
        </>
      )}
    </li>
  );
});

const UnusedItem = memo(function UnusedItem({
  item,
  index,
  editing,
  deleteBlock,
  onAdd,
  onDelete,
}: {
  item: StripUnusedItem;
  index: number;
  editing: boolean;
  deleteBlock: DeletePageBlock | null;
  onAdd(file: string): void;
  onDelete(page: DeletePageTarget): void;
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
      data-unused-page={item.page.number}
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
      {editing && (
        <>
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
          <IconButton
            ref={handleRef}
            className="strip-grip"
            label={`Reorder unused page ${item.page.number}`}
            icon={GripVertical}
          />
          <DeleteButton
            pages={[item.page]}
            block={deleteBlock}
            onDelete={onDelete}
          />
        </>
      )}
    </li>
  );
});

function StripList() {
  const items = useStripItems();
  const book = useEditor((s) => s.book);
  const walkthrough = useEditor((s) => s.walkthrough);
  const pageOrder = useEditor((s) => s.pageOrder);
  const selected = useEditor((s) => s.selectedView);
  const open = usePreferences((s) => s.panels.pages);
  const editing = useEditor((s) => s.editingPages);
  const listRef = useRef<HTMLOListElement>(null);
  const rememberPlace = useSteadyScroll(listRef);
  const [hub] = useState(() => createVisibilityHub());
  useEffect(() => () => hub.disconnect(), [hub]);

  const viewButton = (index: number) =>
    listRef.current?.querySelector<HTMLElement>(
      `[data-view-index="${index}"] .strip-view`,
    );

  /** Part of the items' keys: a new number puts them back in their real order. */
  const [round, setRound] = useState(0);
  /** The walkthrough a drop, delete or leaving out made, which must not scroll the strip. */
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
  // hidden strip can't scroll, so catch up when it opens. After a drop, a
  // delete or leaving a page out, stay at that place.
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

  /**
   * The page to delete or leave out, and the book it is in. Another book closes
   * the dialog.
   */
  const [asking, setAsking] = useState<
    | (DeletePageTarget & {
        action: "delete" | "leave-out";
        book: LoadedBook | null;
      })
    | null
  >(null);
  const onDelete = useCallback(
    (page: DeletePageTarget) =>
      setAsking({
        ...page,
        action: "delete",
        book: editorStore.getState().book,
      }),
    [],
  );
  const onLeaveOut = useCallback(
    (page: DeletePageTarget) =>
      setAsking({
        ...page,
        action: "leave-out",
        book: editorStore.getState().book,
      }),
    [],
  );
  /** How many cells go with that page, or null if it can't be done now. */
  const removedCells = useEditor((s) => {
    if (!asking || asking.book !== s.book) return null;
    const check =
      asking.action === "delete"
        ? checkDeletePage(s, asking.file)
        : checkLeavePageOut(s, asking.file);
    return check.ok ? check.removedCells : null;
  });
  if (asking && removedCells === null) setAsking(null);

  function confirmDelete(file: string) {
    const at = items.findIndex((item) =>
      item.kind === "view"
        ? item.pages.some((p) => p.file === file)
        : item.page.file === file,
    );
    if (deletePageFromBook(editorStore, file)) {
      dropped.current = editorStore.getState().walkthrough;
      // The button that was clicked goes away; focus what takes its place.
      requestAnimationFrame(() => {
        const list = listRef.current?.children;
        list?.[Math.min(at, list.length - 1)]
          ?.querySelector<HTMLElement>(
            ".strip-view, .strip-add:not(:disabled), .strip-delete",
          )
          ?.focus();
      });
    }
    setAsking(null);
  }

  function confirmLeaveOut({ file, number }: DeletePageTarget) {
    if (leavePageOutOfWalkthrough(editorStore, file)) {
      dropped.current = editorStore.getState().walkthrough;
      // The button that was clicked goes away; focus the dimmed page's own.
      requestAnimationFrame(() =>
        listRef.current
          ?.querySelector<HTMLElement>(
            `[data-unused-page="${number}"] .strip-add`,
          )
          ?.focus(),
      );
    }
    setAsking(null);
  }

  const order = pageOrderOf({ book, pageOrder });
  const leaveBlockOf = (file: string | undefined) =>
    editing && walkthrough && file !== undefined
      ? leaveOutBlock(walkthrough, order, file)
      : null;
  const deleteBlockOf = (file: string | undefined) =>
    editing && walkthrough && file !== undefined
      ? deletePageBlock(walkthrough, order, file)
      : null;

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
                leaveBlock={leaveBlockOf(item.pages[0]?.file)}
                deleteBlock={deleteBlockOf(item.pages[0]?.file)}
                onSelect={onSelect}
                onLeaveOut={onLeaveOut}
                onDelete={onDelete}
              />
            ) : (
              <UnusedItem
                key={`${round}:${item.key}`}
                item={item}
                index={index}
                editing={editing}
                deleteBlock={deleteBlockOf(item.page.file)}
                onAdd={onAdd}
                onDelete={onDelete}
              />
            ),
          )}
        </ol>
      </DragDropProvider>
      {asking &&
        removedCells !== null &&
        createPortal(
          asking.action === "delete" ? (
            <DeletePageDialog
              page={asking}
              removedCells={removedCells}
              onDelete={() => confirmDelete(asking.file)}
              onCancel={() => setAsking(null)}
            />
          ) : (
            <LeaveOutDialog
              page={asking}
              removedCells={removedCells}
              onLeaveOut={() => confirmLeaveOut(asking)}
              onCancel={() => setAsking(null)}
            />
          ),
          document.body,
        )}
    </VisibilityContext.Provider>
  );
}

function StripThumbnails() {
  const source = useContext(ThumbnailSourceContext);
  return source && <StripList key={source.id} />;
}

export function ThumbnailStrip() {
  return (
    <ResizablePanel
      panel="pages"
      as="nav"
      className="strip"
      label="Pages and views"
    >
      <div className="strip-content">
        <PageTools />
        <StripThumbnails />
      </div>
    </ResizablePanel>
  );
}
