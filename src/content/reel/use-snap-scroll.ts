/** Follows the reel's native scroll-snap, and moves it for keys and for a clip that ends. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

/**
 * `index` is the slide that fills most of the screen, `settled` the one the last scroll came to
 * rest on. It opens at `start`. Fingers scroll natively; nothing here ever cancels a touch.
 */
export function useSnapScroll(count: number, start: number) {
  const scroller = useRef<HTMLDivElement>(null);
  const target = useRef(start);
  const [index, setIndex] = useState(start);
  const [settled, setSettled] = useState(start);
  const [jumps, setJumps] = useState(0);

  // Before the paint, or the slide above would flash by.
  useLayoutEffect(() => {
    const element = scroller.current;
    element?.scrollTo({ top: target.current * element.clientHeight, behavior: "instant" });
  }, [jumps]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    /** Without a height, as while the reel is taken off the page, nothing has moved. */
    const here = () =>
      element.clientHeight ? Math.round(element.scrollTop / element.clientHeight) : target.current;
    const onScroll = () => setIndex(here());
    const onScrollEnd = () => {
      target.current = here();
      setSettled(target.current);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("scrollend", onScrollEnd);
    // Turning the phone changes every slide's height; the same slide has to stay on screen.
    const observer = new ResizeObserver(() => {
      element.scrollTo({ top: target.current * element.clientHeight, behavior: "instant" });
    });
    observer.observe(element);
    return () => {
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("scrollend", onScrollEnd);
      observer.disconnect();
    };
  }, []);

  const goTo = useCallback(
    (slide: number) => {
      const element = scroller.current;
      if (!element) return;
      target.current = Math.min(Math.max(0, slide), count - 1);
      const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
      element.scrollTo({
        top: target.current * element.clientHeight,
        behavior: isStill ? "instant" : "smooth",
      });
    },
    [count],
  );
  const step = useCallback((by: number) => goTo(target.current + by), [goTo]);

  /**
   * Stays on what is on screen when slides come or go around it, `slide` being its new place. The
   * index changes in the same render as the slides, so no other slide counts as shown meanwhile.
   */
  const jumpTo = useCallback((slide: number) => {
    target.current = slide;
    setIndex(slide);
    setSettled(slide);
    setJumps((count) => count + 1);
  }, []);

  return { scroller, index, settled, goTo, step, jumpTo };
}
