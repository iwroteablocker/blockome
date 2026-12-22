/** What the Save sheet asks of the background page, and how it reports the outcome. */

import { useEffect, useRef, useState } from "preact/hooks";
import type { Reaction, Reactions } from "../../erome/reactions";
import type { FailureKind } from "../../erome/request";
import { csrfTokenOf } from "../../erome/request";
import { react, readSaveDialog, saveToNew, sendOp, toggleSave } from "../../platform/messages";
import type { SaveOutcome } from "../../platform/messages";
import { albumMeta } from "../album-view";
import type { AlbumView } from "../album-view";
import type { Shell, Undo } from "../shell";

export const FAILURE_REASONS: Record<FailureKind, string> = {
  logged_out: "Log in on Erome first.",
  interstitial: "Erome asked for a short pause.",
  gone: "Erome has removed this album.",
  csrf_419: "Erome wants this page reloaded first.",
  network: "Erome did not answer.",
};

/** `null` until Erome's own dialog has been read once. */
export type Link = "ok" | FailureKind | null;

type Collection = { id: string; name: string };

/** The id Erome gave a collection just made there; until then only its name is known. */
function madeId({ dialog }: SaveOutcome, name: string): string {
  return dialog?.collections.find((collection) => collection.name === name)?.id ?? name;
}

export function useSave(shell: Shell, view: AlbumView) {
  const { labels, notify } = shell;
  const albumId = view.card.id;
  const [link, setLink] = useState<Link>(null);
  /** Ids of the collections a change is on its way for; a new one goes by its name. */
  const [sending, setSending] = useState<readonly string[]>([]);
  /** Taps per collection name: only the answer to the latest one is reported. */
  const taps = useRef(new Map<string, number>());
  const meta = albumMeta(view.card, view.facts.tags);
  const csrfToken = csrfTokenOf(document);

  useEffect(() => {
    readSaveDialog(albumId).then(
      ({ kind }) => setLink(kind),
      () => setLink("network"),
    );
  }, [albumId]);

  /** Undoing what Erome confirmed is one more change; anything else is undone on this device. */
  const undoFor = (outcome: SaveOutcome, id: string, saved: boolean): Undo | null => {
    const { inverse, isConfirmed } = outcome;
    if (inverse) return () => sendOp(inverse);
    if (!isConfirmed) return null;
    return () => toggleSave({ albumId, collectionId: id, saved: !saved, csrfToken });
  };

  const track = async (
    { id, name }: Collection,
    saved: boolean,
    request: () => Promise<SaveOutcome>,
    idOf: (outcome: SaveOutcome) => string = () => id,
  ) => {
    setSending((ids) => [...ids, id]);
    const tap = (taps.current.get(name) ?? 0) + 1;
    taps.current.set(name, tap);
    try {
      const outcome = await request();
      if (taps.current.get(name) === tap) {
        const { kind, isConfirmed } = outcome;
        const text = saved
          ? `Saved to ${labels.collection(name)}`
          : `Removed from ${labels.collection(name)}`;
        const reason = isConfirmed ? "" : ` on this phone. ${FAILURE_REASONS[asFailure(kind)]}`;
        notify(`${text}${reason}`, undoFor(outcome, idOf(outcome), saved));
        setLink(kind);
      }
    } catch (error) {
      notify(`Not saved: ${String(error)}`);
    }
    // One entry per request: the row stays syncing until its last one is answered.
    setSending((ids) => {
      const done = ids.indexOf(id);
      return ids.filter((_, index) => index !== done);
    });
  };

  return {
    link,
    sending,
    toggle: (collection: Collection, saved: boolean) =>
      void track(collection, saved, () =>
        toggleSave({ albumId, collectionId: collection.id, saved, csrfToken, meta }),
      ),
    create: (name: string) =>
      void track(
        { id: name, name },
        true,
        () => saveToNew({ albumId, name, csrfToken, meta }),
        (outcome) => madeId(outcome, name),
      ),
  };
}

/** Erome answered, yet does not show the change: to the user that is no answer. */
function asFailure(kind: "ok" | FailureKind): FailureKind {
  return kind === "ok" ? "network" : kind;
}

const DONE: Record<Reaction, [on: string, off: string]> = {
  like: ["Liked on Erome", "Like taken back"],
  repost: ["Reposted on Erome", "Repost taken back"],
};

/** Like and Repost live on Erome alone, so nothing shows as on before Erome says so. */
export function useReactions(shell: Shell, albumId: string, shown: Reactions | null) {
  const [busy, setBusy] = useState<Reaction | null>(null);
  const reactions = shell.reactions[albumId] ?? shown;

  const send = async (reaction: Reaction, isOn: boolean) => {
    const answer = await react({ albumId, reaction, isOn, csrfToken: csrfTokenOf(document) });
    if (answer.reactions) shell.learnReactions(albumId, answer.reactions);
    if (answer.reactions?.[reaction] === isOn) return null;
    if (answer.kind === "unreadable") return "block-ome cannot read this button on Erome's page.";
    return FAILURE_REASONS[asFailure(answer.kind)];
  };
  const toggle = async (reaction: Reaction) => {
    const isOn = !reactions?.[reaction];
    setBusy(reaction);
    try {
      const failure = await send(reaction, isOn);
      if (failure) shell.notify(`Nothing changed. ${failure}`);
      else shell.notify(DONE[reaction][isOn ? 0 : 1], () => send(reaction, !isOn));
    } catch (error) {
      shell.notify(`Nothing changed: ${String(error)}`);
    }
    setBusy(null);
  };
  return { reactions, busy, toggle: (reaction: Reaction) => void toggle(reaction) };
}
