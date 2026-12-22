/**
 * Dev builds only: blacks out media and blurs names on Erome's own page while censoring is on.
 * One stylesheet beside <body>; the page's elements are not touched.
 */

import { KEYS } from "../domain/schema";
import type { DevState } from "../domain/schema";
import { PRIVATE_MEDIA, PRIVATE_TEXT } from "../erome/private-content";
import { isCensored } from "./censor";

/** Starts censored and lifts it only once storage says so, so nothing real flashes by. */
export function censorNativePage(): void {
  const style = document.createElement("style");
  style.textContent = `
    :is(${PRIVATE_MEDIA}) { filter: brightness(0) !important; }
    :is(${PRIVATE_TEXT}) { filter: blur(8px) !important; }`;
  document.documentElement.append(style);
  const apply = (dev: DevState | undefined) => {
    style.disabled = !isCensored(dev);
  };
  void browser.storage.local
    .get(KEYS.dev)
    .then((stored: Record<string, DevState>) => apply(stored[KEYS.dev]));
  browser.storage.onChanged.addListener((changes, area) => {
    const change = changes[KEYS.dev];
    if (area === "local" && change) apply(change.newValue as DevState | undefined);
  });
}
