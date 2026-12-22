/** Joins the cards of a page with the user's rules, marks and queue into what the grid draws. */

import { classifyAlbum, compileRules } from "../domain/classify";
import type { AlbumFacts, Verdict } from "../domain/classify";
import { isGone, isSaved } from "../domain/collection-sync";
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
  /** In a collection. */
  isSaved: boolean;
  /** Saved, and since removed by Erome: its details are all that is left. */
  isGone: boolean;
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
      isSaved: isSaved(library, card.id),
      isGone: isGone(library, card.id),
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

export function isBlocked(view: AlbumView): boolean {
  return view.verdict.state === "blocked";
}

/** What the reel does not pass over. */
export function canPlay(view: AlbumView): boolean {
  return !view.isGone && !isBlocked(view);
}

/** Badge and reason for a card. The reason is built from the rule, so it can be censored. */
export function cardStatus({ verdict, isGone }: AlbumView, labels: Labels): CardStatus {
  if (isGone) return { state: "preserved" };
  if (verdict.state === "clear") return { state: "clear" };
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
