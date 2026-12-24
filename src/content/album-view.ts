/** Joins the cards of a page with the user's rules, marks and queue into what the grid draws. */

import { classifyAlbum, compileRules } from "../domain/classify";
import type { AlbumFacts, Verdict } from "../domain/classify";
import type { Rule } from "../domain/rules";
import { isGone } from "../domain/collection-sync";
import { keptAlbums } from "../domain/library-query";
import { markIn } from "../domain/marks";
import { libraryOf, queueOf, rulesOf, settingsOf, tagCacheOf } from "../domain/ops";
import type { StorageState } from "../domain/ops";
import { MARK } from "../domain/schema";
import type { AlbumMeta } from "../domain/schema";
import { knownTags } from "../domain/tag-cache";
import type { AlbumCard } from "../erome/list-page";
import type { CardStatus } from "../ui/media-card";
import type { Labels } from "./labels";

export type AlbumView = {
  card: AlbumCard;
  facts: AlbumFacts;
  verdict: Verdict;
  isQueued: boolean;
  /** Opened at any time; the grid shows it only when the setting asks for it. */
  isOpened: boolean;
  /** Scrolled past before this page was opened. */
  isSeen: boolean;
  /** In a collection, whether Erome has it or not. */
  isSaved: boolean;
  /** Known to be liked or reposted; `false` may also mean that nobody has looked yet. */
  isLiked: boolean;
  isReposted: boolean;
  /** Saved, and since removed by Erome: its details are all that is left. */
  isGone: boolean;
  /** The rules are off on this page: what they block shows and plays all the same. */
  isBypassed: boolean;
};

const hasClips = (card: AlbumCard) => card.videos > 0;

/** `shownAt` is when this page opened: marks made since then do not dim the cards on it. */
export function buildAlbumViews(
  cards: readonly AlbumCard[],
  state: StorageState,
  shownAt: number,
  hasVideos = hasClips,
): AlbumView[] {
  const matcher = compileRules(rulesOf(state));
  const settings = settingsOf(state);
  const library = libraryOf(state);
  const tags = knownTags(tagCacheOf(state), library);
  const saved = new Set(keptAlbums(library));
  const liked = new Set(library.liked);
  const reposted = new Set(library.reposted);
  const queued = new Set(queueOf(state).albums.map((row) => row.id));
  return cards.map((card) => {
    const known = tags.get(card.id);
    const facts: AlbumFacts = {
      id: card.id,
      title: card.title,
      user: card.creator,
      hasVideos: hasVideos(card),
      ...(known ? { tags: known } : {}),
    };
    const mark = markIn(state, card.id);
    return {
      card,
      facts,
      verdict: classifyAlbum(facts, matcher, settings),
      isQueued: queued.has(card.id),
      isOpened: mark?.[0] === MARK.opened,
      isSeen: mark?.[0] === MARK.seen && mark[1] < shownAt,
      isSaved: saved.has(card.id),
      isLiked: liked.has(card.id),
      isReposted: reposted.has(card.id),
      isGone: isGone(library, card.id),
      isBypassed: false,
    };
  });
}

/** An album known by its id alone, such as one imported from a link, may well hold clips. */
const mayHaveClips = ({ videos, images }: AlbumCard) => videos > 0 || images === 0;

/** Views of albums no list on screen shows: what the Library or Next Up kept of them. */
export function buildKeptViews(
  albums: readonly { id: string; meta?: AlbumMeta | undefined }[],
  state: StorageState,
): AlbumView[] {
  const cards = albums.map(({ id, meta }) => cardFromMeta(id, meta));
  return buildAlbumViews(cards, state, 0, mayHaveClips);
}

/** What the rules say of the album, whether or not this page lets it through. */
export function isRuledOut(view: AlbumView): boolean {
  return view.verdict.state === "blocked";
}

/** Kept off the screen, or dimmed on it. */
export function isBlocked(view: AlbumView): boolean {
  return !view.isBypassed && isRuledOut(view);
}

/** `rule` is `null` for the block on photo-only albums, which is a setting. */
export type BlockGroup = { rule: Rule | null; count: number };

/** The albums the rules block, by the one rule that blocks each, the widest first. */
export function blockGroups(views: readonly AlbumView[]): BlockGroup[] {
  const groups = new Map<string, BlockGroup>();
  for (const { verdict } of views) {
    if (verdict.state !== "blocked") continue;
    const key = verdict.rule?.id ?? "";
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { rule: verdict.rule, count: 1 });
  }
  return [...groups.values()].sort((left, right) => right.count - left.count);
}

/** What the reel does not pass over. */
export function canPlay(view: AlbumView): boolean {
  return !view.isGone && !isBlocked(view);
}

/** Badge and reason for a card. The reason is built from the rule, so it can be censored. */
export function cardStatus(view: AlbumView, labels: Labels): CardStatus {
  const { verdict } = view;
  if (view.isGone) return { state: "preserved" };
  if (verdict.state === "clear" || (view.isBypassed && isRuledOut(view))) return { state: "clear" };
  if (verdict.state === "highlight") {
    return { state: "highlight", reason: labels.rule(verdict.rule) };
  }
  if (!verdict.rule) return { state: "blocked", reason: "Photos only" };
  const reason = verdict.rule.on === "album" ? "This album" : labels.rule(verdict.rule);
  return { state: "blocked", reason };
}

export const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** "3 clips · 5 photos", leaving out what the album has none of. */
export function cardDetail({ videos, images }: AlbumCard): string {
  const parts = [videos && counted(videos, "clip"), images && counted(images, "photo")];
  return parts.filter(Boolean).join(" · ");
}

/** What the card showed, kept with a queued or saved album so it needs no fetch. */
export function albumMeta(card: AlbumCard, tags?: readonly string[]): AlbumMeta {
  const { title, creator, videos, images, cover } = card;
  return {
    title,
    creator,
    videos,
    images,
    ...(cover ? { cover } : {}),
    ...(tags ? { tags: [...tags] } : {}),
  };
}

export function cardFromMeta(id: string, meta: AlbumMeta | undefined): AlbumCard {
  return {
    id,
    title: meta?.title ?? "",
    creator: meta?.creator ?? "",
    avatar: null,
    cover: meta?.cover ?? null,
    videos: meta?.videos ?? 0,
    images: meta?.images ?? 0,
  };
}
