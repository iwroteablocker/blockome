/** The reel's slides without a clip: loading, failed, the album after this one, and the end. */

import { queueOf } from "../../domain/ops";
import type { AlbumCard } from "../../erome/list-page";
import type { PageFailure } from "../../erome/page-source";
import { Button, EmptyState } from "../../ui/primitives";
import { openQueuedProfile } from "../next-up/opened-profile";
import type { Shell } from "../shell";

/** An album's cover holds the screen while its page is on the way. */
export function CoverSlide(props: { shell: Shell; card: AlbumCard | null; lead: string }) {
  const { shell, card } = props;
  return (
    <div class="bo-next-slide" role="status">
      {card && <img src={shell.labels.image(card.id, card.cover)} alt="" />}
      <p>
        {props.lead} {card && shell.labels.title(card.id, card.title)}
      </p>
    </div>
  );
}

const FAILURES: Record<PageFailure, { title: string; detail: string }> = {
  interstitial: {
    title: "Erome asked for a short pause",
    detail: "Open the album on Erome to get past its wait page.",
  },
  gone: { title: "This album is gone", detail: "Erome has removed it." },
  network: { title: "This album did not load", detail: "Erome did not answer in time." },
  unreadable: {
    title: "block-ome cannot read this album",
    detail: "Erome's own page may still show it.",
  },
};

/** `onNext` is missing where nothing comes after this album. */
export function FailureCard(props: {
  shell: Shell;
  reason: PageFailure;
  onRetry: () => void;
  onNext: (() => void) | null;
}) {
  const { shell, reason } = props;
  return (
    <div class="bo-end-card">
      <EmptyState {...FAILURES[reason]}>
        {reason === "network" && (
          <Button tone="primary" onPress={props.onRetry}>
            Try again
          </Button>
        )}
        {reason === "gone" && props.onNext && (
          <Button tone="primary" icon="chevronRight" onPress={props.onNext}>
            Next album
          </Button>
        )}
        {(reason === "interstitial" || reason === "unreadable") && (
          <Button tone="primary" onPress={shell.showRaw}>
            Open on Erome
          </Button>
        )}
        <Button onPress={shell.leaveAlbum}>Back to browsing</Button>
      </EmptyState>
    </div>
  );
}

/**
 * Next Up can still hold profiles, and albums the rules or Skip opened pass over. `onNext` is
 * there once something to play has turned up after all.
 */
export function EndCard(props: {
  shell: Shell;
  creator: string | null;
  onNext: (() => void) | null;
}) {
  const { shell, creator, onNext } = props;
  const { albums, profiles } = queueOf(shell.state);
  const [profile] = profiles;
  return (
    <div class="bo-end-card">
      <EmptyState
        title="That was all of it"
        detail={onNext ? "More has been lined up since." : "No album is lined up after this one."}
      >
        {onNext && (
          <Button tone="primary" icon="play" onPress={onNext}>
            Play the next album
          </Button>
        )}
        {creator && (
          <Button
            tone={onNext ? "quiet" : "primary"}
            icon="chevronRight"
            onPress={() => shell.goTo({ kind: "profile", name: creator, tab: "all" })}
          >
            More from {shell.labels.creator(creator)}
          </Button>
        )}
        {profile && (
          <Button icon="people" onPress={() => openQueuedProfile(shell, profile.name)}>
            Next profile: {shell.labels.creator(profile.name)}
          </Button>
        )}
        {!onNext && albums.length > 0 && (
          <Button icon="queue" onPress={() => shell.openSheet({ type: "queue", tab: "albums" })}>
            {`Next Up passed over ${albums.length}`}
          </Button>
        )}
        <Button onPress={shell.leaveAlbum}>Back to browsing</Button>
      </EmptyState>
    </div>
  );
}
