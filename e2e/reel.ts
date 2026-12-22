/** Steps and measurements shared by the specs that drive the reel. */

import type { Locator, Page } from "playwright-core";

export type Box = { left: number; right: number; top: number; bottom: number };

export type ReelState = {
  isLandscape: boolean;
  /** `file` of each mounted clip in slide order, with what the browser says it is doing. */
  clips: { file: string; isPaused: boolean; at: number; isMuted: boolean; rate: number }[];
  counter: string;
};

export const reel = (page: Page): Locator => page.locator(".bo-reel");
export const button = (page: Page, name: string | RegExp): Locator =>
  page.getByRole("button", { name });

/**
 * Waits until the window has stopped changing size. Firefox takes a moment to go fullscreen, and
 * a click sent meanwhile lands on the browser, which then leaves fullscreen and so the reel.
 */
export const fullscreenSettled = (page: Page): Promise<void> =>
  page.evaluate(
    (quietMs) =>
      new Promise<void>((resolve) => {
        let timer = setTimeout(resolve, quietMs);
        addEventListener("resize", () => {
          clearTimeout(timer);
          timer = setTimeout(resolve, quietMs);
        });
      }),
    400,
  );

export const readReel = (page: Page): Promise<ReelState> =>
  reel(page).evaluate((element) => ({
    isLandscape: element.classList.contains("is-landscape"),
    counter: element.querySelector(".bo-clip-line b")?.textContent ?? "",
    clips: [...element.querySelectorAll("video")].map((video) => ({
      file:
        new URL(video.currentSrc || video.src || "about:blank").pathname.split("/").at(-1) ?? "",
      isPaused: video.paused,
      at: video.currentTime,
      isMuted: video.muted,
      rate: video.playbackRate,
    })),
  }));

export const counter = async (page: Page): Promise<string> => (await readReel(page)).counter;

/** The one clip that is playing, or none. */
export const playing = async (page: Page): Promise<string[]> =>
  (await readReel(page)).clips.filter((clip) => !clip.isPaused).map((clip) => clip.file);

/** Where the picture itself is drawn inside the video element on screen, bars left out. */
export const pictureBox = (page: Page): Promise<Box & { fit: string }> =>
  reel(page).evaluate((element) => {
    const middle = innerHeight / 2;
    const video = [...element.querySelectorAll("video")].find((candidate) => {
      const { top, bottom } = (candidate.closest(".bo-slide") as Element).getBoundingClientRect();
      return top <= middle && bottom > middle;
    });
    if (!video) throw new Error("no clip on screen");
    const box = video.getBoundingClientRect();
    const fit = getComputedStyle(video).objectFit;
    const scales = [box.width / video.videoWidth, box.height / video.videoHeight] as const;
    const scale = fit === "contain" ? Math.min(...scales) : Math.max(...scales);
    const width = Math.min(box.width, video.videoWidth * scale);
    const height = Math.min(box.height, video.videoHeight * scale);
    const left = box.left + (box.width - width) / 2;
    const top = box.top + (box.height - height) / 2;
    return { fit, left, top, right: left + width, bottom: top + height };
  });

/** Boxes of the visible controls, by selector. */
export const controlBoxes = (page: Page): Promise<Record<string, Box>> =>
  reel(page).evaluate((element) => {
    const names = [
      ".bo-reel-top > div:first-child",
      ".bo-reel-top > div:last-child",
      ".bo-rail",
      ".bo-caption",
      ".bo-clip-line",
      ".bo-scrubber",
    ];
    const boxes: Record<string, Box> = {};
    for (const name of names) {
      const control = element.querySelector(name);
      if (!control || getComputedStyle(control).display === "none") continue;
      const { left, right, top, bottom } = control.getBoundingClientRect();
      boxes[name] = { left, right, top, bottom };
    }
    return boxes;
  });

export const doTouch = (one: Box, other: Box): boolean =>
  one.left < other.right - 0.5 &&
  other.left < one.right - 0.5 &&
  one.top < other.bottom - 0.5 &&
  other.top < one.bottom - 0.5;
