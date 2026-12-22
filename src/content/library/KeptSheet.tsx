/** What is left of an album Erome has removed: read-only, with ways to look for more like it. */

import { knownTags } from "../../domain/tag-cache";
import { libraryOf, tagCacheOf } from "../../domain/ops";
import { normalizeTag } from "../../domain/rules";
import { tokenizeTitle } from "../../domain/tokenize";
import { Icon } from "../../ui/icon";
import { Button, SectionHeader, SyncBadge } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { cardDetail, cardFromMeta } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { TagSearch } from "../TagSearch";

export function KeptSheet({ shell, albumId }: { shell: Shell; albumId: string }) {
  const { state, labels, goTo } = shell;
  const library = libraryOf(state);
  const meta = library.albumMeta[albumId];
  const card = cardFromMeta(albumId, meta);
  const tags = [
    ...new Set([
      ...(meta?.tags ?? []).map(normalizeTag),
      ...(knownTags(tagCacheOf(state), library).get(albumId) ?? []),
    ]),
  ].filter(Boolean);
  const holders = library.collections.filter((entry) => entry.albums.includes(albumId));
  const alike = tags[0] ?? tokenizeTitle(card.title)[0];

  return (
    <Sheet
      title={labels.title(albumId, card.title)}
      size={sheetSize(shell)}
      onClose={shell.closeSheet}
      lead={
        <span class="bo-thumb is-small is-icon">
          <Icon name="archive" size={20} />
        </span>
      }
      footer={
        <Button tone="primary" onPress={shell.closeSheet}>
          Done
        </Button>
      }
    >
      <p class="bo-album-meta">
        {[labels.creator(card.creator), cardDetail(card)].filter(Boolean).join(" · ")}
      </p>
      <div class="bo-preserved-note">
        <SyncBadge state="preserved" />
        <p>
          Erome has removed this album, so it cannot play. Its title, creator and tags stay on this
          phone.
        </p>
      </div>
      <div class="bo-wide-action is-sheet">
        <Button
          icon="search"
          isDisabled={alike === undefined}
          onPress={() =>
            alike !== undefined && goTo({ kind: "search", query: alike, sort: "best" })
          }
        >
          Find similar
        </Button>
        {card.creator && (
          <Button
            icon="people"
            onPress={() => goTo({ kind: "profile", name: card.creator, tab: "all" })}
          >
            Open the creator
          </Button>
        )}
      </div>
      <TagSearch shell={shell} tags={tags} />
      {holders.length > 0 && (
        <>
          <SectionHeader title="Saved in" icon="bookmark" />
          <p class="bo-sheet-note">
            {holders.map(({ name }) => labels.collection(name)).join(", ")}
          </p>
        </>
      )}
    </Sheet>
  );
}
