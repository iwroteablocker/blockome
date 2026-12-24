// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundRequest } from "../../platform/messages";
import type { Shell } from "../shell";
import type { AlbumLoad } from "../use-album";
import { useQueueOutcome } from "./use-queue-outcome";

const shell = { albumId: "a1", isFromQueue: true } as unknown as Shell;
const load: AlbumLoad = { status: "failed", reason: "gone" };
let sent: BackgroundRequest[];
const onLeftQueue = vi.fn();

function Probe({ hasLeftQueue }: { hasLeftQueue: boolean }) {
  useQueueOutcome({
    shell,
    load,
    clip: 0,
    item: null,
    video: null,
    hasLeftQueue,
    onLeftQueue,
  });
  return null;
}

const play = (hasLeftQueue: boolean) =>
  act(() => render(h(Probe, { hasLeftQueue }), document.body));

beforeEach(() => {
  sent = [];
  onLeftQueue.mockClear();
  const sendMessage = async (request: BackgroundRequest) => {
    sent.push(request);
    return { ok: true, value: null };
  };
  vi.stubGlobal("browser", { runtime: { sendMessage } });
});

afterEach(() => {
  render(null, document.body);
  vi.unstubAllGlobals();
});

describe("an album played from Next Up", () => {
  it("leaves the queue on its first play, and says so", async () => {
    await play(false);
    expect(sent).toMatchObject([{ op: { type: "queueLeave", albums: ["a1"] } }]);
    expect(onLeftQueue).toHaveBeenCalledOnce();
  });

  it("is not taken off again when the reel comes back to it", async () => {
    await play(true);
    expect(sent).toEqual([]);
    expect(onLeftQueue).not.toHaveBeenCalled();
  });
});
