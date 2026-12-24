/** Everything drawn over the picture: the top row, the caption, the rail and the clip line. */

import { queueOf, settingsOf } from "../../domain/ops";
import { isAutoplaying } from "../../domain/schema";
import type { FitMode } from "../../domain/schema";
import type { AlbumCard } from "../../erome/list-page";
import { Icon } from "../../ui/icon";
import { IconButton, RailButton } from "../../ui/primitives";
import { toggleAutoplay } from "../actions";
import { counted } from "../album-view";
import type { AlbumView } from "../album-view";
import { FullscreenButton } from "../FullscreenButton";
import type { Shell } from "../shell";
import type { Sound } from "./use-sound";

type ViewProps = { shell: Shell; view: AlbumView };

/** On, a clip that ends moves the reel on; off, it starts over. */
function AutoplayPill({ shell }: { shell: Shell }) {
  const isOn = isAutoplaying(settingsOf(shell.state));
  return (
    <button
      type="button"
      class="bo-reel-pill"
      aria-label="Autoplay"
      aria-pressed={isOn}
      onClick={() => shell.run(toggleAutoplay(shell.state))}
    >
      <span>
        <Icon name={isOn ? "skip" : "repeat"} size={15} />
        {isOn ? "Auto" : "Loop"}
      </span>
    </button>
  );
}

/** The photos among an album's clips, left out or put back for as long as the reel is open. */
function PhotosPill({ isOn, onPress }: { isOn: boolean; onPress: () => void }) {
  return (
    <button type="button" class="bo-reel-pill" aria-pressed={isOn} onClick={onPress}>
      <span>
        <Icon name="photo" size={15} />
        Photos
      </span>
    </button>
  );
}

/** `fit` is missing where there is no picture to place. */
export function ReelTop(props: {
  shell: Shell;
  fit: FitMode | null;
  /** Whether a clip is on screen, which alone can end. */
  isClip: boolean;
  /** Whether photos show among the clips, `null` where the album does not have both. */
  photos: boolean | null;
  onPhotos: () => void;
  onFit: () => void;
}) {
  const { shell, fit } = props;
  return (
    <div class="bo-reel-top">
      <div>
        <IconButton icon="chevronDown" label="Leave the reel" onMedia onPress={shell.leaveAlbum} />
        <FullscreenButton onMedia />
      </div>
      <div>
        {props.isClip && <AutoplayPill shell={shell} />}
        {props.photos !== null && <PhotosPill isOn={props.photos} onPress={props.onPhotos} />}
        {fit && (
          <button
            type="button"
            class="bo-reel-pill"
            aria-label={
              fit === "fill" ? "Fit the whole picture" : "Fill the screen, crops the edges"
            }
            onClick={props.onFit}
          >
            <span>
              <Icon name={fit === "fill" ? "fit" : "fill"} size={15} />
              {fit === "fill" ? "Fit" : "Fill"}
            </span>
          </button>
        )}
        <IconButton
          icon="raw"
          size={20}
          label="Show Erome's own page"
          onMedia
          onPress={shell.showRaw}
        />
      </div>
    </div>
  );
}

/** `tags` are the uploader's own; each searches Erome. */
export function Caption({ shell, view, tags }: ViewProps & { tags: readonly string[] }) {
  const { labels } = shell;
  const { id, title, creator, avatar } = view.card;
  return (
    <div class="bo-caption">
      {creator && (
        <button
          type="button"
          class="bo-caption-creator"
          aria-label={`Open ${labels.creator(creator)}`}
          onClick={() => shell.goTo({ kind: "profile", name: creator, tab: "all" })}
        >
          <img src={labels.image(creator.toLowerCase(), avatar)} alt="" />
          {labels.creator(creator)}
        </button>
      )}
      <h2>{labels.title(id, title)}</h2>
      {tags.length > 0 && (
        <div class="bo-caption-tags" role="group" aria-label="Tags">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              aria-label={`Search ${labels.word(tag)}`}
              onClick={() => shell.goTo({ kind: "search", query: tag, sort: "best" })}
            >
              #{labels.word(tag)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Like and Repost belong to the Save sheet, never to the rail. */
export function Rail({ shell, view, sound }: ViewProps & { sound: Sound }) {
  const { isMuted, onMute } = sound;
  const waiting = queueOf(shell.state).albums.length;
  return (
    <div class="bo-rail">
      <RailButton
        label={view.isSaved ? "Saved" : "Save"}
        name="Save this album"
        isActive={view.isSaved}
        onPress={() => shell.openSheet({ type: "save", albumId: view.card.id })}
      >
        <Icon name="bookmark" isFilled={view.isSaved} />
      </RailButton>
      <RailButton
        label="Next Up"
        name={waiting > 0 ? `Next Up, ${counted(waiting, "album")} waiting` : "Next Up"}
        onPress={() => shell.openSheet({ type: "queue", tab: "albums" })}
      >
        <Icon name="queue" />
        {waiting > 0 && (
          <i key={waiting} class="bo-badge">
            {waiting}
          </i>
        )}
      </RailButton>
      <RailButton
        label="Block"
        name="Block or filter this album"
        onPress={() => shell.openSheet({ type: "album", albumId: view.card.id })}
      >
        <Icon name="shield" />
      </RailButton>
      <RailButton
        label="Activity"
        name="Activity: creator, tags, reposters and comments"
        onPress={() => shell.openSheet({ type: "activity" })}
      >
        <Icon name="people" />
      </RailButton>
      <RailButton
        label={isMuted ? "Muted" : "Sound"}
        name={isMuted ? "Turn sound on" : "Mute"}
        onPress={onMute}
      >
        <Icon name={isMuted ? "muted" : "sound"} />
      </RailButton>
    </div>
  );
}

/** Up only while Firefox holds the sound back, which the user otherwise might take for a bug. */
export function SoundPill({ onMute }: Pick<Sound, "onMute">) {
  return (
    <button type="button" class="bo-reel-pill bo-sound-pill" onClick={onMute}>
      <span>
        <Icon name="muted" size={16} />
        Tap for sound
      </span>
    </button>
  );
}

/** Where in the album this is, and a tap on to the album after it. */
export function ClipLine(props: {
  shell: Shell;
  position: number;
  count: number;
  following: AlbumCard | null;
  onNext: () => void;
}) {
  const { shell, following } = props;
  const counter = (
    <b>
      {props.position}/{props.count}
    </b>
  );
  if (!following) return <div class="bo-clip-line">{counter}</div>;
  const title = shell.labels.title(following.id, following.title);
  return (
    <button
      type="button"
      class="bo-clip-line"
      aria-label={`${props.position} of ${props.count}. Go on to ${title}`}
      onClick={props.onNext}
    >
      {counter}
      <span>Next: {title}</span>
    </button>
  );
}
