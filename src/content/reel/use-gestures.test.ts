// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOUBLE_TAP_MS, REEL_HOLD_MS, SEEK_BURST_MS, TAP_SEEK_S } from "../../config/tunables";
import { useGestures } from "./use-gestures";
import type { StageListeners } from "./use-gestures";

const WIDTH = 390;
const LEFT = 60;
const RIGHT = 330;
/** How long a finger rests on the glass in an ordinary tap. */
const TOUCH_MS = 60;

const onTap = vi.fn<() => void>();
const onSeek = vi.fn<(seconds: number) => void>();
const onHold = vi.fn<(isHeld: boolean) => void>();
let stage: StageListeners;

function Probe() {
  stage = useGestures({ onTap, onSeek, onHold });
  return null;
}

const at = (x: number, y = 300) =>
  ({
    button: 0,
    clientX: x,
    clientY: y,
    target: { closest: () => null },
    currentTarget: { getBoundingClientRect: () => ({ left: 0, width: WIDTH }) },
  }) as unknown as PointerEvent;

const down = (x: number) => stage.onPointerDown(at(x));
/** As a touch ends: up, and then the pointer leaves. */
const up = (x: number) => {
  stage.onPointerUp(at(x));
  stage.onPointerLeave();
};
const wait = (ms: number) => vi.advanceTimersByTime(ms);
const tap = (x: number, rest = TOUCH_MS) => {
  down(x);
  wait(rest);
  up(x);
};
const doubleTap = (first: number, second = first) => {
  tap(first);
  wait(100);
  tap(second);
};

beforeEach(async () => {
  vi.useFakeTimers();
  await act(() => render(h(Probe, null), document.body));
});

afterEach(() => {
  render(null, document.body);
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("one tap", () => {
  it.each([LEFT, WIDTH / 2, RIGHT])("pauses at x=%d once no second tap came", (x) => {
    tap(x);
    wait(DOUBLE_TAP_MS - 1);
    expect(onTap).not.toHaveBeenCalled();
    wait(1);
    expect(onTap).toHaveBeenCalledOnce();
    expect(onSeek).not.toHaveBeenCalled();
  });
});

describe("a double tap", () => {
  it("seeks when the second finger comes down late, however late it lifts", () => {
    tap(RIGHT);
    wait(DOUBLE_TAP_MS - 10);
    tap(RIGHT, 150);
    wait(2 * DOUBLE_TAP_MS);
    expect(onSeek.mock.calls).toEqual([[TAP_SEEK_S]]);
    expect(onTap).not.toHaveBeenCalled();
  });

  it.each([
    ["just left of the middle", [WIDTH / 2 - 2, WIDTH / 2 - 2], -TAP_SEEK_S],
    ["just right of the middle", [WIDTH / 2 + 2, WIDTH / 2 + 2], TAP_SEEK_S],
    ["across the middle", [WIDTH / 2 - 2, WIDTH / 2 + 2], TAP_SEEK_S],
  ] as const)("seeks %s and never pauses", (_name, [first, second], seconds) => {
    doubleTap(first, second);
    wait(2 * DOUBLE_TAP_MS);
    expect(onSeek.mock.calls).toEqual([[seconds]]);
    expect(onTap).not.toHaveBeenCalled();
  });

  it("is two pauses when the second tap comes after the window", () => {
    tap(RIGHT);
    wait(DOUBLE_TAP_MS);
    tap(RIGHT);
    wait(DOUBLE_TAP_MS);
    expect(onTap).toHaveBeenCalledTimes(2);
    expect(onSeek).not.toHaveBeenCalled();
  });
});

describe("tapping on after a double tap", () => {
  it("seeks on every tap on that side and never pauses", () => {
    doubleTap(RIGHT);
    for (let extra = 0; extra < 3; extra += 1) {
      wait(SEEK_BURST_MS - 10);
      tap(RIGHT);
    }
    wait(2 * SEEK_BURST_MS);
    expect(onSeek.mock.calls).toEqual(Array(4).fill([TAP_SEEK_S]));
    expect(onTap).not.toHaveBeenCalled();
  });

  it("pauses on a tap again once the run is over", () => {
    doubleTap(LEFT);
    wait(SEEK_BURST_MS);
    tap(LEFT);
    wait(DOUBLE_TAP_MS);
    expect(onSeek.mock.calls).toEqual([[-TAP_SEEK_S]]);
    expect(onTap).toHaveBeenCalledOnce();
  });

  it("does nothing with one stray tap on the other side", () => {
    doubleTap(RIGHT);
    wait(100);
    tap(LEFT);
    wait(2 * SEEK_BURST_MS);
    expect(onSeek.mock.calls).toEqual([[TAP_SEEK_S]]);
    expect(onTap).not.toHaveBeenCalled();
  });

  it("turns round on a double tap on the other side", () => {
    doubleTap(RIGHT);
    wait(100);
    doubleTap(LEFT);
    wait(100);
    tap(LEFT);
    expect(onSeek.mock.calls).toEqual([[TAP_SEEK_S], [-TAP_SEEK_S], [-TAP_SEEK_S]]);
    expect(onTap).not.toHaveBeenCalled();
  });
});

describe("a finger held or moved", () => {
  it("plays at double speed while held, and neither pauses nor seeks", () => {
    down(RIGHT);
    wait(REEL_HOLD_MS);
    expect(onHold.mock.calls).toEqual([[true]]);
    up(RIGHT);
    wait(DOUBLE_TAP_MS);
    expect(onHold.mock.calls).toEqual([[true], [false]]);
    expect(onTap).not.toHaveBeenCalled();
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("drops the tap before a hold, so that the held clip keeps playing", () => {
    tap(RIGHT);
    wait(100);
    down(RIGHT);
    wait(REEL_HOLD_MS);
    up(RIGHT);
    wait(DOUBLE_TAP_MS);
    expect(onHold.mock.calls).toEqual([[true], [false]]);
    expect(onTap).not.toHaveBeenCalled();
  });

  it("is a swipe once it moves past the slop", () => {
    down(RIGHT);
    stage.onPointerMove(at(RIGHT, 200));
    up(RIGHT);
    wait(2 * REEL_HOLD_MS);
    expect(onTap).not.toHaveBeenCalled();
    expect(onHold).not.toHaveBeenCalled();
  });
});
