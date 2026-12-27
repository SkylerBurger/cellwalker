import { memo, useCallback, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  effectiveDirection,
  type StripUnusedItem,
  type StripViewItem,
} from "../model/index.js";
import { editorStore, useEditor } from "../state/app-store.js";
import { viewLabel } from "../state/view-text.js";
import { focusCanvas } from "./canvas-focus.js";
import { Modal } from "./Modal.js";
import { PageNames, Thumb } from "./Thumb.js";
import {
  ThumbnailSourceContext,
  VisibilityContext,
} from "./thumbnail-hooks.js";
import { useStripItems } from "./use-strip-items.js";
import { createVisibilityHub } from "./visibility.js";

const close = () => editorStore.getState().closeGrid();

const ViewTile = memo(function ViewTile({
  item,
  selected,
  onPick,
}: {
  item: StripViewItem;
  selected: boolean;
  onPick(viewIndex: number): void;
}) {
  return (
    <li className="grid-item">
      <button
        type="button"
        className="grid-tile"
        aria-current={selected ? "true" : undefined}
        aria-label={viewLabel(item)}
        data-autofocus={selected ? true : undefined}
        onClick={() => onPick(item.viewIndex)}
      >
        <span className="grid-pages">
          {/* A view can list the same page twice. */}
          {item.pages.map((page, i) => (
            <Thumb key={`${i}:${page.file}`} page={page} />
          ))}
        </span>
        <span className="grid-caption">
          <PageNames pages={item.pages} />
        </span>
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
    <li className="grid-item grid-unused">
      <span className="grid-pages">
        <Thumb page={item.page} />
      </span>
      <span className="grid-caption">
        <PageNames pages={[item.page]} />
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
  const [hub] = useState(() => createVisibilityHub());
  useEffect(() => () => hub.disconnect(), [hub]);

  const onPick = useCallback((viewIndex: number) => {
    editorStore.getState().selectView(viewIndex);
    close();
    // The canvas can't take focus until the dialog is gone.
    requestAnimationFrame(focusCanvas);
  }, []);

  return (
    <VisibilityContext.Provider value={hub}>
      <div ref={(element) => hub.setRoot(element)} className="grid-scroll">
        <ol className={rtl ? "grid-list grid-rtl" : "grid-list"}>
          {items.map((item) =>
            item.kind === "view" ? (
              <ViewTile
                key={item.key}
                item={item}
                selected={item.viewIndex === selected}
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

/** Large thumbnails of the whole book, to find a page by eye. Shown while `gridOpen` is set. */
export function PageGridDialog() {
  const open = useEditor((s) => s.gridOpen);
  const source = useContext(ThumbnailSourceContext);
  if (!open || !source) return null;
  return createPortal(
    <Modal
      title="Find a page"
      className="grid-modal"
      onCancel={close}
      returnFocus
    >
      <PageGrid key={source.id} />
      <div className="modal-actions">
        <button type="button" className="button" onClick={close}>
          Close
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
