import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { Point } from "@panelwalker/geometry";
import { gestureIsActive } from "./gesture-state.js";

/** Alt (Option) alone. AltGr reports Ctrl+Alt on Windows, and is for typing. */
export const onlyAlt = (e: { altKey: boolean; ctrlKey: boolean }) =>
  e.altKey && !e.ctrlKey;

export interface AltHover {
  /** Where the pointer hovers while Alt is held, screen px, or null. */
  point: Point | null;
  /** The pointer moved over the canvas; `idle` when no button gesture is on. */
  move(event: PointerEvent<HTMLElement>, screen: Point, idle: boolean): void;
  /** The pointer left the canvas. */
  leave(): void;
  /** Stops showing the point until the pointer next moves. */
  hide(): void;
}

/**
 * Follows the pointer while Alt is held, also when Alt goes down or up without
 * the pointer moving. While `applies()`, Alt is kept from the browser: on
 * Windows, releasing it would move the focus to the menu bar. While `busy()`,
 * a drag is on and no point shows.
 */
export function useAltHover(
  applies: () => boolean,
  busy: () => boolean = gestureIsActive,
): AltHover {
  const [point, setPoint] = useState<Point | null>(null);
  /** The last position over the canvas; null when the pointer is elsewhere. */
  const last = useRef<Point | null>(null);

  const latest = useRef({ applies, busy });
  useEffect(() => {
    latest.current = { applies, busy };
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Alt") return;
      const claimed = latest.current.applies();
      if (claimed) event.preventDefault();
      // A held Alt repeats, so it also gets here during a drag.
      const show = claimed && onlyAlt(event) && !latest.current.busy();
      setPoint(show ? last.current : null);
    };
    const onBlur = () => setPoint(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const move = useCallback<AltHover["move"]>((event, screen, idle) => {
    last.current = screen;
    setPoint(idle && onlyAlt(event) ? screen : null);
  }, []);
  const leave = useCallback(() => {
    last.current = null;
    setPoint(null);
  }, []);
  const hide = useCallback(() => setPoint(null), []);
  return useMemo(
    () => ({ point, move, leave, hide }),
    [point, move, leave, hide],
  );
}
