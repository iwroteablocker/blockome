/**
 * Dev builds only: what the visitor presses and which dialogs come up. Erome confirms some actions
 * inside a dialog, with a link or a form that no script request shows.
 */

import { describeElement, elementLines, PLAYER_CHROME } from "./capture";
import { formCall } from "./record";
import type { Redactor } from "./redact";
import { callShape } from "./shapes";

/** What a press can act on; inside a dialog anything pressed counts. */
const CONTROL = "a, button, input[type=submit], input[type=button], [data-id], [data-toggle]";
const DIALOG = ".modal, [role=dialog]";
/** Long enough for a dialog to fill; a throttle, since a playing video never stops mutating. */
const LOOK_AFTER_MS = 500;

/** Takes a way to build an entry, called once it can be redacted; an empty one is dropped. */
type Store = (entry: () => string) => void;

/** The pressed control, and the form it belongs to. */
export function clickLine(target: Element, pageUrl: string, redactor: Redactor): string {
  const dialog = target.closest(DIALOG);
  const control = target.closest(CONTROL) ?? (dialog ? target : null);
  if (!control) return "";
  const where = dialog ? "click in dialog" : "click";
  const line = `${where}: ${describeElement(control, pageUrl, redactor)}`;
  const form = control.closest("form");
  return form ? `${line}\n  in form: ${callShape(formCall(form), pageUrl, redactor)}` : line;
}

export function watchInteractions(store: Store, redactor: Redactor): void {
  // Seen on the way down, so that a page handler cannot keep the press to itself.
  window.addEventListener(
    "click",
    ({ target }) => {
      // block-ome's own surfaces show up here as their host element.
      if (!(target instanceof Element) || target.localName.startsWith("block-ome")) return;
      store(() => clickLine(target, location.href, redactor));
    },
    true,
  );

  const seen = new Set<string>();
  let timer: number | null = null;
  const look = () => {
    timer = null;
    for (const dialog of document.querySelectorAll(DIALOG)) {
      const { width, height } = dialog.getBoundingClientRect();
      // Video.js marks its own menus as dialogs.
      if (!width || !height || dialog.matches(PLAYER_CHROME)) continue;
      store(() => {
        const text = elementLines(dialog, "  ", location.href, redactor).join("\n");
        if (seen.has(text)) return "";
        seen.add(text);
        return `dialog on screen:\n${text}`;
      });
    }
  };
  new MutationObserver(() => {
    timer ??= window.setTimeout(look, LOOK_AFTER_MS);
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributeFilter: ["class", "style"],
  });
}
