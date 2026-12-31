import { useEffect, useId, useRef, type ReactNode } from "react";
import { focusCanvas } from "./canvas-focus.js";

/**
 * A native modal dialog. It opens when mounted and goes away when unmounted.
 * Esc and the parent's own buttons call `onCancel`. Focus starts on the
 * element marked `data-autofocus`, else the first focusable one. With
 * `returnFocus`, closing it puts focus back where it was before, or on the
 * canvas if that is no longer on screen.
 */
export function Modal({
  title,
  onCancel,
  returnFocus = false,
  className,
  children,
}: {
  title: string;
  onCancel(): void;
  returnFocus?: boolean;
  /** Added to the dialog's own class. */
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    opener.current = document.activeElement;
    dialog.showModal();
    const first = dialog.querySelector<HTMLElement>("[data-autofocus]");
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, []);

  useEffect(() => {
    if (!returnFocus) return;
    return () => {
      // Removing an open dialog drops focus to the body. If focus is anywhere
      // else, the dialog is still open or something else has claimed it.
      if (
        document.activeElement !== document.body ||
        !(opener.current instanceof HTMLElement)
      )
        return;
      opener.current.focus();
      // It can be in the button bar's tray, which closes when focus leaves it.
      if (document.activeElement === document.body) focusCanvas();
    };
  }, [returnFocus]);

  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : "modal"}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Close by unmounting, so the parent stays in charge.
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id={titleId} className="modal-title">
        {title}
      </h2>
      {children}
    </dialog>
  );
}
