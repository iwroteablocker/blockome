/**
 * Dev builds only: the structure of an Erome page as text, for writing parsers against markup
 * only the user can see. Keeps tags, classes, attribute names and link shapes. Never keeps
 * text, addresses, ids of albums or collections, or names.
 */

import { SITE_PAGES } from "../erome/links";

/** Attributes whose values are the site's own vocabulary; every other value is dropped. */
const SITE_VALUES = new Set([
  "type",
  "rel",
  "method",
  "role",
  "name",
  "data-toggle",
  "data-target",
  "data-dismiss",
]);
const LINKS = new Set(["href", "src", "action", "data-src", "poster"]);
const OPAQUE = new Set(["script", "style", "svg", "noscript"]);
/** Shorter names would mask parts of ordinary class names. */
const MIN_PRIVATE_LENGTH = 3;

/** Firefox hands content scripts URLSearchParams whose iterators do not iterate; forEach works. */
function queryOf(url: URL): [key: string, value: string][] {
  const query: [string, string][] = [];
  url.searchParams.forEach((value, key) => query.push([key, value]));
  return query;
}

/** Path parts of every link that are not site pages: album ids, creators, search terms. */
function privateWords(page: Document, pageUrl: string): string[] {
  const words = new Set<string>();
  const add = (href: string) => {
    if (!URL.canParse(href, pageUrl)) return;
    const url = new URL(href, pageUrl);
    for (const part of [...url.pathname.split("/"), ...queryOf(url).map(([, value]) => value)]) {
      const word = part.toLowerCase();
      if (word.length >= MIN_PRIVATE_LENGTH && !SITE_PAGES.has(word)) words.add(word);
    }
  };
  add(pageUrl);
  for (const link of page.querySelectorAll("a[href]")) add(link.getAttribute("href") ?? "");
  return [...words];
}

/** Which kind of id a value is. Erome gives an album both a number and the id in its address. */
function idShape(value: string): "<number>" | "*" {
  return /^\d+$/.test(value) ? "<number>" : "*";
}

/** `album-Xy12` becomes `album-*`: the part after the last dash is where Erome puts ids. */
function maskId(id: string): string {
  const dash = id.lastIndexOf("-");
  return dash > 0 ? `${id.slice(0, dash)}-${idShape(id.slice(dash + 1))}` : id;
}

function linkShape(value: string, pageUrl: string): string {
  if (value.startsWith("#")) return `#${maskId(value.slice(1))}`;
  if (!URL.canParse(value, pageUrl)) return "?";
  const url = new URL(value, pageUrl);
  if (url.origin !== new URL(pageUrl).origin) return "[external]";
  const path = url.pathname
    .split("/")
    .map((part) => (part === "" || SITE_PAGES.has(part) || part === "modal" ? part : "*"))
    .join("/");
  const query = queryOf(url)
    .map(([key]) => `${key}=*`)
    .join("&");
  return query ? `${path}?${query}` : path;
}

/** The page's structure, one element per line, with runs of identical elements folded. */
export function captureStructure(page: Document, pageUrl: string): string {
  const secrets = privateWords(page, pageUrl);
  const mask = (token: string) => {
    const lower = token.toLowerCase();
    return secrets.some((word) => lower.includes(word)) ? "*" : token.replace(/\d+/g, "N");
  };

  const attribute = ({ name, value }: Attr): string => {
    if (LINKS.has(name)) return `${name}=${linkShape(value, pageUrl)}`;
    if (!SITE_VALUES.has(name)) return idShape(value) === "*" ? name : `${name}=<number>`;
    return `${name}=${value
      .split(/\s+/)
      .map((token) => mask(maskId(token)))
      .join(" ")}`;
  };

  const describe = (element: Element): string => {
    // An album wraps each clip and photo in an element named by the item's own id.
    const isItem = element.querySelector(":scope > .media-group") !== null;
    const id = element.id ? `#${isItem ? "*" : mask(maskId(element.id))}` : "";
    const classes = [...element.classList].map((token) => `.${mask(token)}`).join("");
    const attributes = [...element.attributes]
      .filter(({ name }) => name !== "id" && name !== "class")
      .map(attribute);
    if (element.matches("input:checked, option:checked")) attributes.push(":checked");
    const list = attributes.length > 0 ? `[${attributes.join(" ")}]` : "";
    const hasText = [...element.childNodes].some(
      (node) => node.nodeType === node.TEXT_NODE && node.nodeValue?.trim(),
    );
    return `${element.localName}${id}${classes}${list}${hasText ? " (text)" : ""}`;
  };

  const lines = (element: Element, indent: string): string[] => {
    const own = `${indent}${describe(element)}`;
    if (OPAQUE.has(element.localName)) return [own];
    const blocks: { text: string; count: number }[] = [];
    for (const child of element.children) {
      const text = lines(child, `${indent}  `).join("\n");
      const last = blocks.at(-1);
      if (last?.text === text) last.count += 1;
      else blocks.push({ text, count: 1 });
    }
    const children = blocks.map(({ text, count }) =>
      count > 1 ? `${indent}  ${count} times:\n${text}` : text,
    );
    return [own, ...children];
  };

  const route = `page ${linkShape(pageUrl, pageUrl)}`;
  return [route, ...lines(page.head, ""), ...lines(page.body, "")].join("\n");
}
