/** A shelf of the Library as a tile: its first covers, its name and size, and Shuffle. */

import type { ComponentChildren } from "preact";
import { collectionState, isGone } from "../../domain/collection-sync";
import type { LibraryFilter } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import type { Library, LocalCollection } from "../../domain/schema";
import type { AccountList } from "../../domain/sync";
import { Icon } from "../../ui/icon";
import type { IconName } from "../../ui/icon";
import { IconButton, SyncBadge } from "../../ui/primitives";
import type { Place, Shell } from "../shell";
import { ACCOUNT_SHELVES } from "./kept-list";
import { shuffleIntoQueue } from "./shuffle";

const MOSAIC_SIZE = 3;

export function coversOf(library: Library, albums: readonly string[]): string[] {
  return albums.filter((id) => !isGone(library, id)).slice(0, MOSAIC_SIZE);
}

function ShelfTile(props: {
  shell: Shell;
  name: string;
  albums: readonly string[];
  emptyIcon: IconName;
  place: Place;
  filter: LibraryFilter;
  children?: ComponentChildren;
}) {
  const { shell, name, albums, place, filter } = props;
  const library = libraryOf(shell.state);
  const covers = coversOf(library, albums);
  return (
    <article class="bo-collection">
      <button type="button" onClick={() => shell.openPlace(place)}>
        {covers.length > 0 ? (
          <span class="bo-mosaic">
            {covers.map((albumId) => (
              <img
                key={albumId}
                src={shell.labels.image(albumId, library.albumMeta[albumId]?.cover ?? null)}
                alt=""
              />
            ))}
          </span>
        ) : (
          <span class="bo-mosaic is-empty">
            <Icon name={albums.length > 0 ? "archive" : props.emptyIcon} size={34} />
          </span>
        )}
        <b>
          {name} <i>{albums.length}</i>
        </b>
        {props.children}
      </button>
      {covers.length > 0 && (
        <span class="bo-collection-play">
          <IconButton
            icon="shuffle"
            size={18}
            label={`Shuffle ${name} into Next Up`}
            onMedia
            onPress={() => void shuffleIntoQueue(shell, filter)}
          />
        </span>
      )}
    </article>
  );
}

export function CollectionTile(props: { shell: Shell; collection: LocalCollection }) {
  const { shell, collection } = props;
  const { id, name, albums } = collection;
  return (
    <ShelfTile
      shell={shell}
      name={shell.labels.collection(name)}
      albums={albums}
      emptyIcon="bookmark"
      place={{ kind: "collection", id }}
      filter={{ collection: { on: "device", id } }}
    >
      <SyncBadge state={collectionState(libraryOf(shell.state), collection)} />
    </ShelfTile>
  );
}

/** What the user saved, liked or reposted on Erome, the latest first. */
export function AccountTile({ shell, list }: { shell: Shell; list: AccountList }) {
  const { title, icon } = ACCOUNT_SHELVES[list];
  return (
    <ShelfTile
      shell={shell}
      name={title}
      albums={(libraryOf(shell.state)[list] ?? []).toReversed()}
      emptyIcon={icon}
      place={{ kind: "list", list }}
      filter={{ list }}
    />
  );
}
