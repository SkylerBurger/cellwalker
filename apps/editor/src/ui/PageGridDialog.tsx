import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  effectiveDirection,
  type StripUnusedItem,
  type StripViewItem,
} from "../model/index.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { pageOrderOf } from "../state/editor-store.js";
import { jumpToPage } from "../state/page-jump-actions.js";
import { viewLabel } from "../state/view-text.js";
import { focusCanvas } from "./canvas-focus.js";
import { gridKeyScroll, gridKeyTarget } from "./grid-keys.js";
import { Modal } from "./Modal.js";
import { PageLookup } from "./PageLookup.js";
import { PageName, Thumb } from "./Thumb.js";
import { swallowSecondClick } from "./second-click.js";
import { VisibilityContext } from "./thumbnail-hooks.js";
import { useStripItems } from "./use-strip-items.js";
import { createVisibilityHub } from "./visibility.js";

const close = () => editorStore.getState().closeGrid();

/** Closes the grid once a view was picked. */
function closeToCanvas() {
  close();
  // The canvas can't take focus until the dialog is gone.
  requestAnimationFrame(focusCanvas);
}

const ViewTile = memo(function ViewTile({
  item,
  selected,
  tabStop,
  onPick,
}: {
  item: StripViewItem;
  selected: boolean;
  /** Whether Tab reaches it: one tile at a time, moved by the arrow keys. */
  tabStop: boolean;
  onPick(viewIndex: number, event: MouseEvent): void;
}) {
  return (
    <li className="grid-item">
      <button
        type="button"
        className="grid-tile"
        aria-current={selected ? "true" : undefined}
        aria-label={viewLabel(item)}
        tabIndex={tabStop ? 0 : -1}
        data-view-index={item.viewIndex}
        data-autofocus={selected ? true : undefined}
        onClick={(event) => onPick(item.viewIndex, event)}
      >
        <span className="grid-pages">
          {/* A view can list the same page twice. */}
          {item.pages.map((page, i) => (
            <Thumb key={`${i}:${page.file}`} page={page} />
          ))}
        </span>
        <span className="grid-caption">View {item.viewIndex + 1}</span>
      </button>
    </li>
  );
});

const UnusedTile = memo(function UnusedTile({
  item,
}: {
  item: StripUnusedItem;
}) {
  return (
    <li className="grid-item grid-unused" data-unused-page={item.page.number}>
      <span className="grid-pages">
        <Thumb page={item.page} />
      </span>
      <span className="grid-caption">
        <PageName page={item.page} />
        <span>Not in walkthrough</span>
      </span>
    </li>
  );
});

function PageGrid() {
  const items = useStripItems();
  const selected = useEditor((s) => s.selectedView);
  const rtl = useEditor(
    (s) => s.walkthrough && effectiveDirection(s.walkthrough) === "rtl",
  );
  /** The view the keyboard is at. Moving it does not select the view. */
  const [active, setActive] = useState(selected);
  const pages = useEditor((s) => pageOrderOf(s).length);
  const [hub] = useState(() => createVisibilityHub());
  useEffect(() => () => hub.disconnect(), [hub]);

  const onPick = useCallback((viewIndex: number, event: MouseEvent) => {
    // Zero if a key did it.
    if (event.detail > 0) swallowSecondClick(event);
    editorStore.getState().selectView(viewIndex);
    closeToCanvas();
  }, []);

  const listRef = useRef<HTMLOListElement>(null);
  // A save can rename the pages, which makes the tiles anew and drops focus.
  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-view-index="${active}"]`)
      ?.focus({ preventScroll: true });
  }, [items, active]);

  function onLookup(text: string) {
    const jump = jumpToPage(editorStore, text);
    if (jump.kind === "view") closeToCanvas();
    if (jump.kind === "unused") {
      listRef.current
        ?.querySelector(`[data-unused-page="${jump.page}"]`)
        ?.scrollIntoView({ block: "center" });
    }
    return jump;
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const list = event.currentTarget;
    const tiles = [...list.querySelectorAll<HTMLElement>(".grid-tile")];
    const view = list.parentElement;
    if (!view) return;
    const input = {
      key: event.key,
      current: tiles.findIndex((tile) => tile === document.activeElement),
      tiles: tiles.map((tile) => tile.getBoundingClientRect()),
      viewHeight: view.clientHeight,
    };
    const target = gridKeyTarget({ ...input, rtl: rtl === true });
    const tile = target === null ? undefined : tiles[target];
    if (target === null || !tile) return;
    event.preventDefault();
    const viewTop = view.getBoundingClientRect().top;
    const by = gridKeyScroll({ ...input, target, viewTop });
    if (by !== null) {
      // Not Infinity itself: scrolling treats that as zero.
      view.scrollTop += Math.max(-1e7, Math.min(by, 1e7));
      return;
    }
    setActive(Number(tile.dataset.viewIndex));
    tile.focus({ preventScroll: true });
    tile.scrollIntoView({ block: "nearest" });
  }

  return (
    <VisibilityContext.Provider value={hub}>
      <PageLookup count={pages} onLookup={onLookup} />
      <div ref={(element) => hub.setRoot(element)} className="grid-scroll">
        <ol
          ref={listRef}
          className={rtl ? "grid-list grid-rtl" : "grid-list"}
          onKeyDown={onKeyDown}
        >
          {items.map((item) =>
            item.kind === "view" ? (
              <ViewTile
                key={item.key}
                item={item}
                selected={item.viewIndex === selected}
                tabStop={item.viewIndex === active}
                onPick={onPick}
              />
            ) : (
              <UnusedTile key={item.key} item={item} />
            ),
          )}
        </ol>
      </div>
    </VisibilityContext.Provider>
  );
}

/** Large thumbnails of the whole book, to find a view by eye, or by the number of a page in it. Shown while `gridOpen` is set. */
export function PageGridDialog() {
  const open = useEditor((s) => s.gridOpen);
  if (!open) return null;
  return createPortal(
    <Modal
      title="Find a view"
      className="grid-modal"
      onCancel={close}
      returnFocus
    >
      <PageGrid />
      <div className="modal-actions">
        <button type="button" className="button" onClick={close}>
          Close
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
