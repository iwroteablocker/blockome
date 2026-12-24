/** The dev capture tool in a real Firefox: on every page, watching requests, reading the account. */

import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchShell, sheet } from "./shell";
import type { ShellSession } from "./shell";

/** Everything in the mock that names an album, a creator or a collection. */
const PRIVATE =
  /mk\d|c10\d|creator-|Album \d|Collection (one|two|three)|sunrise|harbor|meadow|lantern|granite|willow|orbit|pebble|somebody|mock-csrf/i;

let session: ShellSession;

const open = () => session.page.getByRole("button", { name: "Open capture" });
const close = () => session.page.getByRole("button", { name: "Close Capture" }).last().click();
const press = (name: string) => sheet(session.page).getByRole("button", { name }).click();
const captured = () =>
  sheet(session.page).getByRole("textbox", { name: "Captured" }).inputValue({ timeout: 5000 });

async function clear(): Promise<void> {
  await open().click();
  await press("Clear");
  await expect.poll(captured).toBe("");
  await close();
}

beforeAll(async () => {
  session = await launchShell();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("the capture button", () => {
  it.each([
    "/user/collections",
    "/c/c101",
    "/user/liked",
    "/creator-02",
    "/a/mk000001",
    "/explore",
  ])("is on %s and adds that page without a name or id in it", async (path) => {
    await session.open(path);
    await open().click();
    await press("Clear");
    await press("Capture this page");
    await expect.poll(captured).toContain("=== page\npage /");
    expect(await captured()).not.toMatch(PRIVATE);
  });

  it("keeps one text across pages, copies it and clears it", async () => {
    await session.open("/a/mk000001");
    await open().click();
    await press("Clear");
    await press("Capture this page");
    await expect.poll(captured).toContain("page /a/<8 letters+digits>");
    await session.open("/creator-02");
    await open().click();
    await press("Capture this page");
    await expect.poll(async () => (await captured()).split("=== page\n")).toHaveLength(3);
    await press("Copy");
    await sheet(session.page).getByText("Copied").waitFor();
    await press("Clear");
    await expect.poll(captured).toBe("");
  });
});

describe("the capture file", () => {
  it("downloads the whole capture, without the head's bloat or the player's controls", async () => {
    await session.open("/a/mk000001");
    await clear();
    // What Video.js and Erome's head add, which the mock leaves out.
    await session.page.evaluate(() => {
      document.head.insertAdjacentHTML("beforeend", "<style></style>");
      const colors = "<option>White</option><option>Black</option>".repeat(400);
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div class="video-js"><video><source type="video/mp4"></video>
          <div class="vjs-control-bar"><button class="vjs-play-control"></button></div>
          <div class="vjs-modal-dialog" role="dialog"><select>${colors}</select></div></div>`,
      );
    });
    await open().click();
    const button = sheet(session.page).getByRole("button", { name: "Download .txt" });
    expect(await button.isDisabled()).toBe(true);
    expect(await sheet(session.page).getByRole("button", { name: "Copy" }).isDisabled()).toBe(true);
    await press("Capture this page");
    await expect.poll(captured).toContain("=== page\npage /");
    const [file] = await Promise.all([session.page.waitForEvent("download"), button.click()]);
    expect(file.suggestedFilename()).toBe("block-ome-capture.txt");
    const text = readFileSync(await file.path(), "utf8");
    expect(text).toBe(await captured());
    expect(text).toContain("meta[name=csrf-token content]");
    expect(text).toContain("div.video-js");
    expect(text).toContain("source[type=");
    expect(text).not.toMatch(/^ *(head|link|style|title)\b|vjs-(control|modal|play)|option/m);
    await sheet(session.page).getByText("Downloaded block-ome-capture.txt").waitFor();
    await press("Clear");
  });
});

describe("the request recorder", () => {
  it("notes what the page's own buttons send, and the page still gets its answers", async () => {
    await session.open("/user/liked");
    await clear();
    const answers = await session.page.evaluate(async () => {
      const token =
        document.querySelector('meta[name="csrf-token"]')?.getAttribute("content") ?? "";
      const headers = { "X-CSRF-TOKEN": token, "X-Requested-With": "XMLHttpRequest" };
      // As Erome's own script does it: XMLHttpRequest with a string or no body.
      const xhr = (method: string, url: string, body?: string, type?: XMLHttpRequestResponseType) =>
        new Promise<string>((resolve) => {
          const request = new XMLHttpRequest();
          request.open(method, url);
          for (const [name, value] of Object.entries(headers))
            request.setRequestHeader(name, value);
          request.responseType = type ?? "";
          request.onload = () =>
            resolve(
              `${request.status} ${type ? JSON.stringify(request.response) : request.responseText}`,
            );
          request.send(body);
        });
      const post = async (url: string, body: BodyInit) => {
        const response = await fetch(url, { method: "POST", headers, body });
        return `${response.status} ${await response.text()}`;
      };
      // Erome sends no body here; a form's fields are what the recorder has to read.
      const follow = new FormData();
      follow.set("user_id", "1000002");
      return [
        await xhr("POST", "/album/like/mk000001", undefined, "json"),
        await post("/album/repost", new URLSearchParams({ id: "mk000001" })),
        await xhr("POST", "/c/c101/add-album", "album_id=7000001"),
        await post("/user/follow/1000002", follow),
        (await xhr("GET", "/collections/modal/save/mk000001")).includes("Collection one"),
      ];
    });
    expect(answers).toEqual([
      '200 {"status":"success","content":1}',
      expect.stringMatching(/^200 {"status":"success","html":/),
      '200 {"status":"added"}',
      expect.stringMatching(/^200 {"status":"success","content":/),
      true,
    ]);
    await open().click();
    await expect.poll(async () => (await captured()).match(/^request:/gm)?.length).toBe(5);
    const text = await captured();
    expect(text).not.toMatch(PRIVATE);
    expect(text).toContain(
      'request: POST /album/like/<8 letters+digits> -> 200 {"status":"string","content":"number"}',
    );
    expect(text).toContain(
      'request: POST /album/repost body{id} -> 200 {"status":"string","html":"html","msg":"string"}',
    );
    expect(text).toContain(
      'request: POST /c/<4 letters+digits>/add-album body{album_id} -> 200 {"status":"string"}',
    );
    expect(text).toContain(
      'request: POST /user/follow/<7 digits> body{user_id} -> 200 {"status":"string","content":"html"}',
    );
    expect(text).toContain("request: GET /collections/modal/save/<8 letters+digits> -> 200 html\n");
    expect(text).toContain("input.checkbox-collection[type=checkbox data-collection=");
  });

  it("notes a dialog, the button pressed in it and a form its script sends", async () => {
    await session.open("/user/liked");
    await clear();
    // Erome's script loads the dialog. A form submitted by script is the hardest thing to notice.
    await session.page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const dialog = document.querySelector("#dialogModal") as HTMLElement;
          const request = new XMLHttpRequest();
          request.open("GET", "/album/repost/mk000001");
          request.setRequestHeader("X-Requested-With", "XMLHttpRequest");
          request.onload = () => {
            dialog.innerHTML = request.responseText;
            const form = document.createElement("form");
            form.action = "/album/repost";
            form.method = "post";
            form.innerHTML = '<input type="hidden" name="_token"><input type="hidden" name="id">';
            dialog.append(form);
            dialog.querySelector(".repost")?.addEventListener("click", () => form.submit());
            resolve();
          };
          request.send();
        }),
    );
    await open().click();
    await expect.poll(captured).toContain("dialog on screen:\n  div#dialogModal.modal");
    await close();
    await session.page.locator("button.repost").click();
    await session.page.waitForURL("**/album/repost");
    await session.open("/user/liked");
    await open().click();
    await expect
      .poll(captured)
      .toContain("request: POST /album/repost body{_token, id} -> (form submitted");
    const text = await captured();
    expect(text).not.toMatch(PRIVATE);
    expect(text).toContain("request: GET /album/repost/<8 letters+digits> -> 200 html\n");
    // The colour is printed only once the stylesheet that names it has been read.
    expect(text).toMatch(
      /click in dialog: button\.btn\.btn-(pink|<4 letters>)\.repost\[data-id=<8 letters\+digits>\] \(text\)/,
    );
  });

  it("notes a form that leaves the page", async () => {
    await session.open("/user/liked");
    await clear();
    await session.page.locator("#navbar input").fill("sunrise");
    await session.page.locator("#navbar input").press("Enter");
    await session.page.waitForURL("**/search?q=sunrise");
    await open().click();
    await expect
      .poll(captured)
      .toContain("request: GET /search body{q} -> (form submitted, answer not seen)");
    expect(await captured()).not.toMatch(PRIVATE);
  });
});

describe("Capture account", () => {
  it("reads the account with GETs only, three seconds apart, and ends on Done", async () => {
    await session.open("/a/mk000001");
    await clear();
    await open().click();
    const start = session.mock.requests.length;
    const startedAt = Date.now();
    await press("Capture account");
    await sheet(session.page)
      .getByText(/^Capturing \d+\/13\.\.\.$/)
      .waitFor();
    await sheet(session.page).getByText("Done", { exact: true }).waitFor({ timeout: 60_000 });
    // Thirteen requests, so twelve pauses.
    expect(Date.now() - startedAt).toBeGreaterThan(12 * 3000);
    const asked = session.mock.requests.slice(start).filter((line) => !line.includes("/thumb/"));
    expect(asked).toEqual(
      [
        "/a/mk000001",
        "/collections/modal/save/mk000001",
        "/collections/modal/create/mk000001",
        "/collections/modal/unsave/mk000001",
        "/album/repost/mk000001",
        "/user/collections",
        "/c/c101",
        "/c/c101",
        "/user/liked",
        "/user/saved",
        "/user/feed",
        "/user/following",
        "/creator-02",
      ].map((path) => `GET ${path}`),
    );
    const text = await captured();
    expect(text).not.toMatch(PRIVATE);
    expect(text).not.toContain("request:");
    expect(text).toContain("=== 2/13 Save dialog: GET /collections/modal/save/");
    expect(text).toContain("=== 8/13 first collection, page 2: GET /c/<4 letters+digits>?page=*");
    expect(text).toContain("=== 13/13 creator profile: GET /<10 chars> -> 200");
    await session.screenshot("capture-390.png");
    await press("Clear");
  }, 90_000);
});
