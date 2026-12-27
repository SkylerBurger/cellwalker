import { Check, Undo2, X } from "lucide-react";
import { TooltipButton } from "./IconButton.js";
import type { PolygonDraft } from "./polygon-draft-state.js";
import { shortcutKeys } from "./shortcuts.js";

interface PolygonButtonsProps {
  draft: PolygonDraft;
  /** Puts focus back on the canvas, where the drawing keys work. */
  onReturnFocus(): void;
}

/** What can be done with the polygon being drawn. */
export function PolygonButtons({ draft, onReturnFocus }: PolygonButtonsProps) {
  return (
    <div
      className="polygon-buttons"
      role="group"
      aria-label="Polygon being drawn"
      // On the group, so that clicking an unavailable button counts too.
      onClick={onReturnFocus}
    >
      <span className="polygon-buttons-title" aria-hidden="true">
        Drawing polygon
      </span>
      <TooltipButton
        className="button button-labelled"
        tooltip="Undo last point"
        keys="Backspace"
        onClick={draft.undoPoint}
      >
        <Undo2 className="icon" aria-hidden="true" />
        Undo last point
      </TooltipButton>
      <TooltipButton
        className="button button-labelled"
        tooltip="Close shape"
        keys={shortcutKeys("close-polygon")}
        unavailable={!draft.canClose}
        onClick={draft.close}
      >
        <Check className="icon" aria-hidden="true" />
        Close shape
      </TooltipButton>
      <TooltipButton
        className="button button-labelled"
        tooltip="Cancel"
        keys="Esc"
        onClick={draft.cancel}
      >
        <X className="icon" aria-hidden="true" />
        Cancel
      </TooltipButton>
    </div>
  );
}
