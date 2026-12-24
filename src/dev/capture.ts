/**
 * Dev builds only: the structure of an Erome page as text, for writing parsers against markup
 * only the user can see. Keeps tags, classes, attribute names and link shapes. Never keeps
 * text, addresses, ids or names.
 */

import { forbidPrivate, shapeOf } from "./redact";
import type { Redactor } from "./redact";

/** Attributes whose values are the site's own vocabulary; other values become shapes or vanish. */
const SITE_VALUES = new Set([
  "type",
  "rel",
  "method",
  "role",
  "name",
  "data-toggle",
  "data-target",
  "data-dismiss",
  "data-method",
]);
const LINKS = new Set(["href", "src", "action", "data-src", "data-poster", "poster"]);
const OPAQUE = new Set(["script", "style", "svg", "noscript"]);
/** Video.js's own controls and caption menus: the same hundreds of lines for every player. */
export const PLAYER_CHROME =
  ".video-js .vjs-control-bar, .video-js .vjs-modal-dialog, .video-js .vjs-text-track-display, " +
  ".video-js .vjs-big-play-button, .video-js .vjs-loading-spinner";
/** Siblings that differ only in the length of what was redacted count as the same block. */
const SHAPE = /<\d+ [a-z+]+>/g;

function attributeText({ name, value }: Attr, pageUrl: string, redactor: Redactor): string {
  const shown = redactor.words(name);
  if (LINKS.has(name)) return `${shown}=${redactor.link(value, pageUrl)}`;
  if (SITE_VALUES.has(name)) {
    return `${shown}=${value.split(/\s+/).map(redactor.words).join(" ")}`;
  }
  if (value === "true" || value === "false") return `${shown}=${value}`;
  // How ids look is what a parser needs to know from `data-*`; other values say nothing.
  if (value !== "" && name.startsWith("data-")) {
    const isAddress = /^(https?:)?\//.test(value);
    return `${shown}=${isAddress ? redactor.link(value, pageUrl) : shapeOf(value)}`;
  }
  return /^\d+$/.test(value) ? `${shown}=${shapeOf(value)}` : shown;
}

export function describeElement(element: Element, pageUrl: string, redactor: Redactor): string {
  const id = element.id ? `#${redactor.words(element.id)}` : "";
  const classes = [...element.classList].map((token) => `.${redactor.words(token)}`).join("");
  const attributes = [...element.attributes]
    .filter(({ name }) => name !== "id" && name !== "class")
    .map((attribute) => attributeText(attribute, pageUrl, redactor));
  if (element.matches("input:checked, option:checked")) attributes.push(":checked");
  const list = attributes.length > 0 ? `[${attributes.join(" ")}]` : "";
  const hasText = [...element.childNodes].some(
    (node) => node.nodeType === node.TEXT_NODE && node.nodeValue?.trim(),
  );
  return `${redactor.words(element.localName)}${id}${classes}${list}${hasText ? " (text)" : ""}`;
}

/** One line per element, with runs of alike siblings folded into the first of them. */
export function elementLines(
  element: Element,
  indent: string,
  pageUrl: string,
  redactor: Redactor,
): string[] {
  const own = `${indent}${describeElement(element, pageUrl, redactor)}`;
  if (OPAQUE.has(element.localName)) return [own];
  const blocks: { text: string; alike: string; count: number }[] = [];
  for (const child of element.children) {
    if (child.matches(PLAYER_CHROME)) continue;
    const text = elementLines(child, `${indent}  `, pageUrl, redactor).join("\n");
    const alike = text.replace(SHAPE, "<>");
    const last = blocks.at(-1);
    if (last?.alike === alike) last.count += 1;
    else blocks.push({ text, alike, count: 1 });
  }
  const children = blocks.map(({ text, count }) =>
    count > 1 ? `${indent}  ${count} times:\n${text}` : text,
  );
  return [own, ...children];
}

/** The page's address, its CSRF tag and its body's structure; the rest of the head repeats. */
export function captureStructure(page: Document, pageUrl: string, redactor: Redactor): string {
  forbidPrivate(redactor, page, pageUrl);
  return [
    `page ${redactor.link(pageUrl, pageUrl)}`,
    ...Array.from(page.head.querySelectorAll('meta[name="csrf-token"]'), (meta) =>
      describeElement(meta, pageUrl, redactor),
    ),
    ...elementLines(page.body, "", pageUrl, redactor),
  ].join("\n");
}
