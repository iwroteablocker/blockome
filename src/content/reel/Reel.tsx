/** The fullscreen vertical player over one album, between the album before and the one after. */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { TAP_SEEK_S } from "../../config/tunables";
import type { AlbumFacts } from "../../domain/classify";
import { settingsOf } from "../../domain/ops";
import { normalizeTag } from "../../domain/rules";
import { fitOf, isAutoplaying } from "../../domain/schema";
import type { AlbumCard } from "../../erome/list-page";
import { Icon } from "../../ui/icon";
import { toggleFit } from "../actions";
import { buildAlbumViews } from "../album-view";
import { enterFullscreen, useFullscreenExit } from "../fullscreen";
import type { Shell } from "../shell";
import type { AlbumLoad } from "../use-album";
import { Caption, ClipLine, Rail, ReelTop, SoundPill } from "./ReelControls";
import { ReelSheets } from "./ReelSheets";
import { ReelSlide, useShapes } from "./ReelSlide";
import { Scrubber } from "./Scrubber";
import { cardOf, hasClipsAndPhotos, slideOf, slidesFor } from "./slides";
import { useGestures } from "./use-gestures";
import { usePlayer } from "./use-player";
import { useQueueOutcome } from "./use-queue-outcome";
import { useReelKeys } from "./use-reel-keys";
import { useSnapScroll } from "./use-snap-scroll";
import { useSound } from "./use-sound";
import type { Sound } from "./use-sound";

type Props = {
  shell: Shell;
  load: AlbumLoad;
  /** What a list showed of the album, `null` on the album's own page. */
  card: AlbumCard | null;
  /** The album this reel showed before, which scrolling up leads back to. */
  previous: AlbumCard | null;
  following: AlbumCard | null;
  onPrevious: () => void;
  /** Moves on to `following`. */
  onNext: () => void;
  /**
   * The clip or photo to open at, by its place in the album, and where the reel reports the one
   * on screen.
   */
  startClip: number;
  onClip: (clip: number) => void;
  /** Whether this stop of the trail has already taken its album off Next Up. */
  hasLeftQueue: boolean;
  onLeftQueue: () => void;
  /** The albums of the list below, `null` on the album's own page. */
  albums: readonly AlbumFacts[] | null;
  onRetry: () => void;
};

/** The uploader's tags, each once, as rules and searches use them. */
function tagsOf(load: AlbumLoad): string[] {
  if (load.status !== "ready") return [];
  return [...new Set(load.album.tags.map(normalizeTag))].filter(Boolean);
}

type AlbumReelProps = Props & {
  sound: Sound;
  /** What the Photos pill was last set to, `null` while it was not touched. */
  photoChoice: boolean | null;
  onPhotoChoice: (withPhotos: boolean) => void;
};

/** One album. The next one starts from scratch; what outlives an album sits in `Reel`. */
function AlbumReel(props: AlbumReelProps) {
  const { shell, load, card, previous, following, sound } = props;
  const { state, sheet, albumId } = shell;
  const settings = settingsOf(state);
  // "Only albums with videos" also means only the videos of an album, until the pill says more.
  const withPhotos = props.photoChoice ?? !settings.videosOnly;
  const root = useRef<HTMLElement>(null);
  const player = usePlayer();
  const shapes = useShapes();
  // An album queued while the end card is up is offered there, never started by itself.
  const [hasEnded, setEnded] = useState(false);
  const ahead = hasEnded ? null : following;
  const slides = useMemo(
    () => slidesFor(load, { previous, following: ahead }, withPhotos),
    [load, previous, ahead, withPhotos],
  );
  const clipCount = slides.filter(({ kind }) => kind === "media").length;
  /** Slides before the album's first own one. */
  const lead = previous ? 1 : 0;
  const [start] = useState(() => Math.max(lead, slideOf(slides, props.startClip)));
  const { scroller, index, settled, goTo, step, jumpTo } = useSnapScroll(slides.length, start);
  const clip = index - lead;
  const tags = useMemo(() => tagsOf(load), [load]);

  const album = load.status === "ready" ? load.album : null;
  const view = useMemo(
    () => album && buildAlbumViews([cardOf(album, card)], state, 0)[0],
    [album, card, state],
  );
  const active = slides[index];
  const item = active?.kind === "media" ? active.item : null;
  const shape = item && shapes.shapeOf(item);

  useEffect(() => root.current?.focus({ preventScroll: true }), []);

  const resting = slides[settled]?.kind;
  useEffect(() => {
    if (resting === "previous") props.onPrevious();
    if (resting === "next") props.onNext();
    if (resting === "end") setEnded(true);
  }, [resting]);
  useEffect(() => {
    if (active?.kind === "media") props.onClip(active.id);
  }, [item]);
  const { hasLeftQueue, onLeftQueue } = props;
  useQueueOutcome({ shell, load, clip, item, video: player.video, hasLeftQueue, onLeftQueue });

  const togglePhotos = () => {
    if (active?.kind !== "media") return;
    const next = slidesFor(load, { previous, following: ahead }, !withPhotos);
    props.onPhotoChoice(!withPhotos);
    jumpTo(slideOf(next, active.id));
  };

  /** Starting over by hand rather than with `loop`, so that a clip still counts as played. */
  const finishClip = (at: number, video: HTMLVideoElement) => {
    if (isAutoplaying(settings)) goTo(at + 1);
    else video.play().catch(() => undefined);
  };

  const gestures = useGestures({
    onTap: player.toggle,
    onSeek: player.seekBy,
    onHold: player.speedUp,
  });
  useReelKeys(root, sheet === null, {
    ArrowDown: () => step(1),
    ArrowUp: () => step(-1),
    ArrowLeft: () => player.seekBy(-TAP_SEEK_S),
    ArrowRight: () => player.seekBy(TAP_SEEK_S),
    " ": player.toggle,
    m: sound.onMute,
    Escape: shell.leaveAlbum,
  });

  const classes = [
    "bo-reel",
    sheet && "has-sheet",
    player.isScrubbing && "is-scrubbing",
    !item && "is-end",
    shape === "landscape" && "is-landscape",
  ];
  const { feedback } = player;

  return (
    <>
      <section
        ref={root}
        class={classes.filter(Boolean).join(" ")}
        aria-label="Reel"
        tabIndex={-1}
        inert={sheet !== null}
      >
        <div class="bo-reel-stage" {...gestures}>
          <div ref={scroller} class="bo-reel-scroller">
            {slides.map((slide, at) => {
              // By item, so that a clip plays on while photos come and go around it.
              const key = slide.kind === "media" ? slide.id : slide.kind;
              return (
                <div key={key} class="bo-slide">
                  {Math.abs(at - index) <= 1 && (
                    <ReelSlide
                      {...props}
                      slide={slide}
                      seed={`${albumId}-${key}`}
                      distance={at - index}
                      shapes={shapes}
                      player={player}
                      onEnded={(video) => finishClip(at, video)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div class="bo-reel-scrim" />
        {feedback && (
          <div key={feedback.key} class={`bo-feedback is-${feedback.side}`}>
            {feedback.text}
          </div>
        )}
        {player.video && !player.isPlaying && !player.isScrubbing && !sheet && (
          <div class="bo-paused">
            <Icon name="play" size={34} isFilled />
          </div>
        )}
        {view && item && (
          <div class="bo-reel-chrome">
            <Caption shell={shell} view={view} tags={tags} />
            <Rail shell={shell} view={view} sound={sound} />
            {sound.isSilenced && item.kind === "clip" && <SoundPill onMute={sound.onMute} />}
            <ClipLine
              shell={shell}
              position={clip + 1}
              count={clipCount}
              following={following}
              onNext={() => {
                enterFullscreen();
                props.onNext();
              }}
            />
            {item.kind === "clip" && (
              <Scrubber video={player.video} onScrubbing={player.setScrubbing} />
            )}
          </div>
        )}
        <ReelTop
          shell={shell}
          fit={shape && fitOf(settings)[shape]}
          isClip={item?.kind === "clip"}
          photos={album && item && hasClipsAndPhotos(album.media) ? withPhotos : null}
          onPhotos={togglePhotos}
          onFit={() => shape && shell.run(toggleFit(state, shape))}
        />
      </section>
      {album && view && (
        <ReelSheets
          shell={shell}
          album={album}
          view={view}
          albums={props.albums ?? [view.facts]}
          tags={tags}
        />
      )}
    </>
  );
}

export function Reel(props: Props) {
  const sound = useSound(props.shell.albumId);
  const [photoChoice, setPhotoChoice] = useState<boolean | null>(null);
  useFullscreenExit(props.shell.leaveAlbum);
  return (
    <div class="bo-reel-layer">
      <AlbumReel
        key={props.shell.albumId}
        {...props}
        sound={sound}
        photoChoice={photoChoice}
        onPhotoChoice={setPhotoChoice}
      />
    </div>
  );
}
