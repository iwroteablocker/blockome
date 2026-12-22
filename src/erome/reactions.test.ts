import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createReactionsClient, parseReactions } from "./reactions";

const page = (html: string) => new DOMParser().parseFromString(html, "text/html");

beforeEach(() => vi.stubGlobal("DOMParser", new Window().DOMParser));
afterEach(() => vi.unstubAllGlobals());

const buttons = (like: string, repost: string) =>
  `<a class="album-like ${like}">x</a><a class="album-repost ${repost}">y</a>`;

it("reads both reactions, and neither for a guest or an unknown page", () => {
  expect(parseReactions(page(buttons("active", "")))).toEqual({ like: true, repost: false });
  const guest = `<a class="album-like" data-target="#needAccount"></a><a class="album-repost"></a>`;
  expect(parseReactions(page(guest))).toBeNull();
  expect(parseReactions(page("<h1>Album</h1>"))).toBeNull();
});

it("sends nothing to a page that lacks the control it knows", async () => {
  const sent: (string | undefined)[] = [];
  const client = createReactionsClient({
    fetch: async (_url, { method }) => {
      sent.push(method);
      return new Response("<h1 class='album-title-page'>Album</h1>");
    },
    baseOrigin: "https://erome.invalid",
    timeoutMs: 1000,
  });
  expect(await client.react("a1", "repost", true, "token")).toEqual({
    kind: "unreadable",
    reactions: null,
  });
  expect(sent).toEqual(["GET"]);
});
