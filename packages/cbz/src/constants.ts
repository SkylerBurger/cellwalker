/** Name of the walkthrough entry at the root of a CBZ. */
export const WALKTHROUGH_ENTRY = "walkthrough.json";

/**
 * True if `name` is a root-level walkthrough entry name: no `/` and equal to
 * `walkthrough.json` under ASCII case folding (spec 2.1). Nested names never
 * match.
 */
export function isWalkthroughPath(name: string): boolean {
  return (
    !name.includes("/") &&
    name.replace(/[A-Z]/g, (c) => c.toLowerCase()) === WALKTHROUGH_ENTRY
  );
}
