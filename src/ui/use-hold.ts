/** Long press that swallows the click which follows it. */
import { useEffect, useRef } from "preact/hooks";

const holdMs = 420;
const slopPx = 10;

/** Spread the result on a button; a press that moves more than the slop stays a scroll. */
export function useHold(onHold: () => void) {
  const press = useRef({ timer: 0, x: 0, y: 0, didHold: false });
  const cancel = () => clearTimeout(press.current.timer);
  useEffect(() => cancel, []);
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      cancel();
      const timer = window.setTimeout(() => {
        press.current.didHold = true;
        onHold();
      }, holdMs);
      press.current = { x: event.clientX, y: event.clientY, didHold: false, timer };
    },
    onPointerMove: (event: PointerEvent) => {
      const { x, y } = press.current;
      if (Math.hypot(event.clientX - x, event.clientY - y) > slopPx) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (event: Event) => event.preventDefault(),
    onClickCapture: (event: Event) => {
      if (!press.current.didHold) return;
      press.current.didHold = false;
      event.stopImmediatePropagation();
      event.preventDefault();
    },
  };
}
