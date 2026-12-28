/**
 * A parameter this page was opened with, or null without it. Clears it from the
 * address, so a reload does not act on it again.
 */
export function consumeLaunchParam(
  name: string,
  w: Pick<Window, "location" | "history"> = window,
): string | null {
  const url = new URL(w.location.href);
  const value = url.searchParams.get(name);
  if (value === null) return null;
  url.searchParams.delete(name);
  w.history.replaceState(w.history.state, "", url);
  return value;
}
