/**
 * Dev builds only: puts the capture tool on every Erome page, those without a shell included,
 * and starts watching what the page sends.
 */

import { render } from "preact";
import { documentParsed } from "../content/document-parsed";
import controls from "../ui/controls.css";
import sheet from "../ui/sheet.css";
import tokens from "../ui/tokens.css";
import { appendCapture } from "./buffer";
import { CapturePanel } from "./CaptureSheet";
import { watchInteractions } from "./interactions";
import { watchRequests } from "./record";
import { createRedactor, createVocabulary, forbidPrivate } from "./redact";
import { requestLine } from "./shapes";

/** Above the shell and Erome's page, taking taps only on its own button and sheet. */
const STYLES = `
:host { all: initial; position: fixed !important; inset: 0 !important; display: block !important;
  z-index: 2147483647 !important; visibility: visible !important; pointer-events: none !important; }
.bo.bo-capture-root { position: absolute; inset: 0; background: none; }
.bo-capture-open, .bo-sheet-layer { pointer-events: auto; }
.bo-capture-open { position: absolute; left: 4px; top: 30%; display: grid; justify-items: center;
  border-radius: 24px; background: rgb(17 19 24 / 0.75); }
.bo-capture-open small { padding: 0 4px 4px; font: var(--bo-type-micro); }
/* A phone on its side has the reel's controls fill the left bar: beside it, over the picture. */
@media (orientation: landscape) { .bo-capture-open { top: auto; bottom: 64px; left: 78px; } }
.bo textarea.bo-capture { display: block; width: calc(100% - 32px); margin: 0 16px; padding: 12px;
  border: 0; border-radius: var(--bo-radius-thumb); background: var(--bo-raised);
  color: var(--bo-text); font: 12px/16px monospace; resize: none; }
.bo-sheet-note { padding: 8px 16px; }
.bo-capture-actions { display: grid; grid-template-columns: 1fr 1fr; gap: var(--bo-space-2); }`;

function createHost(): HTMLElement {
  const host = document.createElement("block-ome-capture");
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = [tokens, controls, sheet, STYLES].join("\n");
  const root = document.createElement("div");
  root.className = "bo bo-capture-root";
  shadow.append(style, root);
  document.documentElement.append(host);
  return root;
}

/** Call at `document_start`, after the shell's host exists so that this one lies over it. */
export function mountCapture(): void {
  if (document.contentType !== "text/html") return;
  const redactor = createRedactor();
  const learn = createVocabulary(redactor, (url, init) => content.fetch(url, init));
  const ready = documentParsed().then(() => learn(document, location.href));
  const store = (entry: () => string) => {
    ready
      .then(async () => {
        forbidPrivate(redactor, document, location.href);
        const text = entry();
        if (text) await appendCapture(text);
      })
      .catch((error: unknown) => console.warn("block-ome: a capture entry was not stored", error));
  };
  watchRequests((observed) => {
    // Ads and analytics are not Erome's API.
    if (new URL(observed.url, location.href).origin !== location.origin) return;
    store(() => requestLine(observed, location.href, redactor));
  });
  watchInteractions(store, redactor);
  render(<CapturePanel tools={{ redactor, learn }} />, createHost());
}
