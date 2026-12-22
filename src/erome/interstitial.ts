/** Recognises Erome's anti-bot wait page, the sign to stop asking for pages. */

/** The wait page announces itself this early; an album title never can. */
const INTERSTITIAL_WINDOW = 600;
const WAIT_TITLE = /^\s*Please wait a few moments/i;
const INTERSTITIAL = /<title>\s*Please wait a few moments/i;

export function isInterstitialHtml(html: string): boolean {
  return INTERSTITIAL.test(html.slice(0, INTERSTITIAL_WINDOW));
}

export function isInterstitialPage(page: Document): boolean {
  return WAIT_TITLE.test(page.title);
}
