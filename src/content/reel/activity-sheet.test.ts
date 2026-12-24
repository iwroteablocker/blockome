// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import type { StorageState } from "../../domain/ops";
import type { AlbumPage, Comment } from "../../erome/album-page";
import { buildAlbumViews } from "../album-view";
import type { AlbumView } from "../album-view";
import { labelsFor } from "../labels";
import type { Shell } from "../shell";
import { ActivitySheet } from "./ActivitySheet";
import { cardOf } from "./slides";

const author = { name: "creator-07", avatar: null };
const comments: Comment[] = [
  { id: "comment_1", author, text: "harbor lights\nstay on" },
  { id: "comment_2", author: null, text: "unsigned words" },
  { id: "comment_3", author, text: "meadow again" },
];
const album: AlbumPage = {
  id: "a1",
  title: "Album 001",
  creator: null,
  tags: [],
  media: [],
  reposters: [],
  comments,
};

async function open(state: StorageState, shown = album) {
  const shell = {
    state,
    labels: labelsFor(state),
    albumId: shown.id,
    closeSheet: () => {},
  } as unknown as Shell;
  const view = buildAlbumViews([cardOf(shown, null)], state, 0)[0] as AlbumView;
  await act(() => render(h(ActivitySheet, { shell, album: shown, view, tags: [] }), document.body));
}
const texts = () =>
  [...document.querySelectorAll(".bo-comment-text")].map((element) => element.textContent);
const names = () => [...document.querySelectorAll(".bo-comment b")].map((name) => name.textContent);

afterEach(() => render(null, document.body));

describe("the comments of the Activity sheet", () => {
  it("show what each one says, under its author as often as they wrote", async () => {
    await open({ "bo:dev": { censored: false } });
    expect(texts()).toEqual(comments.map(({ text }) => text));
    expect(names()).toEqual(["creator-07", "creator-07"]);
    expect(document.querySelector(".bo-comment-unsigned")).not.toBeNull();
    expect(document.querySelectorAll('[aria-label="Queue creator-07 in Next Up"]')).toHaveLength(2);
  });

  it("show filler of the same shape while censored, and none of the words", async () => {
    await open({});
    expect(texts()).toEqual(["lorem ipsum\ndolor sit", "lorem ipsum", "lorem ipsum"]);
    expect(document.body.innerHTML).not.toMatch(/harbor|unsigned words|meadow|creator-07/);
  });

  it("say so where there are none", async () => {
    await open({}, { ...album, comments: [] });
    expect(document.body.textContent).toContain("No comments on this album.");
  });
});
