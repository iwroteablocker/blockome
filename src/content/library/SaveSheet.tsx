/** Save: Like and Repost, the one list of collections with where each save stands, and tags. */

import { useState } from "preact/hooks";
import { collectionState, findCollection, isGone } from "../../domain/collection-sync";
import { DEVICE_COLLECTION } from "../../domain/library";
import { tagShelf } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import type { LocalCollection } from "../../domain/schema";
import type { Reaction, Reactions } from "../../erome/reactions";
import type { IconName } from "../../ui/icon";
import { Button, CheckRow, Chip, SectionHeader, TextButton, ToggleTile } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { toggleAlbumTag } from "../actions";
import type { AlbumView } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { FAILURE_REASONS, useReactions, useSave } from "./use-save";
import type { Link } from "./use-save";

const NAME_MAX_LENGTH = 40;

const TILES: { reaction: Reaction; icon: IconName; off: string; on: string; detail: string }[] = [
  { reaction: "like", icon: "heart", off: "Like", on: "Liked", detail: "On Erome" },
  { reaction: "repost", icon: "repost", off: "Repost", on: "Reposted", detail: "On your profile" },
];

function ReactionTiles(props: { shell: Shell; albumId: string; shown: Reactions | null }) {
  const { reactions, busy, toggle } = useReactions(props.shell, props.albumId, props.shown);
  return (
    <div class="bo-tile-pair">
      {TILES.map(({ reaction, icon, off, on, detail }) => {
        const isOn = reactions?.[reaction] ?? false;
        return (
          <ToggleTile
            key={reaction}
            icon={icon}
            title={isOn ? on : off}
            detail={busy === reaction ? "Asking Erome" : detail}
            isOn={isOn}
            onPress={() => busy === null && toggle(reaction)}
          />
        );
      })}
    </div>
  );
}

/** "New" turns into a field in place; an empty name just closes it again. */
function NewEntry(props: { field: string; onCreate: (name: string) => void }) {
  const [isOpen, setOpen] = useState(false);
  if (!isOpen) {
    return (
      <TextButton label={`New: ${props.field}`} onPress={() => setOpen(true)}>
        New
      </TextButton>
    );
  }
  const submit = (event: Event) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget as HTMLFormElement).get("name")).trim();
    if (name) props.onCreate(name);
    setOpen(false);
  };
  return (
    <form class="bo-new-entry" onSubmit={submit}>
      <input
        ref={(input) => input?.focus({ preventScroll: true })}
        name="name"
        maxLength={NAME_MAX_LENGTH}
        autocomplete="off"
        enterkeyhint="done"
        placeholder={props.field}
        aria-label={props.field}
      />
      <button type="submit" class="bo-text-button">
        Add
      </button>
    </form>
  );
}

function LinkNote({ link }: { link: Link }) {
  if (link === null || link === "ok") return null;
  return (
    <p class="bo-sheet-note" role="status">
      {FAILURE_REASONS[link]} Saves stay on this phone until you send them from the Library.
    </p>
  );
}

function Collections({ shell, view }: { shell: Shell; view: AlbumView }) {
  const { state, labels } = shell;
  const albumId = view.card.id;
  const library = libraryOf(state);
  const { link, sending, toggle, create } = useSave(shell, view);
  const holds = ({ albums }: LocalCollection) => albums.includes(albumId);
  // Fixed while the sheet is open, so that no row moves away from under a finger.
  const [onTop] = useState(() => library.collections.filter(holds).map(({ id }) => id));
  const rank = ({ id }: LocalCollection) => (onTop.includes(id) ? 0 : 1);
  const rows = [...library.collections].sort((left, right) => rank(left) - rank(right));

  return (
    <section aria-label="Collections">
      <SectionHeader title="Collections" icon="bookmark">
        <NewEntry field="Collection name" onCreate={create} />
      </SectionHeader>
      <LinkNote link={link} />
      {rows.map((collection) => {
        const cover = collection.albums.find((id) => !isGone(library, id));
        const isSending = sending.some(
          (id) => id === collection.name || findCollection(library, id) === collection,
        );
        return (
          <CheckRow
            key={collection.id}
            {...(cover
              ? { cover: labels.image(cover, library.albumMeta[cover]?.cover ?? null) }
              : {})}
            title={labels.collection(collection.name)}
            count={collection.albums.length}
            isChecked={holds(collection)}
            sync={isSending ? "syncing" : collectionState(library, collection)}
            onPress={() => toggle(collection, !holds(collection))}
          />
        );
      })}
      {rows.length === 0 && link !== null && (
        <CheckRow
          title={DEVICE_COLLECTION.name}
          count={0}
          isChecked={false}
          sync={sending.length > 0 ? "syncing" : "waiting"}
          onPress={() => create(DEVICE_COLLECTION.name)}
        />
      )}
    </section>
  );
}

function Tags({ shell, view }: { shell: Shell; view: AlbumView }) {
  const { state, labels, run } = shell;
  return (
    <section aria-label="Tags">
      <SectionHeader title="Tags" icon="tag" detail="Your own labels">
        <NewEntry field="Tag name" onCreate={(tag) => run(toggleAlbumTag(view, tag, true))} />
      </SectionHeader>
      <div class="bo-chip-wrap">
        {tagShelf(libraryOf(state)).map(({ tag, albums }) => {
          const isOn = albums.includes(view.card.id);
          return (
            <Chip key={tag} isOn={isOn} onPress={() => run(toggleAlbumTag(view, tag, !isOn))}>
              {labels.word(tag)}
            </Chip>
          );
        })}
      </div>
    </section>
  );
}

/** `reactions` is what the album's own page said, `null` where only its card is known. */
export function SaveSheet(props: { shell: Shell; view: AlbumView; reactions: Reactions | null }) {
  const { shell, view } = props;
  const { id, title, cover } = view.card;
  return (
    <Sheet
      title={`Save ${shell.labels.title(id, title)}`}
      size={sheetSize(shell)}
      onClose={shell.closeSheet}
      lead={
        <span class="bo-thumb is-small">
          <img src={shell.labels.image(id, cover)} alt="" />
        </span>
      }
      footer={
        <Button tone="primary" onPress={shell.closeSheet}>
          Done
        </Button>
      }
    >
      <ReactionTiles shell={shell} albumId={id} shown={props.reactions} />
      <Collections shell={shell} view={view} />
      <Tags shell={shell} view={view} />
    </Sheet>
  );
}
