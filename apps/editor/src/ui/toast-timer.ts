export const TOAST_MS = 5000;

/**
 * Calls `onFinish` once a toast has had its time. The returned function ends it
 * early, which also finishes it: a toast hidden by opening another book must
 * not come back if that book fails to open.
 */
export function startToastTimer(onFinish: () => void): () => void {
  const timer = setTimeout(onFinish, TOAST_MS);
  return () => {
    clearTimeout(timer);
    onFinish();
  };
}
