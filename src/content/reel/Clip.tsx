/** One clip or photo of the reel, filling the box its shape leaves it. */

import { useEffect, useRef, useState } from "preact/hooks";
import type { AlbumMedia, MediaShape } from "../../erome/album-page";
import { Button } from "../../ui/primitives";
import type { Labels } from "../labels";
import { shapeOf } from "./playback";

export type ClipProps = {
  item: AlbumMedia;
  /** Names the stand-in media of censored builds. */
  seed: string;
  labels: Labels;
  isActive: boolean;
  /** The active clip plays unless the user, a sheet's scrubber or a hidden tab stops it. */
  isRunning: boolean;
  isMuted: boolean;
  /** Plays over and over instead of ending, while a sheet over it is in use. */
  isLooping: boolean;
  /** Clips behind the active one are kept, but no more of them is loaded. */
  isAhead: boolean;
  onShape: (shape: MediaShape) => void;
  onVideo: (change: (current: HTMLVideoElement | null) => HTMLVideoElement | null) => void;
  onEnded: (video: HTMLVideoElement) => void;
  /** Firefox refused to play, or something outside the page paused the clip. */
  onStopped: () => void;
  /** Firefox refused to play with sound, though it may play without. */
  onSilenced: () => void;
};

/**
 * A phone has few video decoders. Only the clip on screen and its neighbours are mounted, and
 * one that leaves gives its decoder and buffer back at once instead of when it is collected.
 */
function unload(video: HTMLVideoElement): void {
  video.pause();
  video.removeAttribute("src");
  video.load();
}

export function VideoClip(props: ClipProps) {
  const { item, seed, labels, isActive, isRunning, isMuted, onVideo } = props;
  const element = useRef<HTMLVideoElement>(null);
  const [hasFailed, setFailed] = useState(false);

  useEffect(() => {
    const video = element.current;
    return () => {
      if (video) unload(video);
    };
  }, []);

  useEffect(() => {
    const video = element.current;
    if (!isActive || !video) return undefined;
    onVideo(() => video);
    // The next clip may have taken over already, so only this one's own claim is given up.
    return () => onVideo((current) => (current === video ? null : current));
  }, [isActive]);

  useEffect(() => {
    const video = element.current;
    if (!video) return;
    video.muted = isMuted;
    if (!isRunning) return video.pause();
    video.play().catch((error: DOMException) => {
      if (error.name !== "NotAllowedError") return;
      if (isMuted) props.onStopped();
      else props.onSilenced();
    });
  }, [isRunning, isMuted]);

  const retry = () => {
    setFailed(false);
    element.current?.load();
    if (isRunning) void element.current?.play().catch(() => undefined);
  };

  return (
    <>
      <video
        ref={element}
        class="bo-clip"
        src={labels.clip(seed, item.url)}
        poster={labels.image(seed, item.poster)}
        preload={isActive || props.isAhead ? "auto" : "metadata"}
        loop={props.isLooping}
        playsInline
        disablePictureInPicture
        onLoadedMetadata={({ currentTarget: video }) =>
          props.onShape(shapeOf(video.videoWidth, video.videoHeight))
        }
        onPause={({ currentTarget: video }) => {
          if (isRunning && !video.ended) props.onStopped();
        }}
        onEnded={({ currentTarget }) => props.onEnded(currentTarget)}
        onError={() => setFailed(true)}
      />
      {hasFailed && (
        <div class="bo-clip-failure" role="status">
          <p>This clip did not load.</p>
          <Button onPress={retry}>Try again</Button>
        </div>
      )}
    </>
  );
}

export function PhotoClip({ item, seed, labels, onShape }: ClipProps) {
  return (
    <img
      class="bo-clip"
      src={labels.image(seed, item.url)}
      alt=""
      draggable={false}
      onLoad={({ currentTarget: image }) =>
        onShape(shapeOf(image.naturalWidth, image.naturalHeight))
      }
    />
  );
}
