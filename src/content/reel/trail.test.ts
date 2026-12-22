import { expect, it } from "vitest";
import { arriveAt, NO_TRAIL } from "./trail";
import type { Trail } from "./trail";

const walk = (...ids: string[]) =>
  ids.reduce<Trail>((trail, id) => arriveAt(trail, id, true), NO_TRAIL);
const read = ({ stops, at }: Trail) => [stops.map(({ card }) => card.id).join(""), at];

it("stays the same while the same album is on screen", () => {
  const trail = walk("a", "b");
  expect(arriveAt(trail, "b", true)).toBe(trail);
});

it("keeps what lies ahead when another album is picked halfway back", () => {
  const back = { ...walk("a", "b", "c"), at: 0 };
  expect(read(arriveAt(back, "d", false))).toEqual(["abcd", 3]);
});

it("moves an album played anew to the end, from its first clip", () => {
  const trail = walk("a", "b");
  if (trail.stops[0]) trail.stops[0].clip = 2;
  const again = arriveAt(trail, "a", true);
  expect(read(again)).toEqual(["ba", 1]);
  expect(again.stops[1]?.clip).toBe(0);
});
