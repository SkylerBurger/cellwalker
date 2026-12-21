/**
 * Draw order for cell outlines: every outline in its existing order, except
 * the selected cell's, which goes last. Later SVG siblings paint on top and
 * win pointer presses, so the selected outline stays visible and reachable
 * where cells overlap (CW-43). Returns a new array; the input is untouched.
 */
export function paintOrder<T extends { cell: number }>(
  outlines: readonly T[],
  selected: number | null,
): T[] {
  if (selected === null) return [...outlines];
  return [
    ...outlines.filter((o) => o.cell !== selected),
    ...outlines.filter((o) => o.cell === selected),
  ];
}
