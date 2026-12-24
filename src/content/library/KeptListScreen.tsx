/** One collection or tag of the Library as a grid, albums Erome has removed included. */

import { collectionState, isDeviceOnly } from "../../domain/collection-sync";
import type { LibraryFilter } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import { sendOp } from "../../platform/messages";
import { Button, EmptyState, IconButton, SyncBadge } from "../../ui/primitives";
import { AlbumGrid } from "../AlbumGrid";
import { canPlay, counted } from "../album-view";
import type { Shell } from "../shell";
import type { KeptList } from "./kept-list";
import { shuffleIntoQueue } from "./shuffle";
import { useSending } from "./use-sending";

export function KeptListScreen({ shell, kept }: { shell: Shell; kept: KeptList }) {
  const { title, collection, views } = kept;
  const { place } = shell;
  const { isSending, send } = useSending(shell);
  const first = views.find(canPlay)?.card.id;
  const isAllGone = views.length > 0 && views.every((view) => view.isGone);
  const filter: LibraryFilter | null = collection
    ? { collection: { on: "device", id: collection.id } }
    : place?.kind === "tag"
      ? { tag: place.tag }
      : null;

  /** Only a collection Erome does not have: any other would be back with its next Save dialog. */
  const deleteCollection = (id: string) => {
    shell.run({ op: { type: "deleteCollection", id }, text: `Deleted ${title}` });
    shell.goBack();
  };

  const sendToErome = async (id: string) => {
    try {
      await sendOp({ type: "scopeCollection", id, isDeviceOnly: false });
      await send();
    } catch (error) {
      shell.notify(`Not sent: ${String(error)}`);
    }
  };

  return (
    <div class="bo-page">
      <header class="bo-title-bar">
        <IconButton icon="chevronLeft" label="Back to the Library" onPress={shell.goBack} />
        <h1>{title}</h1>
        {collection && collection.eromeId === undefined && (
          <IconButton
            icon="close"
            size={20}
            label={`Delete ${title}`}
            onPress={() => deleteCollection(collection.id)}
          />
        )}
      </header>
      <div class="bo-list-detail">
        <span>{counted(views.length, "album")}</span>
        {collection && (
          <SyncBadge
            state={isSending ? "syncing" : collectionState(libraryOf(shell.state), collection)}
          />
        )}
      </div>
      {collection && isDeviceOnly(collection) && first !== undefined && (
        <div class="bo-wide-action">
          <Button icon="synced" onPress={() => void sendToErome(collection.id)}>
            Send to Erome
          </Button>
        </div>
      )}
      {isAllGone ? (
        <p class="bo-sheet-note">
          Erome has removed every album here, so there is nothing to play. Their titles, creators
          and tags stay on this phone: tap one to look for more like it.
        </p>
      ) : (
        <div class="bo-wide-action">
          <Button
            tone="primary"
            icon="play"
            isDisabled={first === undefined}
            onPress={() => first !== undefined && shell.openAlbum(first)}
          >
            Play all
          </Button>
          <Button
            icon="shuffle"
            isDisabled={first === undefined}
            onPress={() => filter && void shuffleIntoQueue(shell, filter)}
          >
            Shuffle into Next Up
          </Button>
        </div>
      )}
      <AlbumGrid shell={shell} owner={null} views={views} />
      {views.length === 0 && (
        <EmptyState title="Empty for now" detail="Save an album here and it shows up." />
      )}
    </div>
  );
}
