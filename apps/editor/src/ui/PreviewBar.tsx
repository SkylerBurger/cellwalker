import { Check, Redo2, SquarePen, Undo2, X } from "lucide-react";
import type { Ref } from "react";
import type { PreviewHistory } from "../preview/preview-history.js";
import { FullscreenButton } from "./FullscreenButton.js";
import { IconButton } from "./IconButton.js";
import { shortcutKeys } from "./shortcuts.js";

const Separator = () => <span className="bar-separator" aria-hidden="true" />;

interface PreviewBarProps {
  ref?: Ref<HTMLDivElement>;
  /** Edit shape, or Done while editing. */
  editRef?: Ref<HTMLButtonElement>;
  closeRef?: Ref<HTMLButtonElement>;
  editing: boolean;
  /** The cell shown has a shape to edit. */
  editable: boolean;
  /** 0 to 1. */
  maskOpacity: number;
  onMaskOpacity(opacity: number): void;
  history: PreviewHistory;
  onHistory(step: "undo" | "redo"): void;
  onEdit(): void;
  onDone(): void;
  onClose(): void;
}

/**
 * Preview's buttons, in one row that hangs from the top of the window like the
 * editor's bar. Close is away while editing, so a stray click can't close
 * Preview. Edit shape is greyed out, not removed, where there is no shape: the
 * bar is centred, so Close would move to where Fullscreen was.
 */
export function PreviewBar({
  ref,
  editRef,
  closeRef,
  editing,
  editable,
  maskOpacity,
  onMaskOpacity,
  history,
  onHistory,
  onEdit,
  onDone,
  onClose,
}: PreviewBarProps) {
  const maskPercent = Math.round(maskOpacity * 100);
  return (
    <div ref={ref} className="bar-row preview-bar">
      {editing ? (
        <>
          <label className="preview-mask">
            Mask
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={maskPercent}
              aria-label="Mask opacity"
              aria-valuetext={`${maskPercent}%`}
              onChange={(event) =>
                onMaskOpacity(event.target.valueAsNumber / 100)
              }
            />
            <output aria-hidden="true">{maskPercent}%</output>
          </label>
          <Separator />
          <IconButton
            label="Undo"
            icon={Undo2}
            keys={shortcutKeys("undo")}
            unavailable={history.undo === 0}
            onClick={() => onHistory("undo")}
          />
          <IconButton
            label="Redo"
            icon={Redo2}
            keys={shortcutKeys("redo")}
            unavailable={history.redo === 0}
            onClick={() => onHistory("redo")}
          />
          <Separator />
        </>
      ) : (
        <>
          <IconButton
            ref={editRef}
            label="Edit shape"
            icon={SquarePen}
            unavailable={!editable}
            onClick={onEdit}
          />
          <Separator />
        </>
      )}
      <FullscreenButton />
      {editing ? (
        <IconButton
          key="done"
          ref={editRef}
          label="Done"
          icon={Check}
          keys="Esc"
          onClick={onDone}
        />
      ) : (
        <IconButton
          key="close"
          ref={closeRef}
          label="Close"
          icon={X}
          keys="Esc"
          onClick={onClose}
        />
      )}
    </div>
  );
}
