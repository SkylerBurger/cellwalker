import { Expand, Shrink } from "lucide-react";
import { fullscreen, useFullscreenActive } from "./fullscreen.js";
import { IconButton } from "./IconButton.js";
import { shortcutKeys } from "./shortcuts.js";

/** Enters and leaves fullscreen. Not shown where the browser has none. */
export function FullscreenButton({ className }: { className?: string }) {
  const active = useFullscreenActive();
  if (!fullscreen.supported) return null;
  return (
    <IconButton
      className={className}
      label={active ? "Leave fullscreen" : "Enter fullscreen"}
      icon={active ? Shrink : Expand}
      keys={shortcutKeys("fullscreen")}
      onClick={() => void fullscreen.toggle()}
    />
  );
}
