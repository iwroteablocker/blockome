/** Keeps a list at the same card while the reel covers it, whatever the screen does meanwhile. */

import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

type Place = { card: Element; top: number };

const MOVED_BY_USER = ["pointerdown", "wheel", "keydown"] as const;

function topOf(card: Element, page: Element): number {
  return card.getBoundingClientRect().top - page.getBoundingClientRect().top;
}

/**
 * Going fullscreen, and turning the phone there, lays the list out anew under the reel. The
 * first card on screen is put back after every such change. Leaving fullscreen resizes the page
 * once more after the reel is gone, so the place is held until the user touches the list.
 */
export function useHeldPlace(
  page: RefObject<HTMLElement | null>,
  grid: RefObject<HTMLElement | null>,
  isCovered: boolean,
): void {
  const place = useRef<Place | null>(null);

  useLayoutEffect(() => {
    const element = page.current;
    if (!isCovered || !element) return;
    const top = element.getBoundingClientRect().top;
    const card = [...(grid.current?.children ?? [])].find(
      (child) => child.getBoundingClientRect().bottom > top,
    );
    place.current = card ? { card, top: topOf(card, element) } : null;
  }, [isCovered]);

  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => {
      const held = place.current;
      if (held?.card.isConnected) element.scrollTop += topOf(held.card, element) - held.top;
    });
    const release = () => {
      place.current = null;
    };
    observer.observe(element);
    for (const type of MOVED_BY_USER) element.addEventListener(type, release, { passive: true });
    return () => {
      observer.disconnect();
      for (const type of MOVED_BY_USER) element.removeEventListener(type, release);
    };
  }, []);
}
