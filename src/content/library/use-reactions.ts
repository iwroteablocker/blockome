/** Like and Repost as the Save sheet shows them, and what a tap on one asks of Erome. */

import { useState } from "preact/hooks";
import { libraryOf } from "../../domain/ops";
import { accountOf } from "../../erome/account";
import type { Reaction } from "../../erome/reactions";
import { csrfTokenOf } from "../../erome/request";
import { react } from "../../platform/messages";
import { albumMeta } from "../album-view";
import type { AlbumView } from "../album-view";
import type { Shell } from "../shell";
import { asFailure, FAILURE_REASONS, undoing } from "./use-save";

const DONE: Record<Reaction, [on: string, off: string]> = {
  like: ["Liked on Erome", "Like taken back"],
  repost: ["Reposted on Erome", "Repost taken back"],
};

/** Both live on Erome alone, so nothing shows as on before Erome says so. */
export function useReactions(shell: Shell, view: AlbumView) {
  const albumId = view.card.id;
  const [busy, setBusy] = useState<Reaction | null>(null);
  const { liked, reposted } = libraryOf(shell.state);
  const reactions = { like: liked.includes(albumId), repost: reposted.includes(albumId) };

  /** Resolves to why it failed, or `null`. */
  const send = async (reaction: Reaction, isOn: boolean): Promise<string | null> => {
    if (accountOf(document).kind === "out") return FAILURE_REASONS.logged_out;
    const meta = albumMeta(view.card, view.facts.tags);
    const csrfToken = csrfTokenOf(document);
    const answer = await react({ albumId, reaction, isOn, csrfToken, meta });
    if (answer.isOn === isOn) return null;
    if (answer.kind === "unreadable") return "block-ome cannot read Erome's Repost dialog.";
    return FAILURE_REASONS[asFailure(answer.kind)];
  };
  const toggle = async (reaction: Reaction) => {
    const isOn = !reactions[reaction];
    setBusy(reaction);
    try {
      const failure = await send(reaction, isOn);
      if (failure) shell.notify(`Nothing changed. ${failure}`);
      else
        shell.notify(
          DONE[reaction][isOn ? 0 : 1],
          undoing(() => send(reaction, !isOn)),
        );
    } catch (error) {
      shell.notify(`Nothing changed: ${String(error)}`);
    }
    setBusy(null);
  };
  return { reactions, busy, toggle: (reaction: Reaction) => void toggle(reaction) };
}
