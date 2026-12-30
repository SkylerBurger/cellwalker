import type { Walkthrough } from "@panelwalker/format";

/** A copy of `value` without its `transitionMs`. */
function withoutTransition<T extends { transitionMs?: number }>(value: T): T {
  const copy: T = { ...value };
  delete copy.transitionMs;
  return copy;
}

/**
 * A copy of the walkthrough in which every transition lasts `ms`: the
 * book-wide default is set and every view and cell override is removed. The
 * steps stay the same, so a step index means the same in both.
 */
export function withTransitionMs(
  walkthrough: Walkthrough,
  ms: number,
): Walkthrough {
  return {
    ...walkthrough,
    defaults: { ...walkthrough.defaults, transitionMs: ms },
    views: walkthrough.views.map((view) => ({
      ...withoutTransition(view),
      cells: view.cells.map(withoutTransition),
    })),
  };
}
