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

  // Before the first paint, or the slide above would flash by.
  useLayoutEffect(() => {
    const element = scroller.current;
    element?.scrollTo({ top: start * element.clientHeight, behavior: "instant" });
  }, []);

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

  return { scroller, index, settled, goTo, step };
}
