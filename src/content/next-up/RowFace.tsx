/** The tappable part of a row in Next Up and its History: picture, name and one line about it. */

import type { ComponentChildren } from "preact";
import type { AlbumMeta } from "../../domain/schema";
import { Icon } from "../../ui/icon";
import { counted } from "../album-view";
import type { Labels } from "../labels";

/** A link brings no title along, so until a page shows one the album goes by its id. */
export function albumName(labels: Labels, id: string, meta: AlbumMeta | undefined): string {
  return labels.title(id, meta?.title || `Album ${id}`);
}

function countBadge(meta: AlbumMeta | undefined): string | null {
  if (meta?.videos) return counted(meta.videos, "clip");
  return meta?.images ? counted(meta.images, "photo") : null;
}

type FaceProps = { labels: Labels; onOpen: () => void; children: ComponentChildren };

export function AlbumFace(props: FaceProps & { id: string; meta: AlbumMeta | undefined }) {
  const { labels, id, meta } = props;
  const name = albumName(labels, id, meta);
  const badge = countBadge(meta);
  return (
    <button type="button" class="bo-queue-main" aria-label={`Play ${name}`} onClick={props.onOpen}>
      <span class={`bo-thumb is-wide${meta?.cover ? "" : " is-icon"}`}>
        {meta?.cover ? (
          <img src={labels.image(id, meta.cover)} alt="" loading="lazy" />
        ) : (
          <Icon name="play" size={20} />
        )}
        {badge && <small>{badge}</small>}
      </span>
      <span class="bo-row-text">
        <b>{name}</b>
        {props.children}
      </span>
    </button>
  );
}

export function ProfileFace(props: FaceProps & { name: string }) {
  const { labels } = props;
  const name = labels.creator(props.name);
  return (
    <button type="button" class="bo-queue-main" aria-label={`Open ${name}`} onClick={props.onOpen}>
      <span class="bo-thumb is-face is-icon">
        <Icon name="people" size={22} />
      </span>
      <span class="bo-row-text">
        <b>{name}</b>
        {props.children}
      </span>
    </button>
  );
}
