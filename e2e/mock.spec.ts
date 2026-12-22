/** Firefox against the mock: clips load only with the site's Referer, and seek over Range. */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchFirefox } from "./firefox";
import type { Session } from "./firefox";

let session: Session;

beforeAll(async () => {
  session = await launchFirefox();
});

afterAll(() => session?.close());

/**
 * Loads a clip in a <video> on an album page under a document referrer policy. Each call
 * uses its own URL so Firefox's media cache cannot answer for the server.
 */
function loadClip(referrerPolicy: string, src: string) {
  return session.page.evaluate(
    async ({ policy, src }) => {
      const meta = document.createElement("meta");
      meta.name = "referrer";
      meta.content = policy;
      document.head.append(meta);
      const video = document.createElement("video");
      video.preload = "auto";
      video.muted = true;
      video.src = src;
      document.body.append(video);
      const outcome = await new Promise<string>((resolve) => {
        video.addEventListener("loadedmetadata", () => resolve("loaded"), { once: true });
        video.addEventListener("error", () => resolve(`error ${video.error?.code}`), {
          once: true,
        });
      });
      if (outcome !== "loaded") return { outcome, duration: 0, seeked: false };
      const seeked = await new Promise<boolean>((resolve) => {
        video.addEventListener("seeked", () => resolve(true), { once: true });
        video.currentTime = 1.5;
      });
      return { outcome, duration: Math.round(video.duration), seeked };
    },
    { policy: referrerPolicy, src },
  );
}

describe("mock video CDN in Firefox", () => {
  it("plays and seeks a clip on an album page, which sends the Referer", async () => {
    const ranges: number[] = [];
    session.page.on("response", (response) => {
      if (response.url().includes("/media/")) ranges.push(response.status());
    });
    await session.page.goto(`${session.mock.origin}/a/mk000001`);
    expect(
      await loadClip("strict-origin-when-cross-origin", "/media/clip-1.mp4?case=referer"),
    ).toEqual({ outcome: "loaded", duration: 2, seeked: true });
    expect(ranges).toContain(206);
  });

  it("refuses the same clip when the page sends no Referer", async () => {
    await session.page.goto(`${session.mock.origin}/a/mk000001`);
    const result = await loadClip("no-referrer", "/media/clip-2.mp4?case=no-referer");
    expect(result.outcome).toMatch(/^error /);
  });

  it("answers 403 without a Referer and 206 with one", async () => {
    const url = `${session.mock.origin}/media/clip-3.mp4`;
    const bare = await session.context.request.get(url);
    expect(bare.status()).toBe(403);
    const ranged = await session.context.request.get(url, {
      headers: { referer: `${session.mock.origin}/a/mk000002`, range: "bytes=10-19" },
    });
    expect(ranged.status()).toBe(206);
    expect(ranged.headers()["content-range"]).toMatch(/^bytes 10-19\/\d+$/);
  });
});
