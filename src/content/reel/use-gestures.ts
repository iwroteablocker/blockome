/** Taps and holds on the picture: pause on one tap, seek on two, double speed held. */

import { useEffect, useRef } from "preact/hooks";
import {
  DOUBLE_TAP_MS,
  REEL_HOLD_MS,
  REEL_SLOP_PX,
  SEEK_BURST_MS,
  TAP_SEEK_S,
} from "../../config/tunables";

type Side = "left" | "right";

export type GestureHandlers = {
  onTap(): void;
  onSeek(seconds: number): void;
  onHold(isHeld: boolean): void;
};

export type StageListeners = {
  onPointerDown(event: PointerEvent): void;
  onPointerMove(event: PointerEvent): void;
  onPointerUp(event: PointerEvent): void;
  onPointerCancel(): void;
  onPointerLeave(): void;
  onContextMenu(event: Event): void;
};

function sideOf(event: PointerEvent): Side {
  const box = (event.currentTarget as Element).getBoundingClientRect();
  return event.clientX - box.left < box.width / 2 ? "left" : "right";
}

/** One finger on the glass, and what was still open when it came down. */
type Press = {
  x: number;
  y: number;
  timer: number;
  isLive: boolean;
  isHeld: boolean;
  /** A tap was waiting for this one, so the two make a double tap. */
  isSecond: boolean;
  /** The side the run of seeks under way is on. */
  burstSide: Side | null;
};

const NO_PRESS: Press = {
  x: 0,
  y: 0,
  timer: 0,
  isLive: false,
  isHeld: false,
  isSecond: false,
  burstSide: null,
};

/**
 * Spread the result on the stage. A swipe stays the browser's: it moves past the slop or ends in
 * `pointercancel`. A single tap pauses only once no second one came. Two quick taps seek towards
 * the side of the second, and every further tap on that side seeks again. Both windows are
 * measured to the finger coming down, so a slow lift never turns a double tap into two pauses.
 */
export function useGestures({ onTap, onSeek, onHold }: GestureHandlers): StageListeners {
  const press = useRef(NO_PRESS);
  /** The timer of a tap that may still become a double tap, 0 without one. */
  const waiting = useRef(0);
  const burst = useRef<{ side: Side; timer: number } | null>(null);

  const release = () => {
    clearTimeout(press.current.timer);
    if (press.current.isHeld) onHold(false);
    press.current.isHeld = false;
    press.current.isLive = false;
  };
  useEffect(
    () => () => {
      clearTimeout(press.current.timer);
      clearTimeout(waiting.current);
      clearTimeout(burst.current?.timer);
    },
    [],
  );

  const seek = (side: Side) => {
    clearTimeout(burst.current?.timer);
    const timer = window.setTimeout(() => (burst.current = null), SEEK_BURST_MS);
    burst.current = { side, timer };
    onSeek(side === "left" ? -TAP_SEEK_S : TAP_SEEK_S);
  };

  const tap = (side: Side, { isSecond, burstSide }: Press) => {
    if (isSecond || burstSide === side) return seek(side);
    waiting.current = window.setTimeout(() => {
      waiting.current = 0;
      // Right after a seek, a stray tap on the other side must not pause.
      if (burstSide === null) onTap();
    }, DOUBLE_TAP_MS);
  };

  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element).closest("button")) return;
      clearTimeout(press.current.timer);
      const isSecond = waiting.current !== 0;
      clearTimeout(waiting.current);
      waiting.current = 0;
      const timer = window.setTimeout(() => {
        press.current.isHeld = true;
        onHold(true);
      }, REEL_HOLD_MS);
      press.current = {
        x: event.clientX,
        y: event.clientY,
        timer,
        isLive: true,
        isHeld: false,
        isSecond,
        burstSide: burst.current?.side ?? null,
      };
    },
    onPointerMove: (event: PointerEvent) => {
      const { x, y, isLive, isHeld } = press.current;
      if (!isLive || isHeld) return;
      if (Math.hypot(event.clientX - x, event.clientY - y) > REEL_SLOP_PX) release();
    },
    onPointerUp: (event: PointerEvent) => {
      const { isLive, isHeld } = press.current;
      release();
      if (isLive && !isHeld) tap(sideOf(event), press.current);
    },
    onPointerCancel: release,
    onPointerLeave: release,
    onContextMenu: (event: Event) => event.preventDefault(),
  };
}
