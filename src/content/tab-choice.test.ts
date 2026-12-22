import { afterEach, expect, it, vi } from "vitest";
import { muteChoice, rawChoice } from "./tab-choice";

afterEach(() => vi.unstubAllGlobals());

it("keeps each choice for the page where Firefox refuses session storage", () => {
  const refuse = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
  expect(rawChoice.isMade()).toBe(false);
  rawChoice.make(true);
  expect([rawChoice.isMade(), muteChoice.isMade()]).toEqual([true, false]);
  rawChoice.make(false);
  expect(rawChoice.isMade()).toBe(false);
});
