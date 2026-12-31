import type { View, Walkthrough } from "@panelwalker/format";

const originals = new WeakMap<View, object>();
const numbers = new WeakMap<object, number>();
let lastNumber = 0;

/**
 * What a view object stands for: the same value for a view and for its copies
 * after its pages were renamed, or its cells or settings edited. Moving a view
 * keeps it too; changing which pages it shows does not.
 */
export function viewIdentity(view: View | undefined): object | undefined {
  return view && (originals.get(view) ?? view);
}

/** Marks `edited` as the same view as `view`, and returns it. */
export function asSameView(view: View, edited: View): View {
  if (edited !== view) originals.set(edited, viewIdentity(view)!);
  return edited;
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
