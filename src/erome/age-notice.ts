/** Erome's 18+ notice, which covers its pages until the visitor accepts it. */

/** True while the notice is on screen in this document. */
export function isAgeNoticeShown(page: Document): boolean {
  return (page.querySelector("#disclaimer")?.getClientRects().length ?? 0) > 0;
}

/**
 * Calls back once, as soon as the notice is off the page: Erome takes it away in place when the
 * visitor accepts. Only watches; answering the notice is the visitor's. Returns a way to stop.
 */
export function onAgeNoticeCleared(page: Document, onCleared: () => void): () => void {
  const check = () => {
    if (isAgeNoticeShown(page)) return;
    observer.disconnect();
    onCleared();
  };
  const observer = new MutationObserver(check);
  observer.observe(page.documentElement, {
    subtree: true,
    childList: true,
    attributeFilter: ["class", "hidden", "style"],
  });
  check();
  return () => observer.disconnect();
}
