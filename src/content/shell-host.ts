/**
 * The shell's place in the page: one element beside <body> with a shadow root, over a hidden
 * but laid-out Erome page. Nothing inside <body> is ever touched, so Raw is Erome as served.
 */

import card from "../ui/card.css";
import controls from "../ui/controls.css";
import rows from "../ui/rows.css";
import sheet from "../ui/sheet.css";
import tokens from "../ui/tokens.css";
import { loadFont } from "../ui/font";
import library from "./library/library.css";
import nav from "./nav.css";
import nextUp from "./next-up/next-up.css";
import reelControls from "./reel/reel-controls.css";
import reel from "./reel/reel.css";
import rules from "./rules/rules.css";
import shell from "./shell.css";

/** `cover` hides Erome's page; `overlay` lets it show and take taps around our controls. */
export type HostMode = "cover" | "overlay";

export type ShellHost = { root: HTMLElement; setMode(mode: HostMode): void };

/** Hidden with `visibility`, not `display`: Erome's scripts still measure a real layout. */
const HIDE_NATIVE = `
html { overflow: hidden !important; background: #111318 !important; }
body { visibility: hidden !important; }`;

export function createShellHost(): ShellHost {
  const host = document.createElement("block-ome");
  const shadow = host.attachShadow({ mode: __DEV__ ? "open" : "closed" });
  const style = document.createElement("style");
  style.textContent = [
    tokens,
    controls,
    card,
    rows,
    sheet,
    shell,
    rules,
    nav,
    nextUp,
    library,
    reel,
    reelControls,
  ].join("\n");
  const root = document.createElement("div");
  root.className = "bo-root";
  shadow.append(style, root);
  const hideNative = document.createElement("style");
  hideNative.textContent = HIDE_NATIVE;
  document.documentElement.append(host);
  loadFont();
  return {
    root,
    setMode(mode) {
      host.dataset.mode = mode;
      if (mode === "overlay") return hideNative.remove();
      document.documentElement.append(hideNative);
      // A clip started in Raw would otherwise play on, unseen.
      for (const video of document.querySelectorAll("video")) video.pause();
    },
  };
}
