/** Erome's 18+ notice, which covers its pages until the visitor accepts it. */

/** True while the notice is on screen in this document. */
export function isAgeNoticeShown(page: Document): boolean {
  return (page.querySelector("#disclaimer")?.getClientRects().length ?? 0) > 0;
}
