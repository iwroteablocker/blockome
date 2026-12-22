/** Next Up: albums to watch, profiles to browse, and the history of what left either list. */

import { useMemo, useState } from "preact/hooks";
import { queueOf, settingsOf } from "../../domain/ops";
import { profileKey, shuffle } from "../../domain/queue";
import { isSkippingOpened } from "../../domain/schema";
import { Icon } from "../../ui/icon";
import { Button, Chip, EmptyState, Segmented } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { patchNextUp, removeQueued } from "../actions";
import { cardDetail } from "../album-view";
import { sheetSize } from "../shell";
import type { QueueTab, Shell } from "../shell";
import { agoText } from "./ago";
import { HistoryTab } from "./HistoryTab";
import { nextQueued, queuedRows } from "./next-up";
import { openQueuedProfile } from "./opened-profile";
import { albumName, AlbumFace, ProfileFace } from "./RowFace";
import { SortableRows } from "./SortableRows";

type ListTab = Exclude<QueueTab, "history">;

const EMPTY: Record<ListTab, { title: string; detail: string }> = {
  albums: {
    title: "No albums queued",
    detail: "Tap + on any album, or bring in your open tabs.",
  },
  profiles: {
    title: "No profiles queued",
    detail: "Tap Next Up beside a creator, or bring in your open tabs.",
  },
};

function AlbumsTab({ shell }: { shell: Shell }) {
  const { state, labels, run } = shell;
  const queued = useMemo(() => queuedRows(state, labels), [state]);
  const rows = queued.map(({ row: { id, meta }, view, passedOver }) => {
    // A line each: side by side they do not fit beside three buttons on a phone.
    const about = [labels.creator(view.card.creator), cardDetail(view.card)].filter(Boolean);
    return {
      key: id,
      name: albumName(labels, id, meta),
      isPassedOver: passedOver !== null,
      content: (
        <AlbumFace labels={labels} id={id} meta={meta} onOpen={() => shell.playQueued(id)}>
          {passedOver !== null ? (
            <small>{passedOver}</small>
          ) : about.length > 0 ? (
            about.map((line) => <small key={line}>{line}</small>)
          ) : (
            <small class="is-note">Details show once a page has them</small>
          )}
        </AlbumFace>
      ),
    };
  });
  return (
    <SortableRows
      rows={rows}
      onOrder={(keys) =>
        run({ op: { type: "queueOrder", list: "albums", keys }, text: "Next Up reordered" })
      }
      onRemove={(id) => run(removeQueued([id], []))}
    />
  );
}

function ProfilesTab({ shell }: { shell: Shell }) {
  const { state, labels, run } = shell;
  const rows = queueOf(state).profiles.map((row) => ({
    key: profileKey(row.name),
    name: labels.creator(row.name),
    content: (
      <ProfileFace
        labels={labels}
        name={row.name}
        onOpen={() => openQueuedProfile(shell, row.name)}
      >
        <small>Queued {agoText(row.at, Date.now())}</small>
      </ProfileFace>
    ),
  }));
  return (
    <SortableRows
      rows={rows}
      onOrder={(keys) =>
        run({ op: { type: "queueOrder", list: "profiles", keys }, text: "Next Up reordered" })
      }
      onRemove={(name) => run(removeQueued([], [name]))}
    />
  );
}

function QueueModes({ shell }: { shell: Shell }) {
  const { state, run } = shell;
  const queue = queueOf(state);
  const settings = settingsOf(state);
  const isRandom = settings.nextUp.random;
  const isSkipping = isSkippingOpened(settings);
  return (
    <div class="bo-queue-modes">
      <Chip
        icon="shuffle"
        onPress={() => run({ op: shuffle(queue, "albums", Math.random), text: "Shuffled" })}
      >
        Shuffle
      </Chip>
      <Chip
        icon="dice"
        isOn={isRandom}
        onPress={() => run(patchNextUp(state, { random: !isRandom }))}
      >
        Random next
      </Chip>
      <Chip
        icon="skip"
        isOn={isSkipping}
        onPress={() => run(patchNextUp(state, { skipOpened: !isSkipping }))}
      >
        Skip opened
      </Chip>
    </div>
  );
}

function Footer(props: { shell: Shell; tab: QueueTab; onTab: (tab: QueueTab) => void }) {
  const { shell, tab } = props;
  if (tab === "history") {
    return (
      <Button tone="primary" onPress={() => props.onTab("albums")}>
        Back to the queue
      </Button>
    );
  }
  if (tab === "profiles") {
    const [next] = queueOf(shell.state).profiles;
    return (
      <Button
        tone="primary"
        icon="chevronRight"
        isDisabled={!next}
        onPress={() => next && openQueuedProfile(shell, next.name)}
      >
        Open the next profile
      </Button>
    );
  }
  const next = nextQueued(shell.state, shell.albumId);
  return (
    <Button
      tone="primary"
      icon="play"
      isDisabled={!next}
      onPress={() => next && shell.playQueued(next.id)}
    >
      Play Next Up
    </Button>
  );
}

export function NextUpSheet({ shell, startTab }: { shell: Shell; startTab: QueueTab | undefined }) {
  const { albums, profiles } = queueOf(shell.state);
  const [tab, setTab] = useState<QueueTab>(
    startTab ?? (albums.length === 0 && profiles.length > 0 ? "profiles" : "albums"),
  );
  const openImport = () => shell.openSheet({ type: "import" });
  const isEmpty = tab !== "history" && queueOf(shell.state)[tab].length === 0;
  return (
    <Sheet
      title="Next Up"
      size={sheetSize(shell)}
      onClose={shell.closeSheet}
      action={
        <button type="button" class="bo-import-button" onClick={openImport}>
          <Icon name="import" size={17} />
          Import
        </button>
      }
      toolbar={
        <>
          <Segmented
            label="Next Up list"
            value={tab}
            options={[
              { value: "albums", label: "Albums", count: albums.length },
              { value: "profiles", label: "Profiles", count: profiles.length },
              { value: "history", label: "History" },
            ]}
            onChange={setTab}
          />
          {tab === "albums" && <QueueModes shell={shell} />}
        </>
      }
      footer={<Footer shell={shell} tab={tab} onTab={setTab} />}
    >
      {tab === "albums" && <AlbumsTab shell={shell} />}
      {tab === "profiles" && <ProfilesTab shell={shell} />}
      {tab === "history" && <HistoryTab shell={shell} />}
      {isEmpty && (
        <EmptyState {...EMPTY[tab]}>
          <Button icon="import" onPress={openImport}>
            Import open tabs
          </Button>
        </EmptyState>
      )}
    </Sheet>
  );
}
