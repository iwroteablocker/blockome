import { describe, expect, it } from "vitest";
import type { AlbumMedia, AlbumPage } from "../../erome/album-page";
import type { AlbumCard } from "../../erome/list-page";
import type { AlbumLoad } from "../use-album";
import { formatTime, seekTo } from "./playback";
import { cardOf, hasClipsAndPhotos, slideOf, slidesFor } from "./slides";

const item = (kind: AlbumMedia["kind"], name: string): AlbumMedia => ({
  kind,
  url: `https://cdn.invalid/${name}`,
  poster: kind === "clip" ? `https://cdn.invalid/${name}.jpg` : null,
  shape: null,
});
const pageOf = (...media: AlbumMedia[]): AlbumPage => ({
  id: "a1",
  title: "Album 001",
  creator: { name: "creator-03", avatar: null },
  tags: [],
  media,
  reposters: [],
  comments: [],
});
const ready = (...media: AlbumMedia[]): AlbumLoad => ({
  status: "ready",
  album: pageOf(...media),
});
const next: AlbumCard = {
  id: "a2",
  title: "Album 002",
  creator: "creator-04",
  avatar: null,
  cover: "https://cdn.invalid/list.jpg",
  videos: 1,
  images: 0,
};

const [clip, photo, other] = [item("clip", "1"), item("photo", "2"), item("clip", "3")];
const shown = (load: AlbumLoad, following: AlbumCard | null, withPhotos: boolean) =>
  slidesFor(load, { previous: null, following }, withPhotos).map((slide) =>
    slide.kind === "media" ? slide.item : slide.kind,
  );

describe("slides", () => {
  it.each([
    ["only clips without photos", ready(clip, photo, other), false, [clip, other]],
    ["everything in page order with them", ready(clip, photo, other), true, [clip, photo, other]],
    ["the photos of an album that has no clip", ready(photo), false, [photo]],
    ["nothing but the end of an empty album", ready(), false, []],
  ])("are %s", (_name, load, withPhotos, media) => {
    expect(shown(load, null, withPhotos)).toEqual([...media, "end"]);
    expect(shown(load, next, withPhotos)).toEqual([...media, "next"]);
  });

  it("wait or explain without offering the next album, so a failure never skips on", () => {
    expect(shown({ status: "loading" }, next, false)).toEqual(["loading"]);
    expect(shown({ status: "failed", reason: "interstitial" }, next, false)).toEqual(["failed"]);
  });

  it("lead past an album Erome has removed, if there is anything after it", () => {
    const gone: AlbumLoad = { status: "failed", reason: "gone" };
    expect(shown(gone, next, false)).toEqual(["failed", "next"]);
    expect(shown(gone, null, false)).toEqual(["failed"]);
  });

  it.each([
    ["a shown item", 2, 2],
    ["a hidden photo between two clips, to the later one", 1, 2],
    ["a hidden photo after the last clip, to that clip", 4, 2],
  ])("finds %s", (_name, id, found) => {
    const load = ready(clip, photo, other, photo, photo);
    const slides = slidesFor(load, { previous: next, following: next }, false);
    expect(slides[slideOf(slides, id)]).toMatchObject({ kind: "media", id: found });
  });

  it("finds no place while there is no media", () => {
    const slides = slidesFor({ status: "loading" }, { previous: next, following: null }, false);
    expect(slideOf(slides, 0)).toBe(-1);
  });

  it.each([
    [[clip, photo], true],
    [[clip, other], false],
    [[photo], false],
    [[], false],
  ])("offers to show or hide photos only beside clips (%#)", (media, offers) => {
    expect(hasClipsAndPhotos(media)).toBe(offers);
  });

  it("put the album before first in every state, so the slide on screen keeps its place", () => {
    const states: AlbumLoad[] = [
      { status: "loading" },
      { status: "failed", reason: "network" },
      ready(clip),
    ];
    for (const load of states) {
      const [first, own] = slidesFor(load, { previous: next, following: null }, false);
      expect(first).toEqual({ kind: "previous", card: next });
      expect(own?.kind).toBe(load.status === "ready" ? "media" : load.status);
    }
  });
});

describe("an album page as a card", () => {
  it("counts its media and prefers the picture the list showed", () => {
    const page = pageOf(photo, clip, other);
    expect(cardOf(page, null)).toMatchObject({
      creator: "creator-03",
      videos: 2,
      images: 1,
      cover: clip.poster,
    });
    expect(cardOf(page, next).cover).toBe(next.cover);
  });

  it("falls back to the list for a creator the page does not link", () => {
    expect(cardOf({ ...pageOf(clip), creator: null }, next).creator).toBe("creator-04");
  });
});

it.each([
  ["inside the clip", 10, 4, 4],
  ["before its start", 10, -3, 0],
  ["past its end", 10, 60, 9.9],
  ["in a clip shorter than the gap kept at the end", 0.05, 1, 0],
  ["to no number at all", 10, NaN, 2],
  ["before its length is known", NaN, 5, 2],
])("seeks %s", (_name, duration, seconds, expected) => {
  const video = { duration, currentTime: 2 } as HTMLVideoElement;
  seekTo(video, seconds);
  expect(video.currentTime).toBeCloseTo(expected, 5);
});

it.each([
  [0, "0:00"],
  [9.9, "0:09"],
  [75, "1:15"],
  [3725, "62:05"],
])("reads %d seconds as %s", (seconds, text) => {
  expect(formatTime(seconds)).toBe(text);
});
