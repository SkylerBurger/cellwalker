import { Check, Undo2, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { TooltipButton } from "./IconButton.js";
import type { PolygonDraft } from "./polygon-draft-state.js";
import { shortcutKeys } from "./shortcuts.js";

interface PolygonButtonsProps {
  draft: PolygonDraft;
  /** Greys out every button, e.g. while another book loads. */
  unavailable?: boolean;
  /** Puts focus back on the canvas, where the drawing keys work. */
  onReturnFocus(): void;
}

/** What can be done with the polygon being drawn. */
export function PolygonButtons({
  draft,
  unavailable = false,
  onReturnFocus,
}: PolygonButtonsProps) {
  const group = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(onReturnFocus);
  useLayoutEffect(() => {
    returnFocus.current = onReturnFocus;
  });

  // However the draft ends, a focused button must not take the focus with it.
  // A layout effect's cleanup runs while the buttons are still in the page.
  useLayoutEffect(() => {
    const element = group.current;
    return () => {
      if (element?.contains(document.activeElement)) returnFocus.current();
    };
  }, []);

  return (
    <div
      ref={group}
      className="polygon-buttons"
      role="group"
      aria-label="Polygon being drawn"
      // On the group, so that clicking an unavailable button counts too. Keys
      // (detail 0) keep their place: a second Enter would close the shape.
      onClick={(event) => {
        if (event.detail > 0) onReturnFocus();
      }}
    >
      <span className="polygon-buttons-title" aria-hidden="true">
        Drawing polygon
      </span>
      <TooltipButton
        className="button button-labelled"
        tooltip="Undo last point"
        keys="Backspace"
        unavailable={unavailable}
        onClick={draft.undoPoint}
      >
        <Undo2 className="icon" aria-hidden="true" />
        <span>
          Undo <span className="polygon-label-extra">last </span>point
        </span>
      </TooltipButton>
      <TooltipButton
        className="button button-labelled"
        tooltip="Close shape"
        keys={shortcutKeys("close-polygon")}
        unavailable={unavailable || !draft.canClose}
        onClick={draft.close}
      >
        <Check className="icon" aria-hidden="true" />
        <span>
          Close<span className="polygon-label-extra"> shape</span>
        </span>
      </TooltipButton>
      <TooltipButton
        className="button button-labelled"
        tooltip="Cancel"
        keys="Esc"
        unavailable={unavailable}
        onClick={draft.cancel}
      >
        <X className="icon" aria-hidden="true" />
        Cancel
      </TooltipButton>
    </div>
  );
}
