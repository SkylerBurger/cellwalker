import type { LayoutKind } from "../model/index.js";
import { LAYOUT_LABELS } from "../state/view-text.js";

/** Says whether a view is a single page, a wide page or a pair. */
export function LayoutChip({ kind }: { kind: LayoutKind }) {
  return (
    <span className={`chip chip-${kind}`} title={LAYOUT_LABELS[kind].long}>
      {LAYOUT_LABELS[kind].short}
    </span>
  );
}
