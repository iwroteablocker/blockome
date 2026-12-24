/**
 * Dev builds only: a request and its answer as shapes. Keeps method, path shape, field names,
 * status, JSON keys, booleans and types; never a value, an id or a name.
 */

import { elementLines } from "./capture";
import { forbidPrivate } from "./redact";
import type { Redactor } from "./redact";
import type { Observed, SentBody } from "./record";

const MAX_DEPTH = 6;
const MAX_KEYS = 40;
const MARKUP = /^\s*</;
const DOCUMENT = /^\s*<(!doctype|html)/i;

type Shaper = { redactor: Redactor; pageUrl: string };

/** Markup inside an answer, such as a button Erome swaps in, shows the classes of a new state. */
function markupShape(markup: string, { redactor, pageUrl }: Shaper): string {
  const page = new DOMParser().parseFromString(markup, "text/html");
  forbidPrivate(redactor, page, pageUrl);
  return [...page.body.children]
    .flatMap((child) => elementLines(child, "  ", pageUrl, redactor))
    .join("\n");
}

/** `nested` collects the structure of markup found in string values. */
function jsonShape(value: unknown, shaper: Shaper, nested: string[], depth = 0): string {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "string" && MARKUP.test(value)) {
    nested.push(markupShape(value, shaper));
    return '"html"';
  }
  if (typeof value !== "object") return `"${typeof value}"`;
  if (depth >= MAX_DEPTH) return '"deeper"';
  if (Array.isArray(value)) {
    return value.length ? `[${jsonShape(value[0], shaper, nested, depth + 1)}]` : "[]";
  }
  const entries = Object.entries(value).map(
    ([key, item]) =>
      `"${shaper.redactor.words(key)}":${jsonShape(item, shaper, nested, depth + 1)}`,
  );
  // Keys that are ids collapse to one shape, so a long map stays one line.
  return `{${[...new Set(entries)].slice(0, MAX_KEYS).join(",")}}`;
}

function parseJson(text: string): { value: unknown } | null {
  if (!/^\s*[[{]/.test(text)) return null;
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

/** An answer's shape. A whole page is only named: its structure is captured on purpose. */
export function answerShape(text: string, pageUrl: string, redactor: Redactor): string {
  const shaper = { redactor, pageUrl };
  if (text.trim() === "") return "empty";
  const json = parseJson(text);
  if (json) {
    const nested: string[] = [];
    return [jsonShape(json.value, shaper, nested), ...nested].join("\n");
  }
  if (DOCUMENT.test(text)) return "html page";
  return MARKUP.test(text) ? `html\n${markupShape(text, shaper)}` : "text";
}

const braces = (names: string[], redactor: Redactor) =>
  `body{${[...new Set(names.map(redactor.words))].join(", ")}}`;

function bodyShape(body: SentBody, pageUrl: string, redactor: Redactor): string {
  if (body === null || body === "") return "";
  if (typeof body !== "string") {
    return "names" in body ? braces(body.names, redactor) : "body<binary>";
  }
  const json = parseJson(body);
  if (json) return `body json ${jsonShape(json.value, { redactor, pageUrl }, [])}`;
  if (!/^[^=&\s<]+=/.test(body)) return "body<text>";
  const names: string[] = [];
  new URLSearchParams(body).forEach((_value, name) => names.push(name));
  return braces(names, redactor);
}

/** Method, path shape and field names of something sent, or about to be. */
export function callShape(call: Omit<Observed, "answer">, pageUrl: string, redactor: Redactor) {
  const sent = [redactor.words(call.method), redactor.link(call.url, pageUrl)];
  const shape = bodyShape(call.body, pageUrl, redactor);
  if (shape) sent.push(shape);
  return sent.join(" ");
}

/** For example `POST /a/<8 letters+digits>/like body{album_id} -> 200 {"status":"string"}`. */
export function requestLine(observed: Observed, pageUrl: string, redactor: Redactor): string {
  const { answer } = observed;
  const got = answer
    ? `${answer.status} ${answerShape(answer.text, pageUrl, redactor)}`
    : "(form submitted, answer not seen)";
  return `request: ${callShape(observed, pageUrl, redactor)} -> ${got}`;
}
