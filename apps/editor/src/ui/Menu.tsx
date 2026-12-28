import type { LucideIcon } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { IconButton } from "./IconButton.js";
import { menuKeyTarget } from "./menu-keys.js";

const ITEM = "[role=menuitem]";

/** The space between the button and its menu. */
const GAP_PX = 6;

/** The least space between the menu and the bottom of the window. */
const MARGIN_PX = 4;

/**
 * An icon button that opens a menu of `MenuItem`s below it. The menu is a
 * popover, so the browser closes it on a click outside.
 */
export function Menu({
  label,
  icon,
  children,
}: {
  label: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  // Focus moves first. If the browser moved it while hiding the menu, the
  // button's tooltip would try to show then, and that throws.
  const close = () => {
    button.current?.focus();
    menu.current?.hidePopover();
  };

  const place = () => {
    if (!menu.current || !button.current) return;
    const { left, bottom } = button.current.getBoundingClientRect();
    menu.current.style.left = `${left}px`;
    const top = bottom + GAP_PX;
    menu.current.style.top = `${top}px`;
    // Scroll in a short window, so every item can be reached.
    menu.current.style.maxHeight = `${window.innerHeight - top - MARGIN_PX}px`;
  };

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Keep keys from the editor's shortcuts: Delete would remove a cell.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      return close();
    }
    // Focus is on the button when the browser handles Tab, so it moves on.
    if (event.key === "Tab") return close();
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEM)];
    const current = items.findIndex((item) => item === document.activeElement);
    const next = menuKeyTarget(event.key, current, items.length);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <>
      <IconButton
        ref={button}
        label={label}
        icon={icon}
        popoverTarget={id}
        aria-haspopup="menu"
        aria-expanded={open}
      />
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="menu"
        // A click between items focuses the menu, so it still gets the keys.
        tabIndex={-1}
        onBeforeToggle={(event) => {
          if (event.newState === "open") place();
        }}
        onToggle={(event) => {
          const opened = event.newState === "open";
          setOpen(opened);
          if (opened)
            event.currentTarget.querySelector<HTMLElement>(ITEM)?.focus();
        }}
        onKeyDown={onKeyDown}
        // Close before the item acts, so a dialog it opens can take focus.
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest(ITEM))
            close();
        }}
      >
        {children}
      </div>
    </>
  );
}

export function MenuItem({
  label,
  icon: Icon,
  keys,
  opensDialog = false,
  onSelect,
}: {
  label: string;
  icon: LucideIcon;
  /** The shortcut, as shown to the user. */
  keys?: string;
  opensDialog?: boolean;
  onSelect(): void;
}) {
  const keysId = useId();
  return (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      // The arrow keys move between items.
      tabIndex={-1}
      aria-label={label}
      aria-haspopup={opensDialog ? "dialog" : undefined}
      aria-describedby={keys ? keysId : undefined}
      onClick={onSelect}
    >
      <Icon className="icon" aria-hidden="true" />
      {label}
      {keys && <kbd id={keysId}>{keys}</kbd>}
    </button>
  );
}

/** A menu item that opens a page in a new tab, so the open book stays. */
export function MenuLink({
  label,
  icon: Icon,
  href,
}: {
  label: string;
  icon: LucideIcon;
  href: string;
}) {
  return (
    <a
      role="menuitem"
      className="menu-item"
      tabIndex={-1}
      href={href}
      target="_blank"
      rel="noopener"
      // Space chooses a menu item, but does nothing on a link.
      onKeyDown={(event) => {
        if (event.key !== " ") return;
        event.preventDefault();
        event.currentTarget.click();
      }}
    >
      <Icon className="icon" aria-hidden="true" />
      {label}
    </a>
  );
}

export function MenuSeparator() {
  return <hr className="menu-separator" />;
}
