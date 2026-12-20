// One shared IntersectionObserver for every thumbnail in the strip.

export interface VisibilityHub {
  /** Calls `callback` now and whenever the element nears the strip's view. */
  observe(element: Element, callback: (near: boolean) => void): () => void;
  /** The scrolling element the strip scrolls in. Set before observing. */
  setRoot(root: Element | null): void;
  disconnect(): void;
}

export function createVisibilityHub(margin = "600px 0px"): VisibilityHub {
  let root: Element | null = null;
  let observer: IntersectionObserver | undefined;
  const callbacks = new Map<Element, (near: boolean) => void>();

  return {
    observe(element, callback) {
      if (typeof IntersectionObserver === "undefined") {
        callback(true);
        return () => undefined;
      }
      callbacks.set(element, callback);
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            callbacks.get(entry.target)?.(entry.isIntersecting);
          }
        },
        { root, rootMargin: margin },
      );
      observer.observe(element);
      return () => {
        callbacks.delete(element);
        observer?.unobserve(element);
      };
    },
    setRoot(element) {
      root = element;
    },
    disconnect() {
      observer?.disconnect();
      observer = undefined;
      callbacks.clear();
    },
  };
}
