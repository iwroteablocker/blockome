/** The account pass: a fixed list of GETs, and nothing after Erome asks it to wait. */

import { Window } from "happy-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRedactor } from "./redact";
import { sweepAccount } from "./sweep";

const SITE = "https://www.erome.com";
const ALBUM_PAGE = `<h1 class="album-title-page">T</h1>
<nav><a href="/user/logout">Log out</a><a href="/user/delete">Delete</a><a href="/logout">Bye</a></nav>
<div class="user-profile"><a href="/maker">maker</a></div><a class="album-repost" data-id="7000001">Repost</a>`;
const COLLECTIONS = `<a href="/c/c1?order=new">sorted</a><a href="/c/c1">one</a><a href="/c/c2">two</a>`;
const WAIT_PAGE =
  "<!doctype html><html><head><title>Please wait a few moments</title></head></html>";

type Answers = Record<string, () => Response>;

beforeAll(() => vi.stubGlobal("DOMParser", new Window().DOMParser));

async function run(answers: Answers = {}, live = ALBUM_PAGE, pageUrl = `${SITE}/a/Ab1`) {
  const asked: string[] = [];
  const entries: string[] = [];
  let pauses = 0;
  const outcome = await sweepAccount(
    new new Window().DOMParser().parseFromString(live, "text/html") as unknown as Document,
    pageUrl,
    {
      fetch: async (url, init) => {
        const { pathname, search } = new URL(String(url));
        const path = `${pathname}${search}`;
        asked.push(`${init?.method} ${path}`);
        if (answers[path]) return answers[path]();
        if (path === "/user/collections") return new Response(COLLECTIONS);
        return new Response(path === "/a/Ab1" ? ALBUM_PAGE : "<p></p>");
      },
      pause: async () => void (pauses += 1),
      redactor: createRedactor(),
      learn: async () => {},
      record: async (entry) => void entries.push(entry),
      onProgress: () => {},
    },
  );
  return { outcome, asked, entries, pauses };
}

describe("the account pass", () => {
  it("reads the fixed list with GETs, pausing between them, and follows no menu link", async () => {
    const { outcome, asked, pauses } = await run();
    expect(outcome).toBe("Done");
    expect(asked).toEqual(
      [
        "/a/Ab1",
        "/collections/modal/save/Ab1",
        "/collections/modal/create/Ab1",
        "/collections/modal/unsave/Ab1",
        "/album/repost/7000001",
        "/user/collections",
        "/c/c1",
        "/c/c1?page=2",
        "/user/liked",
        "/user/saved",
        "/user/feed",
        "/maker",
      ].map((path) => `GET ${path}`),
    );
    expect(pauses).toBe(asked.length - 1);
  });

  it("reads a follow list only at a known address a page links to", async () => {
    const menu = `<a href="/user/following/">Following</a><a href="/user/following-off">no</a>`;
    const { asked } = await run({}, `${ALBUM_PAGE}${menu}`);
    expect(asked).toContain("GET /user/following");
    expect(asked).not.toContain("GET /user/following-off");
  });

  it.each([
    ["the wait page", () => new Response(WAIT_PAGE), "Stopped: Erome showed its wait page."],
    ["too many requests", () => new Response("", { status: 429 }), "Stopped: Erome answered 429."],
  ])("asks for nothing more after %s", async (_name, answer, stopped) => {
    const { outcome, asked } = await run({ "/user/collections": answer });
    expect(outcome).toBe(stopped);
    expect(asked.at(-1)).toBe("GET /user/collections");
  });

  it("stops when Erome says nobody is logged in", async () => {
    const answer = () => new Response('{"message":"Unauthenticated."}', { status: 401 });
    const { outcome, asked } = await run({ "/collections/modal/save/Ab1": answer });
    expect(outcome).toBe("Stopped: Erome says you are logged out.");
    expect(asked).toHaveLength(2);
  });

  it("goes on after a request that fails, naming only the kind of fault", async () => {
    const { outcome, entries } = await run({
      "/user/liked": () => {
        throw new TypeError("secret address");
      },
    });
    expect(outcome).toBe("Done");
    expect(entries.join("\n")).toContain("GET /user/liked -> failed: TypeError");
    expect(entries.join("\n")).not.toContain("secret");
  });

  it("asks for nothing from any page but an album", async () => {
    const { outcome, asked } = await run({}, ALBUM_PAGE, `${SITE}/explore`);
    expect(outcome).toBe("Open an album first.");
    expect(asked).toEqual([]);
  });
});
