// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundRequest, ImportResult } from "../../platform/messages";
import type { Shell } from "../shell";
import { ImportSheet } from "./ImportSheet";

let tabs: number;
let fresh: number;
let sent: BackgroundRequest[];
const notify = vi.fn();
const shell = {
  state: {},
  albumId: null,
  notify,
  openSheet: () => {},
  closeSheet: () => {},
} as unknown as Shell;
const root = () => document.body;

/** Answers Scan and Paste the way the background does, over `tabs` open tabs. */
async function sendMessage(request: BackgroundRequest) {
  sent.push(request);
  if (request.type !== "bo:scan" && request.type !== "bo:paste") return { ok: true, value: null };
  const value: ImportResult = {
    counts: { addedAlbums: fresh, addedProfiles: 0, skippedDuplicates: 0, ignoredLines: 0 },
    inverse: null,
    tabs,
    closedTabs: !request.preview && request.closeTabs ? tabs : 0,
  };
  return { ok: true, value };
}

const button = (name: RegExp) =>
  [...root().querySelectorAll("button")].find((entry) => name.test(entry.textContent ?? ""));
const chip = () => button(/matching open tab/);
/** Lets the preview's delay and every answer pass. */
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
async function press(name: RegExp) {
  await act(() => button(name)?.click());
  await settle();
}
const closeTabs = () =>
  sent.map((request) => "closeTabs" in request && [request.preview, request.closeTabs]);

async function paste(text: string) {
  const field = root().querySelector("textarea") as HTMLTextAreaElement;
  await act(() => {
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

async function scan() {
  await press(/Scan open Erome tabs/);
  await settle();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("browser", { runtime: { sendMessage } });
  tabs = 3;
  fresh = 2;
  sent = [];
  notify.mockClear();
  await act(() => render(h(ImportSheet, { shell }), root()));
});

afterEach(() => {
  render(null, root());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  ["Scan", scan],
  ["Paste", () => paste("erome.com/a/mk000001")],
])("%s with open tabs", (_name, choose) => {
  it("closes them unless switched off, and only once submitted", async () => {
    await choose();
    expect(chip()?.textContent).toContain("Close 3 matching open tabs");
    expect(chip()?.getAttribute("aria-pressed")).toBe("true");
    expect(closeTabs()).toEqual([[true, false]]);
    await press(/Add 2 to Next Up/);
    expect(closeTabs()).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(notify.mock.calls[0]?.[0]).toBe("2 albums added to Next Up, 3 tabs closed");
  });

  it("keeps them open when the user says so", async () => {
    await choose();
    await press(/matching open tab/);
    expect(chip()?.getAttribute("aria-pressed")).toBe("false");
    await press(/Add 2 to Next Up/);
    expect(closeTabs().at(-1)).toEqual([false, false]);
  });

  it("offers only the closing when nothing is new", async () => {
    fresh = 0;
    await choose();
    await press(/Close these tabs/);
    expect(closeTabs().at(-1)).toEqual([false, true]);
  });

  it("says nothing about tabs when none is open", async () => {
    tabs = 0;
    await choose();
    expect(chip()).toBeUndefined();
    await press(/Add 2 to Next Up/);
    expect(closeTabs().at(-1)).toEqual([false, false]);
  });
});
