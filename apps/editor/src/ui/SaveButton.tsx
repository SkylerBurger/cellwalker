import { LoaderCircle, Save } from "lucide-react";
import { TooltipButton } from "./IconButton.js";

interface SaveButtonProps {
  saving: boolean;
  /** There are changes that are not in a saved CBZ yet. */
  edited: boolean;
  /** Saving uses the system's save window. If not, it downloads the file. */
  hasSaveWindow: boolean;
  onSave(): void;
}

/** Saves the CBZ. A dot on the icon says that there are unsaved changes. */
export function SaveButton({
  saving,
  edited,
  hasSaveWindow,
  onSave,
}: SaveButtonProps) {
  const action = hasSaveWindow ? "Save the CBZ" : "Save (downloads the CBZ)";
  const Icon = saving ? LoaderCircle : Save;
  return (
    <TooltipButton
      className="button button-icon save-button"
      tooltip={saving ? "Saving…" : action}
      aria-label={
        saving ? "Saving…" : edited ? "Save, unsaved changes" : "Save"
      }
      unavailable={saving}
      onClick={onSave}
    >
      <Icon className={saving ? "icon icon-spin" : "icon"} aria-hidden="true" />
      {edited && !saving && <span className="unsaved-dot" aria-hidden="true" />}
    </TooltipButton>
  );
}
