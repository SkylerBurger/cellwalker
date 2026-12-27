import type { LucideIcon } from "lucide-react";
import { useId, type ComponentProps } from "react";
import { shortcutKeys, type ShortcutId } from "./shortcuts.js";
import { useTooltip } from "./use-tooltip.js";

type ButtonProps = Omit<
  ComponentProps<"button">,
  // The tooltip replaces `title`, and `unavailable` replaces `disabled`.
  | "type"
  | "title"
  | "disabled"
  | "aria-disabled"
  | "aria-describedby"
  // The tooltip uses these.
  | "onPointerEnter"
  | "onPointerLeave"
  | "onPointerDown"
  | "onFocus"
  | "onBlur"
>;

interface TooltipButtonProps extends ButtonProps {
  tooltip: string;
  /** Adds this shortcut's keys to the tooltip. */
  shortcut?: ShortcutId;
  /**
   * Greys the button out and ignores clicks. Unlike `disabled`, it can still
   * be focused, so keyboard users can read its tooltip and don't lose their
   * place when a click makes it unavailable.
   */
  unavailable?: boolean;
}

/** A button with a tooltip that shows on hover and on keyboard focus. */
export function TooltipButton({
  tooltip,
  shortcut,
  unavailable = false,
  className = "button",
  onClick,
  children,
  ...rest
}: TooltipButtonProps) {
  const { bubbleRef, triggerProps, bubbleProps } = useTooltip();
  const keysId = useId();
  return (
    <>
      <button
        {...rest}
        {...triggerProps}
        type="button"
        className={className}
        aria-disabled={unavailable || undefined}
        // The button's name already says the rest of the tooltip.
        aria-describedby={shortcut ? keysId : undefined}
        onClick={unavailable ? undefined : onClick}
      >
        {children}
      </button>
      <span
        {...bubbleProps}
        ref={bubbleRef}
        popover="manual"
        role="tooltip"
        className="tooltip"
      >
        {tooltip}
        {shortcut && <kbd id={keysId}>{shortcutKeys(shortcut)}</kbd>}
      </span>
    </>
  );
}

interface IconButtonProps extends Omit<
  TooltipButtonProps,
  "tooltip" | "children" | "aria-label" | "aria-labelledby"
> {
  /** The accessible name, also shown in the tooltip. */
  label: string;
  icon: LucideIcon;
}

/** A button that shows only an icon. */
export function IconButton({
  label,
  icon: Icon,
  className = "button button-icon",
  ...rest
}: IconButtonProps) {
  return (
    <TooltipButton
      {...rest}
      className={className}
      tooltip={label}
      aria-label={label}
    >
      <Icon className="icon" aria-hidden="true" />
    </TooltipButton>
  );
}
