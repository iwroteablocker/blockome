/** The reel's keyboard. It listens on the window, ahead of the page's own shortcuts. */

import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";

/** By `KeyboardEvent.key`. */
export type KeyActions = Record<string, () => void>;

/** What a focused control does with a key itself. */
function isClaimed(control: Element | null, key: string): boolean {
  if (control?.localName === "button") return key === " ";
  return control?.role === "slider" && (key === "ArrowLeft" || key === "ArrowRight");
}

/** A closed shadow root hides its focus from the window's events, so the root is asked for it. */
export function useReelKeys(
  reel: RefObject<HTMLElement | null>,
  isOn: boolean,
  actions: KeyActions,
): void {
  const latest = useRef(actions);
  latest.current = actions;

  useEffect(() => {
    if (!isOn) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = latest.current[event.key];
      if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
      const root = reel.current?.getRootNode() as ShadowRoot | undefined;
      if (isClaimed(root?.activeElement ?? null, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    addEventListener("keydown", onKeyDown, { capture: true });
    return () => removeEventListener("keydown", onKeyDown, { capture: true });
  }, [isOn]);
}
