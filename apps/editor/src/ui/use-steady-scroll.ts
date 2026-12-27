import { useCallback, useEffect, useRef, type RefObject } from "react";

interface Anchor {
  element: Element;
  /** Its distance from the top of the list, in CSS pixels. */
  offset: number;
}

const offsetIn = (list: Element, element: Element) =>
  element.getBoundingClientRect().top - list.getBoundingClientRect().top;

/** The current item if any of it is in sight, else the first item that is. */
function findAnchor(list: Element): Anchor | null {
  const { top, bottom } = list.getBoundingClientRect();
  if (bottom <= top) return null; // Hidden.
  const inSight = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return rect.bottom > top && rect.top < bottom;
  };
  const current = list.querySelector('[aria-current="true"]');
  const element =
    current && inSight(current)
      ? current
      : Array.from(list.children).find(inSight);
  return element ? { element, offset: offsetIn(list, element) } : null;
}

/**
 * Keeps a list's place when its width changes and its items change height with
 * it. Browsers' own scroll anchoring does not cover this. Call the returned
 * function when the items or the current item change.
 */
export function useSteadyScroll(
  listRef: RefObject<HTMLElement | null>,
): () => void {
  const anchor = useRef<Anchor | null>(null);

  const remember = useCallback(() => {
    if (listRef.current) anchor.current = findAnchor(listRef.current);
  }, [listRef]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let width = list.clientWidth;
    // Runs after layout and before paint, so the jump is never seen.
    const observer = new ResizeObserver(() => {
      // No width means hidden, where nothing can scroll.
      if (list.clientWidth === 0 || list.clientWidth === width) return;
      width = list.clientWidth;
      const kept = anchor.current;
      if (kept && list.contains(kept.element)) {
        list.scrollTop += offsetIn(list, kept.element) - kept.offset;
        // It may have grown past the bottom edge.
        if (kept.element.matches('[aria-current="true"]')) {
          kept.element.scrollIntoView({ block: "nearest" });
        }
      }
      remember();
    });
    observer.observe(list);
    list.addEventListener("scroll", remember, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", remember);
    };
  }, [listRef, remember]);

  return remember;
}
