/** The Library: one list of collections, the user's own tags, starred creators, and the backup. */

import { useState } from "preact/hooks";
import { collectionState, isGone } from "../../domain/collection-sync";
import { keptAlbums, starredShelf, tagShelf } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import type { Library, LocalCollection } from "../../domain/schema";
import { Icon } from "../../ui/icon";
import {
  Chip,
  EmptyState,
  IconButton,
  PersonRow,
  SectionHeader,
  SyncBadge,
  TextButton,
} from "../../ui/primitives";
import {
  isProfileQueued,
  queueProfiles,
  togglePinnedTag,
  toggleQueuedProfile,
  toggleStarredCreator,
} from "../actions";
import { counted } from "../album-view";
import { SettingsButton } from "../SettingsButton";
import type { Shell } from "../shell";
import { shuffleIntoQueue } from "./shuffle";

type Section = "collections" | "tags" | "creators";

const SECTIONS = [
  { value: "collections", label: "Collections" },
  { value: "tags", label: "Tags" },
  { value: "creators", label: "Creators" },
] as const satisfies { value: Section; label: string }[];

const MOSAIC_SIZE = 3;

function coversOf(library: Library, albums: readonly string[]): string[] {
  return albums.filter((id) => !isGone(library, id)).slice(0, MOSAIC_SIZE);
}

function CollectionTile({ shell, collection }: { shell: Shell; collection: LocalCollection }) {
  const { labels } = shell;
  const library = libraryOf(shell.state);
  const { id, albums } = collection;
  const name = labels.collection(collection.name);
  const covers = coversOf(library, albums);
  return (
    <article class="bo-collection">
      <button type="button" onClick={() => shell.openPlace({ kind: "collection", id })}>
        {covers.length > 0 ? (
          <span class="bo-mosaic">
            {covers.map((albumId) => (
              <img
                key={albumId}
                src={labels.image(albumId, library.albumMeta[albumId]?.cover ?? null)}
                alt=""
              />
            ))}
          </span>
        ) : (
          <span class="bo-mosaic is-empty">
            <Icon name={albums.length > 0 ? "archive" : "bookmark"} size={34} />
          </span>
        )}
        <b>
          {name} <i>{albums.length}</i>
        </b>
        <SyncBadge state={collectionState(library, collection)} />
      </button>
      {covers.length > 0 && (
        <span class="bo-collection-play">
          <IconButton
            icon="shuffle"
            size={18}
            label={`Shuffle ${name} into Next Up`}
            onMedia
            onPress={() => void shuffleIntoQueue(shell, { collection: { on: "device", id } })}
          />
        </span>
      )}
    </article>
  );
}

function Collections({ shell }: { shell: Shell }) {
  const { collections } = libraryOf(shell.state);
  return (
    <section aria-label="Collections">
      <SectionHeader title="Collections" icon="bookmark" detail="As saved from this phone" />
      {collections.length === 0 && (
        <EmptyState
          title="No collections yet"
          detail="Save an album and it shows up here, with a copy of its details on this phone."
        />
      )}
      <div class="bo-shelf-grid">
        {collections.map((collection) => (
          <CollectionTile key={collection.id} shell={shell} collection={collection} />
        ))}
      </div>
    </section>
  );
}

function Tags({ shell }: { shell: Shell }) {
  const { state, labels } = shell;
  const library = libraryOf(state);
  const shelf = tagShelf(library);
  return (
    <section aria-label="Tags">
      <SectionHeader title="Tags" icon="tag" detail="Your own labels" />
      {shelf.length === 0 && (
        <p class="bo-sheet-note">Tag an album in its Save sheet to group it your own way.</p>
      )}
      <ul class="bo-row-list">
        {shelf.map(({ tag, albums }) => {
          const [first] = coversOf(library, albums);
          return (
            <li key={tag}>
              <button type="button" onClick={() => shell.openPlace({ kind: "tag", tag })}>
                <span class={`bo-thumb is-small${first ? "" : " is-icon"}`}>
                  {first ? (
                    <img
                      src={labels.image(first, library.albumMeta[first]?.cover ?? null)}
                      alt=""
                    />
                  ) : (
                    <Icon name="archive" size={18} />
                  )}
                </span>
                <span class="bo-row-text">
                  <b>{labels.word(tag)}</b>
                  <small>{counted(albums.length, "album")}</small>
                </span>
              </button>
              {first && (
                <IconButton
                  icon="shuffle"
                  size={19}
                  label={`Shuffle ${labels.word(tag)} into Next Up`}
                  onPress={() => void shuffleIntoQueue(shell, { tag })}
                />
              )}
            </li>
          );
        })}
      </ul>
      {library.pinnedTags.length > 0 && (
        <>
          <SectionHeader title="Pinned searches" detail="Tap to search, star to unpin" />
          <ul class="bo-row-list">
            {library.pinnedTags.map((tag) => (
              <li key={tag}>
                <button
                  type="button"
                  onClick={() => shell.goTo({ kind: "search", query: tag, sort: "best" })}
                >
                  <Icon name="search" size={18} />
                  <span class="bo-row-text">
                    <b>{labels.word(tag)}</b>
                  </span>
                </button>
                <IconButton
                  icon="star"
                  isActive
                  label={`Unpin ${labels.word(tag)}`}
                  onPress={() => shell.run(togglePinnedTag(state, tag))}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Creators({ shell }: { shell: Shell }) {
  const { state, labels, run } = shell;
  const creators = starredShelf(libraryOf(state));
  const waiting = creators.filter(({ name }) => !isProfileQueued(state, name));
  const queueAll = () => run(queueProfiles(waiting.map(({ name }) => name)));
  return (
    <section aria-label="Creators">
      <SectionHeader title="Creators" icon="star" detail="Starred">
        {waiting.length > 0 && <TextButton onPress={queueAll}>Queue all</TextButton>}
      </SectionHeader>
      {creators.length === 0 && (
        <p class="bo-sheet-note">Star a creator on their page and they stay here.</p>
      )}
      {creators.map(({ name, count }) => (
        <PersonRow
          key={name}
          name={labels.creator(name)}
          avatar={null}
          detail={count > 0 ? `${counted(count, "album")} saved` : "Starred"}
          isQueued={isProfileQueued(state, name)}
          isStarred
          onOpen={() => shell.goTo({ kind: "profile", name, tab: "all" })}
          onQueue={() => run(toggleQueuedProfile(state, name))}
          onStar={() => run(toggleStarredCreator(state, name))}
        />
      ))}
    </section>
  );
}

export function LibraryScreen({ shell }: { shell: Shell }) {
  const [only, setOnly] = useState<Section | null>(null);
  const library = libraryOf(shell.state);
  const kept = keptAlbums(library);
  const gone = kept.filter((id) => isGone(library, id)).length;
  const isShown = (section: Section) => only === null || only === section;
  return (
    <div class="bo-page">
      <header class="bo-library-header">
        <div class="bo-library-title">
          <h1>Library</h1>
          <SettingsButton />
        </div>
        <div class="bo-chip-scroller">
          {SECTIONS.map(({ value, label }) => (
            <Chip
              key={value}
              isOn={only === value}
              onPress={() => setOnly(only === value ? null : value)}
            >
              {label}
            </Chip>
          ))}
        </div>
      </header>
      <button
        type="button"
        class="bo-backup-row"
        onClick={() => shell.openSheet({ type: "backup" })}
      >
        <Icon name="phone" size={20} />
        <span class="bo-row-text">
          <b>Backed up on this phone</b>
          <small>
            {counted(kept.length, "album")}, {gone} no longer on Erome
          </small>
        </span>
        <Icon name="chevronRight" size={18} />
      </button>
      {isShown("collections") && <Collections shell={shell} />}
      {isShown("tags") && <Tags shell={shell} />}
      {isShown("creators") && <Creators shell={shell} />}
    </div>
  );
}
