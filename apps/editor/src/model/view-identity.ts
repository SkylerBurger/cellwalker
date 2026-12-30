import type { View, Walkthrough } from "@panelwalker/format";

const originals = new WeakMap<View, object>();
const numbers = new WeakMap<object, number>();
let lastNumber = 0;

/**
 * What a view object stands for: the same value for a view and for its copy
 * after its pages were renamed. Moving a view keeps it; editing one does not.
 */
export function viewIdentity(view: View | undefined): object | undefined {
  return view && (originals.get(view) ?? view);
}

/** Marks each view of `to` as the same one as the view at its index in `from`. */
export function carryViewIdentity(from: Walkthrough, to: Walkthrough): void {
  to.views.forEach((view, i) => {
    const original = viewIdentity(from.views[i]);
    if (original && original !== view) originals.set(view, original);
  });
}

/** A number unique to a view's identity, for telling similar views apart. */
export function viewNumber(view: View): number {
  const identity = viewIdentity(view)!;
  let number = numbers.get(identity);
  if (number === undefined) numbers.set(identity, (number = ++lastNumber));
  return number;
}
