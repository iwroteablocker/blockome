/** The Library: collections, saved, liked and reposted, own tags, starred creators, and the backup. */

import { useState } from "preact/hooks";
import { isGone } from "../../domain/collection-sync";
import { keptAlbums, tagShelf } from "../../domain/library-query";
import { libraryOf, syncOf } from "../../domain/ops";
import { areStarsLinked, stageOf } from "../../domain/sync";
import type { AccountList } from "../../domain/sync";
import { Icon } from "../../ui/icon";
import { Chip, EmptyState, IconButton, SectionHeader } from "../../ui/primitives";
import { togglePinnedTag } from "../actions";
import { counted } from "../album-view";
import { agoText } from "../next-up/ago";
import { SettingsButton } from "../SettingsButton";
import type { Shell } from "../shell";
import { CreatorShelf } from "./CreatorShelf";
import { CollectionTile, coversOf, AccountTile } from "./ShelfTile";
import { shuffleIntoQueue } from "./shuffle";

type Section = "collections" | "tags" | "creators";

const SECTIONS = [
  { value: "collections", label: "Collections" },
  { value: "tags", label: "Tags" },
  { value: "creators", label: "Creators" },
] as const satisfies { value: Section; label: string }[];

function Collections({ shell }: { shell: Shell }) {
  const { collections } = libraryOf(shell.state);
  return (
    <section aria-label="Collections">
      <SectionHeader title="Collections" icon="bookmark" detail="Here and on Erome" />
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

const ACCOUNT_LISTS: readonly AccountList[] = ["saved", "liked", "reposted"];

/** Before the first sync an empty shelf would only say that nobody has looked yet. */
function AccountShelves({ shell }: { shell: Shell }) {
  const library = libraryOf(shell.state);
  const isSynced = areStarsLinked(syncOf(shell.state));
  const lists = ACCOUNT_LISTS.filter((list) => isSynced || library[list]?.length);
  if (lists.length === 0) return null;
  return (
    <section aria-label="Saved, liked and reposted">
      <SectionHeader title="Saved, liked and reposted" icon="heart" detail="On Erome" />
      <div class="bo-shelf-grid">
        {lists.map((list) => (
          <AccountTile key={list} shell={shell} list={list} />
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

/** The sheet behind this row holds both the backup and the sync. */
function syncText(shell: Shell): string {
  const { run, last } = syncOf(shell.state);
  if (shell.sync.isRunning) return `Syncing with Erome: ${run ? stageOf(run) : "starting"}`;
  if (run) return "Sync with Erome stopped";
  return last ? `Synced with Erome ${agoText(last.at, Date.now())}` : "Not synced with Erome yet";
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
          <small>{syncText(shell)}</small>
        </span>
        <Icon name="chevronRight" size={18} />
      </button>
      {isShown("collections") && <Collections shell={shell} />}
      {isShown("collections") && <AccountShelves shell={shell} />}
      {isShown("tags") && <Tags shell={shell} />}
      {isShown("creators") && <CreatorShelf shell={shell} />}
    </div>
  );
}
