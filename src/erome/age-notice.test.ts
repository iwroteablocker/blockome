// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { onAgeNoticeCleared } from "./age-notice";

const notice = () => document.querySelector("#disclaimer") as HTMLElement;
/** happy-dom hands an observer its records in a later task, so the tests wait for one of theirs. */
const settle = () => vi.advanceTimersByTimeAsync(1);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<div id="disclaimer"></div><main></main>`;
  // happy-dom lays nothing out, so a box is whatever `display` leaves.
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    const isLaidOut = getComputedStyle(this as HTMLElement).display !== "none";
    return (isLaidOut ? [{}] : []) as unknown as DOMRectList;
  });
  return () => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  };
});

it.each([
  ["removed", () => notice().remove()],
  ["hidden", () => notice().style.setProperty("display", "none")],
])("calls back once when the notice is %s, and not before", async (_name, clear) => {
  const onCleared = vi.fn();
  onAgeNoticeCleared(document, onCleared);
  document.querySelector("main")?.append("an advert");
  await settle();
  expect(onCleared).not.toHaveBeenCalled();
  clear();
  await settle();
  document.body.append("more");
  await settle();
  expect(onCleared).toHaveBeenCalledOnce();
});

it("calls back at once when the notice went before anyone watched", () => {
  notice().remove();
  const onCleared = vi.fn();
  onAgeNoticeCleared(document, onCleared);
  expect(onCleared).toHaveBeenCalledOnce();
});

it("stays silent once stopped", async () => {
  const onCleared = vi.fn();
  onAgeNoticeCleared(document, onCleared)();
  notice().remove();
  await settle();
  expect(onCleared).not.toHaveBeenCalled();
});
