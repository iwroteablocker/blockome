import { afterEach, describe, expect, it, vi } from "vitest";
import { censoredClip, censoredClipPath, censoredImage, censoredLabel, isCensored } from "./censor";

afterEach(() => vi.unstubAllGlobals());

describe("censor", () => {
  it("is on unless switched off", () => {
    expect(isCensored(undefined)).toBe(true);
    expect(isCensored({ censored: false })).toBe(false);
  });

  it("gives the same stand-in for the same seed and keeps no trace of it", () => {
    const image = censoredImage("mk000123");
    expect(image).toBe(censoredImage("mk000123"));
    expect(image).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(decodeURIComponent(image)).not.toContain("mk000123");
    expect(censoredClipPath("mk000123")).toMatch(/^dev\/clips\/clip-[1-5]\.mp4$/);
    expect(censoredClipPath("mk000123")).toBe(censoredClipPath("mk000123"));
  });

  it("swaps every clip but the mock's own neutral ones", () => {
    vi.stubGlobal("browser", {
      runtime: { getURL: (path: string) => `moz-extension://x/${path}` },
    });
    const real = censoredClip("mk000123-0", "https://cdn.invalid/real.mp4");
    expect(real).toMatch(/^moz-extension:\/\/x\/dev\/clips\/clip-[1-5]\.mp4$/);
    const mock = "http://127.0.0.1:8787/media/clip-4.mp4";
    expect(censoredClip("mk000123-0", mock)).toBe(mock);
  });

  it("makes synthetic labels", () => {
    expect(censoredLabel("album", "real title")).toMatch(/^Album \d{3}$/);
    expect(censoredLabel("creator", "real name")).toMatch(/^creator-\d{2}$/);
    expect(censoredLabel("word", "real word")).toMatch(/^word-\d{2}$/);
    expect(censoredLabel("creator", "real name")).toBe(censoredLabel("creator", "real name"));
  });
});
