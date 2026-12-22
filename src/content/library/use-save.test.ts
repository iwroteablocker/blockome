// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundRequest, SaveOutcome } from "../../platform/messages";
import type { AlbumView } from "../album-view";
import type { Shell } from "../shell";
import { useSave } from "./use-save";

const COLLECTION = { id: "erome-c101", name: "Collection one" };
const OUTCOME: SaveOutcome = {
  kind: "ok",
  isConfirmed: true,
  dialog: null,
  isSavedOnDevice: false,
  inverse: null,
};

const view = {
  card: { id: "mk000001", title: "Album 001", creator: "creator-02", videos: 1, images: 0 },
  facts: {},
} as unknown as AlbumView;
const notify = vi.fn();
const shell = { labels: { collection: (name: string) => name }, notify } as unknown as Shell;

/** Answers for the toggles under way, oldest first. */
let answers: (() => void)[];
let sending: readonly string[];
let toggle: (collection: typeof COLLECTION, saved: boolean) => void;

function Probe() {
  ({ sending, toggle } = useSave(shell, view));
  return null;
}

async function sendMessage(request: BackgroundRequest) {
  if (request.type !== "bo:saveToggle") return { ok: true, value: { kind: "ok" } };
  await new Promise<void>((resolve) => answers.push(resolve));
  return { ok: true, value: OUTCOME };
}

const answerOldest = () =>
  act(async () => {
    answers.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("browser", { runtime: { sendMessage } });
  answers = [];
  notify.mockClear();
  await act(() => render(h(Probe, {}), document.body));
});

afterEach(() => {
  render(null, document.body);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a collection tapped again before the first answer", () => {
  it("stays syncing until the last answer, and reports only that one", async () => {
    await act(() => toggle(COLLECTION, false));
    await act(() => toggle(COLLECTION, true));
    await answerOldest();
    expect(sending).toEqual([COLLECTION.id]);
    expect(notify).not.toHaveBeenCalled();
    await answerOldest();
    expect(sending).toEqual([]);
    expect(notify.mock.calls.map(([text]) => text)).toEqual(["Saved to Collection one"]);
  });
});
