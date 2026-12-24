/** The capture's redaction: pages, requests and answers full of secrets must print none of them. */

import { Window } from "happy-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { captureStructure } from "./capture";
import { clickLine } from "./interactions";
import { createRedactor, createVocabulary } from "./redact";
import type { Redactor } from "./redact";
import { answerShape, requestLine } from "./shapes";
import { sweepAccount } from "./sweep";

const SITE = "https://www.erome.com";
const ALBUM = `${SITE}/a/Xy12abCD`;
const TOKEN = "kL9mN2pQ7rS4tU8v";
const SECRETS =
  /zorbtastic|quillon|velvet|whisper|covert|stash|xy12|zzyyxx|kl9mn2|secret|7654321|998877|example|cdn\.invalid/i;

/** Erome's static script names a user and a title word, as a dictionary word could. */
const STATIC_JS = `var data; if (data.is_following) { x(".reposted-badge") } var zorbtastic = "velvet";`;

const PAGE = `<html><head><title>Velvet whisper</title>
<meta name="csrf-token" content="${TOKEN}">
<meta property="og:image" content="https://cdn.invalid/secret.jpg">
<link rel="stylesheet" href="/css/app.css?v=4">
<script src="/js/main.js?v=2"></script><script src="https://other.invalid/secret.js"></script>
</head><body class="logged-in zorbtastic-theme user-Quillon_77">
<nav><a href="/Quillon_77" title="Quillon">Quillon</a> <a href="/user/logout?key=${TOKEN}">Out</a>
<a href="mailto:secret@example.org">Mail</a> <a href="javascript:go('zorbtastic')">Go</a></nav>
<div class="user-profile"><a href="/zorbtastic"><img src="https://cdn.invalid/secret.jpg" alt="zorbtastic"></a></div>
<h1 class="album-title-page">Velvet whisper</h1>
<a id="save-collection-Xy12abCD" class="save-collection" data-target="#dialogModal">Save</a>
<a href="/a/Xy12abCD#comment_998877" aria-label="Covert stash">link</a>
<a href="/search?q=covert%20stash">covert stash</a>
<x-zorbtastic data-zorbtastic="Velvet whisper"></x-zorbtastic>
<div class="collection_ZzYyXxN" id="collection_ZzYyXx99" data-id="7654321" data-owner="zorbtastic"
  data-url="/a/Xy12abCD/secret" data-liked="true" style="background:url(/secret)"></div>
<form action="/c/ZzYyXx99/add-album" method="POST">
<input type="hidden" name="_token" value="${TOKEN}">
<input type="hidden" name="collections[ZzYyXx99]" value="Covert stash">
<input type="text" name="name" value="Covert stash" placeholder="zorbtastic">
<input type="checkbox" class="checkbox-collection" data-collection="ZzYyXx99" data-album="Xy12abCD" checked>
<textarea>whisper secret</textarea><select><option value="zorbtastic" selected>Velvet</option></select>
</form>
<div class="list-comment"><div id="comment_998877"><span class="comment-text">whisper secret</span></div></div>
<div class="reposted-badge">Reposted</div>
<div class="velvet"></div>
<a class="album-repost" data-id="7654321">Velvet</a>
<div class="modal"><form action="/album/repost?u=zorbtastic" method="post">
<input type="hidden" name="_token" value="${TOKEN}"><button class="repost" data-id="Xy12abCD">whisper</button>
</form></div>
<script>var secretVariable = "zorbtastic ${TOKEN}";</script>
<style>.covert-stash { color: red }</style>
</body></html>`;

const ANSWER = JSON.stringify({
  status: "success",
  msg: "Added to Covert stash by zorbtastic",
  id: 7654321,
  token: TOKEN,
  liked: true,
  is_following: false,
  owner: null,
  zorbtastic_count: 3,
  collections: { ZzYyXx99: true, Xy12abCD: true },
  albums: [{ id: "Xy12abCD", title: "Velvet whisper" }],
  html: '<a class="btn album-repost reposted-badge" data-id="Xy12abCD" title="Quillon">Velvet</a>',
});

function parse(html: string): Document {
  return new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;
}

const fetchSite = async (url: string | URL | Request) => {
  const { pathname } = new URL(String(url), SITE);
  if (pathname.endsWith(".js") || pathname.endsWith(".css")) return new Response(STATIC_JS);
  if (pathname.includes("/modal/")) return new Response(ANSWER);
  const links = `<a href="/c/ZzYyXx99">Covert stash</a><a href="/user/following">Following</a>`;
  return new Response(PAGE.replace("</nav>", `${links}</nav>`));
};

describe("redaction", () => {
  let redactor: Redactor;
  let learn: (page: Document, pageUrl: string) => Promise<void>;

  beforeAll(async () => {
    vi.stubGlobal("DOMParser", new Window().DOMParser);
    vi.stubGlobal("FormData", new Window().FormData);
    redactor = createRedactor();
    learn = createVocabulary(redactor, fetchSite);
    await learn(parse(PAGE), ALBUM);
  });

  it("keeps a page's structure and none of its secrets", () => {
    const text = captureStructure(parse(PAGE), ALBUM, redactor);
    expect(text).not.toMatch(SECRETS);
    expect(text).toContain("page /a/<8 letters+digits>");
    expect(text).toContain("a#save-collection-<8 letters+digits>.save-collection");
    expect(text).toContain("div#collection_<8 letters+digits>.collection_<7 letters>");
    expect(text).toContain("data-liked=true");
    expect(text).toContain("data-id=<7 digits>");
    expect(text).toContain("data-album=<8 letters+digits> checked :checked]");
    expect(text).toContain("form[action=/c/<8 letters+digits>/add-album method=POST]");
    expect(text).toContain("input[type=hidden name=collections[<8 letters+digits>] value]");
    // Learnt from a static file, so the same for every visitor.
    expect(text).toContain("div.reposted-badge");
  });

  it("leaves out the head's bloat and the player's own controls", () => {
    const player = `<div class="video-js"><video><source src="/v.mp4" type="video/mp4"></video>
<div class="vjs-text-track-display"></div><div class="vjs-loading-spinner"></div>
<button class="vjs-big-play-button"></button>
<div class="vjs-control-bar"><button class="vjs-play-control"></button></div>
<div class="vjs-modal-dialog" role="dialog"><select><option>White</option></select></div></div>
<div class="modal vjs-modal-dialog"></div>`;
    const text = captureStructure(parse(PAGE.replace("<nav>", `${player}<nav>`)), ALBUM, redactor);
    expect(text.split("\n").slice(1, 3)).toEqual([
      "meta[name=csrf-token content]",
      expect.stringMatching(/^body/),
    ]);
    expect(text).not.toMatch(/^ *(head|title|link)\b|og:image/m);
    expect(text).not.toMatch(/vjs-(control|play|text|loading|big)|option.*White/);
    expect(text).toMatch(/div\.video-js\n +video\n +source\[src=/);
    // Outside a player the class is the page's own business.
    expect(text).toContain("div.modal.vjs-modal-dialog");
  });

  it("describes requests and answers by shape alone", () => {
    const answer = { status: 200, text: ANSWER };
    const lines = [
      `_token=${TOKEN}&album_id=Xy12abCD&name=Hidden+stash`,
      JSON.stringify({ zorbtastic: "secret", album_id: "Xy12abCD", ids: [7654321] }),
      { names: ["_token", "collections[ZzYyXx99]", "Quillon_77"] },
      { binary: true as const },
      "whisper secret",
    ].map((body) =>
      requestLine(
        { method: "POST", url: `/a/Xy12abCD/like?by=zorbtastic`, body, answer },
        ALBUM,
        redactor,
      ),
    );
    const text = lines.join("\n");
    expect(text).not.toMatch(SECRETS);
    expect(lines[0]).toContain(
      `request: POST /a/<8 letters+digits>/like?by=* body{_token, album_id, name} -> 200 {"status":"string"`,
    );
    expect(text).toContain(`"liked":true,"is_following":false,"owner":null`);
    expect(text).toContain(`"collections":{"<8 letters+digits>":true}`);
    expect(text).toContain("a.btn.album-repost.reposted-badge[data-id=<8 letters+digits>");
    expect(text).toContain("body{_token, collections[<8 letters+digits>], <7 letters>_<2 digits>}");
  });

  it("describes a press and its form without their values", () => {
    const button = parse(PAGE).querySelector("button.repost") as Element;
    const line = clickLine(button, ALBUM, redactor);
    expect(line).not.toMatch(SECRETS);
    expect(line).toBe(
      "click in dialog: button.repost[data-id=<8 letters+digits>] (text)\n" +
        "  in form: POST /album/repost?u=* body{_token}",
    );
  });

  it("shows nothing of an answer that is neither JSON nor markup", () => {
    expect(answerShape("Covert stash", ALBUM, redactor)).toBe("text");
    expect(answerShape("{Covert stash", ALBUM, redactor)).toBe("text");
  });

  it("keeps a whole account pass free of secrets", async () => {
    const entries: string[] = [];
    const outcome = await sweepAccount(parse(PAGE), ALBUM, {
      fetch: fetchSite,
      pause: async () => {},
      redactor,
      learn,
      record: async (entry) => void entries.push(entry),
      onProgress: () => {},
    });
    expect(outcome).toBe("Done");
    expect(entries.join("\n")).not.toMatch(SECRETS);
    expect(entries.join("\n")).toContain("GET /c/<8 letters+digits>?page=* -> 200");
  });
});
