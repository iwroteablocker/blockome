/** One slide of the reel: a clip or photo in the box its shape leaves it, or a card. */

import { useState } from "preact/hooks";
import { settingsOf } from "../../domain/ops";
import { fitOf } from "../../domain/schema";
import type { AlbumMedia, MediaShape } from "../../erome/album-page";
import type { AlbumCard } from "../../erome/list-page";
import type { Shell } from "../shell";
import type { AlbumLoad } from "../use-album";
import { PhotoClip, VideoClip } from "./Clip";
import { CoverSlide, EndCard, FailureCard } from "./ReelCards";
import type { Slide } from "./slides";
import type { Player } from "./use-player";
import type { Sound } from "./use-sound";

/** The file's own shape once it is known, until then what the page announced. */
export function useShapes() {
  const [found, setFound] = useState<Record<string, MediaShape>>({});
  return {
    shapeOf: (item: AlbumMedia): MediaShape => found[item.url] ?? item.shape ?? "portrait",
    learn: (item: AlbumMedia, shape: MediaShape) =>
      setFound((known) => ({ ...known, [item.url]: shape })),
  };
}

/** `distance` is how many slides below the one on screen this one lies. */
export function ReelSlide(props: {
  shell: Shell;
  load: AlbumLoad;
  /** What a list showed of the album, to hold the screen while it loads. */
  card: AlbumCard | null;
  following: AlbumCard | null;
  onNext: () => void;
  onRetry: () => void;
  slide: Slide;
  seed: string;
  distance: number;
  shapes: ReturnType<typeof useShapes>;
  player: Player;
  sound: Sound;
  onEnded: (video: HTMLVideoElement) => void;
}) {
  const { shell, slide, distance, shapes, player } = props;
  switch (slide.kind) {
    case "loading":
      return <CoverSlide shell={shell} card={props.card} lead="Loading" />;
    case "failed":
      return (
        <FailureCard
          shell={shell}
          reason={slide.reason}
          onRetry={props.onRetry}
          onNext={props.following && props.onNext}
        />
      );
    case "previous":
      return <CoverSlide shell={shell} card={slide.card} lead="Back to:" />;
    case "next":
      return <CoverSlide shell={shell} card={slide.card} lead="Next:" />;
    case "end": {
      const creator = props.load.status === "ready" ? props.load.album.creator : null;
      return (
        <EndCard
          shell={shell}
          creator={creator?.name ?? null}
          onNext={props.following && props.onNext}
        />
      );
    }
    case "media": {
      const shape = shapes.shapeOf(slide.item);
      const Media = slide.item.kind === "clip" ? VideoClip : PhotoClip;
      return (
        <div class={`bo-clip-box is-${shape} is-${fitOf(settingsOf(shell.state))[shape]}`}>
          <Media
            item={slide.item}
            seed={props.seed}
            labels={shell.labels}
            isActive={distance === 0}
            isAhead={distance > 0}
            isRunning={distance === 0 && player.isRunning}
            isMuted={props.sound.isMuted}
            isLooping={shell.sheet !== null}
            onShape={(found) => shapes.learn(slide.item, found)}
            onVideo={player.setVideo}
            onEnded={props.onEnded}
            onStopped={player.stop}
            onSilenced={props.sound.onSilenced}
          />
        </div>
      );
    }
  }
}
