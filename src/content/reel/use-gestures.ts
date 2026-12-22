/** Taps and holds on the picture: pause in the middle, seek at the sides, double speed held. */

import { useEffect, useRef } from "preact/hooks";
import {
  DOUBLE_TAP_MS,
  DOUBLE_TAP_ZONE,
  REEL_HOLD_MS,
  REEL_SLOP_PX,
  TAP_SEEK_S,
} from "../../config/tunables";

type Side = "left" | "center" | "right";

export type GestureHandlers = {
  onTap(): void;
  onSeek(seconds: number): void;
  onHold(isHeld: boolean): void;
};

function sideOf(event: PointerEvent): Side {
  const box = (event.currentTarget as Element).getBoundingClientRect();
  const across = (event.clientX - box.left) / box.width;
  if (across < DOUBLE_TAP_ZONE) return "left";
  return across > 1 - DOUBLE_TAP_ZONE ? "right" : "center";
}

/**
 * Spread the result on the stage. A swipe stays the browser's: it moves past the slop or ends in
 * `pointercancel`. A single tap at a side has to wait for a possible second one.
 */
export function useGestures({ onTap, onSeek, onHold }: GestureHandlers) {
  const press = useRef({ x: 0, y: 0, timer: 0, isLive: false, isHeld: false });
  const waiting = useRef<{ timer: number; side: Side } | null>(null);

  const release = () => {
    clearTimeout(press.current.timer);
    if (press.current.isHeld) onHold(false);
    press.current.isHeld = false;
    press.current.isLive = false;
  };
  useEffect(
    () => () => {
      clearTimeout(press.current.timer);
      clearTimeout(waiting.current?.timer);
    },
    [],
  );

  const tap = (side: Side) => {
    if (side === "center") return onTap();
    const first = waiting.current;
    clearTimeout(first?.timer);
    if (first?.side === side) {
      waiting.current = null;
      return onSeek(side === "left" ? -TAP_SEEK_S : TAP_SEEK_S);
    }
    const timer = window.setTimeout(() => {
      waiting.current = null;
      onTap();
    }, DOUBLE_TAP_MS);
    waiting.current = { timer, side };
  };

  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element).closest("button")) return;
      clearTimeout(press.current.timer);
      const timer = window.setTimeout(() => {
        press.current.isHeld = true;
        onHold(true);
      }, REEL_HOLD_MS);
      press.current = { x: event.clientX, y: event.clientY, timer, isLive: true, isHeld: false };
    },
    onPointerMove: (event: PointerEvent) => {
      const { x, y, isLive, isHeld } = press.current;
      if (!isLive || isHeld) return;
      if (Math.hypot(event.clientX - x, event.clientY - y) > REEL_SLOP_PX) release();
    },
    onPointerUp: (event: PointerEvent) => {
      const { isLive, isHeld } = press.current;
      release();
      if (isLive && !isHeld) tap(sideOf(event));
    },
    onPointerCancel: release,
    onPointerLeave: release,
    onContextMenu: (event: Event) => event.preventDefault(),
  };
}
