/** What the shell's buttons do, as ops with the line that confirms them. */

import { countMatches } from "../domain/classify";
import type { AlbumFacts } from "../domain/classify";
import { libraryOf, queueOf, rulesOf, settingsOf } from "../domain/ops";
import type { Op, StorageState } from "../domain/ops";
import { profileKey } from "../domain/queue";
import { createRule, findRules, normalizeText } from "../domain/rules";
import type { Rule, RuleInput } from "../domain/rules";
import { fitOf, isAutoplaying } from "../domain/schema";
import type { Settings } from "../domain/schema";
import type { MediaShape } from "../erome/album-page";
import { albumMeta, counted } from "./album-view";
import type { AlbumView } from "./album-view";
import type { Labels } from "./labels";

/** `text` says what happened once the store has applied `op`; `null` when the screen shows it. */
export type Action = { op: Op; text: string | null };

/** Takes rules on one target away again. */
function liftRules(rules: readonly [Rule, ...Rule[]], labels: Labels): Action {
  const [first] = rules;
  const lifted = first.kind === "highlight" ? "Highlight removed from" : "Unblocked";
  return {
    op: { type: "removeRules", ids: rules.map((rule) => rule.id) },
    text: first.on === "album" ? "Album shown again" : `${lifted} ${labels.rule(first)}`,
  };
}

export function removeRule(rule: Rule, labels: Labels): Action {
  return liftRules([rule], labels);
}

/** What a new rule does to the albums on screen, or nothing where it changes none of them. */
function reachText(state: StorageState, rule: Rule, albums: readonly AlbumFacts[]): string {
  const { enabled, hiddenMode } = settingsOf(state);
  const count = enabled ? countMatches(rule, albums) : 0;
  if (count === 0) return "";
  const blocked = hiddenMode === "hide" ? "hidden" : "dimmed";
  return ` · ${counted(count, "album")} ${rule.kind === "block" ? blocked : "here"}`;
}

/** Blocks or highlights a target, or lifts every such rule on it when it has one already. */
export function toggleRule(
  state: StorageState,
  input: RuleInput,
  labels: Labels,
  albums: readonly AlbumFacts[],
): Action | null {
  const [first, ...others] = findRules(rulesOf(state), input);
  if (first) return liftRules([first, ...others], labels);
  const rule = createRule(input, Date.now());
  if (!rule) return null;
  const added = rule.kind === "highlight" ? "Highlighted" : "Blocked";
  return {
    op: { type: "addRules", rules: [rule] },
    text:
      rule.on === "album"
        ? "Album hidden"
        : `${added} ${labels.rule(rule)}${reachText(state, rule, albums)}`,
  };
}

export function toggleQueuedAlbum({ card, isQueued }: AlbumView): Action {
  if (isQueued) return removeQueued([card.id], []);
  return queueAlbums([card], "Added to Next Up");
}

/** What the user takes off Next Up by hand stays in its History for a while. */
export function removeQueued(albums: string[], profiles: string[]): Action {
  return {
    op: { type: "queueLeave", albums, profiles, outcome: "removed" },
    text: profiles.length > 0 ? "Profile removed from Next Up" : "Removed from Next Up",
  };
}

/** Queued anew, at the end: a fresh stamp, so that having opened it since does not skip it. */
export function keepForLater({ card }: AlbumView): Action {
  const albums = [{ id: card.id, meta: albumMeta(card) }];
  return {
    op: {
      type: "batch",
      ops: [
        { type: "queueRemove", albums: [card.id], profiles: [] },
        { type: "queueAdd", albums, profiles: [], placement: "end" },
      ],
    },
    text: "Kept for later",
  };
}

export function queueAlbums(cards: readonly AlbumView["card"][], text: string): Action {
  const albums = cards.map((card) => ({ id: card.id, meta: albumMeta(card) }));
  return { op: { type: "queueAdd", albums, profiles: [], placement: "end" }, text };
}

export function isProfileQueued(state: StorageState, name: string): boolean {
  return queueOf(state).profiles.some((row) => profileKey(row.name) === profileKey(name));
}

export function toggleQueuedProfile(state: StorageState, name: string): Action {
  if (isProfileQueued(state, name)) return removeQueued([], [name]);
  return {
    op: { type: "queueAdd", albums: [], profiles: [name], placement: "end" },
    text: "Profile added to Next Up",
  };
}

export function queueProfiles(names: string[]): Action {
  return {
    op: { type: "queueAdd", albums: [], profiles: names, placement: "end" },
    text: `${counted(names.length, "profile")} added to Next Up`,
  };
}

/** The switches of Next Up show their own state, so changing one needs no notice. */
export function patchNextUp(state: StorageState, change: Partial<Settings["nextUp"]>): Action {
  const nextUp = { ...settingsOf(state).nextUp, ...change };
  return { op: { type: "setSettings", patch: { nextUp } }, text: null };
}

export function isCreatorStarred(state: StorageState, name: string): boolean {
  return libraryOf(state).starredCreators.includes(normalizeText(name));
}

export function toggleStarredCreator(state: StorageState, name: string): Action {
  const isStarred = isCreatorStarred(state, name);
  return {
    op: {
      type: isStarred ? "libraryRemove" : "libraryAdd",
      list: { kind: "starredCreators" },
      items: [name],
    },
    text: isStarred ? "Star removed" : "Creator starred in your Library",
  };
}

export function isTagPinned(state: StorageState, tag: string): boolean {
  return libraryOf(state).pinnedTags.includes(normalizeText(tag));
}

export function togglePinnedTag(state: StorageState, tag: string): Action {
  const isPinned = isTagPinned(state, tag);
  return {
    op: {
      type: isPinned ? "libraryRemove" : "libraryAdd",
      list: { kind: "pinnedTags" },
      items: [tag],
    },
    text: isPinned ? "Search unpinned" : "Search pinned to Browse",
  };
}

/** Puts one of the user's own tags on an album, or takes it off. */
export function toggleAlbumTag(view: AlbumView, tag: string, isOn: boolean): Action {
  const { card, facts } = view;
  const list = { kind: "albumTags", albumId: card.id } as const;
  if (!isOn) return { op: { type: "libraryRemove", list, items: [tag] }, text: "Tag removed" };
  return {
    op: {
      type: "batch",
      ops: [
        { type: "libraryAdd", list, items: [tag] },
        { type: "libraryRemember", albumId: card.id, meta: albumMeta(card, facts.tags) },
      ],
    },
    text: "Tag added",
  };
}

/** Fit or Fill, kept apart for portrait and landscape clips. */
export function toggleFit(state: StorageState, shape: MediaShape): Action {
  const fit = fitOf(settingsOf(state));
  const reelFit = { ...fit, [shape]: fit[shape] === "fit" ? "fill" : "fit" } as const;
  return { op: { type: "setSettings", patch: { reelFit } }, text: null };
}

/** Whether the reel moves on by itself when a clip ends. */
export function toggleAutoplay(state: StorageState): Action {
  const wasOn = isAutoplaying(settingsOf(state));
  return {
    op: { type: "setSettings", patch: { reelAutoplay: !wasOn } },
    text: wasOn ? "Autoplay off: a clip repeats until you swipe" : "Autoplay on",
  };
}
