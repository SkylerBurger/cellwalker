import { ChevronDown, ChevronUp } from "lucide-react";
import { IconButton } from "./IconButton.js";
import { shortcutKeys } from "./shortcuts.js";

interface ViewStepperProps {
  /** The selected view, counted from 0. */
  selected: number;
  count: number;
  onPrevious(): void;
  onNext(): void;
}

/**
 * Changes the view while the pages panel is hidden. The arrows point up and
 * down, like the panel's list, so they suit books read in either direction.
 */
export function ViewStepper({
  selected,
  count,
  onPrevious,
  onNext,
}: ViewStepperProps) {
  return (
    <div className="view-stepper" role="group" aria-label="Change view">
      <IconButton
        label="Previous view"
        icon={ChevronUp}
        keys={shortcutKeys("view-previous")}
        unavailable={selected <= 0}
        onClick={onPrevious}
      />
      <span role="status">
        {count === 0 ? "No views" : `View ${selected + 1} of ${count}`}
      </span>
      <IconButton
        label="Next view"
        icon={ChevronDown}
        keys={shortcutKeys("view-next")}
        unavailable={selected >= count - 1}
        onClick={onNext}
      />
    </div>
  );
}
