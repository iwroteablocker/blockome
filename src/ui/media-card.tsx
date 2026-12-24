/** Edge-to-edge grid tile with its three fixed targets: play, card actions and Next Up. */
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { useHold } from "./use-hold";

export type CardStatus =
  | { state: "clear" }
  /** The user's highlight rule matched. */
  | { state: "highlight"; reason: string }
  /** A block rule matched while the hidden mode is "dim". */
  | { state: "blocked"; reason: string }
  /** Erome answers 410; the title, creator and tags come from the local copy. */
  | { state: "preserved" };

/** What the user did with an album beyond opening it. Only what is true is drawn. */
type Keeps = { isLiked: boolean; isReposted: boolean; isSaved: boolean };

function keptAs({ isLiked, isReposted, isSaved }: Keeps): { icon: IconName; word: string }[] {
  return [
    ...(isLiked ? [{ icon: "heart", word: "liked" } as const] : []),
    ...(isReposted ? [{ icon: "repost", word: "reposted" } as const] : []),
    ...(isSaved ? [{ icon: "bookmark", word: "in a collection" } as const] : []),
  ];
}

/** Tap plays, hold opens the album sheet, the dots open it on Block / Filter, the corner queues. */
export function MediaCard(
  props: Keeps & {
    cover: string;
    title: string;
    creator: string;
    detail: string;
    status: CardStatus;
    isQueued: boolean;
    isOpened: boolean;
    isSeen: boolean;
    onPlay: () => void;
    onDetails: () => void;
    onFilter: () => void;
    onQueue: () => void;
    onCreator: () => void;
  },
) {
  const { status } = props;
  const keeps = keptAs(props);
  const name = [props.title, ...keeps.map(({ word }) => word)].join(", ");
  const hold = useHold(props.onDetails);
  const isPreserved = status.state === "preserved";
  const visit = props.isOpened ? " is-opened" : props.isSeen ? " is-seen" : "";
  return (
    <article class={`bo-card is-${status.state}${visit}`}>
      <button
        type="button"
        class="bo-card-media"
        aria-label={`${isPreserved ? "Details of" : "Play"} ${name}`}
        {...hold}
        onClick={isPreserved ? props.onDetails : props.onPlay}
      >
        {isPreserved ? (
          <Icon name="archive" size={34} />
        ) : (
          <img src={props.cover} alt="" loading="lazy" draggable={false} />
        )}
      </button>
      <span class="bo-card-detail">{isPreserved ? "Preserved" : props.detail}</span>
      {props.isOpened && (
        <span class="bo-card-opened">
          <Icon name="check" size={12} />
          Opened
        </span>
      )}
      {keeps.length > 0 && (
        <span class="bo-card-keeps">
          {keeps.map(({ icon }) => (
            <Icon key={icon} name={icon} size={13} isFilled={icon !== "repost"} />
          ))}
        </span>
      )}
      <button
        type="button"
        class="bo-card-more"
        aria-label={`Block or filter ${props.title}`}
        onClick={props.onFilter}
      >
        <span>
          <Icon name="more" size={18} />
        </span>
      </button>
      <button
        type="button"
        class="bo-card-creator"
        aria-label={`Open ${props.creator}`}
        onClick={props.onCreator}
      >
        {"reason" in status && <em>{status.reason}</em>}
        <b>{props.title}</b>
        <small>{isPreserved ? "Deleted on Erome" : props.creator}</small>
      </button>
      {!isPreserved && (
        <QueueButton title={props.title} isQueued={props.isQueued} onPress={props.onQueue} />
      )}
    </article>
  );
}

/** The one-tap Next Up control. Same place and same states on every grid. */
export function QueueButton(props: { title: string; isQueued: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      class="bo-queue-button"
      aria-pressed={props.isQueued}
      aria-label={
        props.isQueued ? `Remove ${props.title} from Next Up` : `Add ${props.title} to Next Up`
      }
      onClick={props.onPress}
    >
      <span>
        <Icon name={props.isQueued ? "check" : "plus"} size={18} />
      </span>
    </button>
  );
}
