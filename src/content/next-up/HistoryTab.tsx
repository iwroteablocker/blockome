/** What left Next Up, with a way back in for whatever was skipped or removed by accident. */

import { useState } from "preact/hooks";
import { QUEUE_HISTORY_LIMIT } from "../../config/tunables";
import { queueHistoryOf, queueOf } from "../../domain/ops";
import { queueKeys, rowKey } from "../../domain/queue";
import { leftKey } from "../../domain/queue-history";
import type { LeftRow, QueueOutcome } from "../../domain/schema";
import { Icon } from "../../ui/icon";
import type { IconName } from "../../ui/icon";
import { Chip, EmptyState, SectionHeader, TextButton } from "../../ui/primitives";
import type { Shell } from "../shell";
import { agoText } from "./ago";
import { openQueuedProfile } from "./opened-profile";
import { albumName, AlbumFace, ProfileFace } from "./RowFace";

const OUTCOMES: { value: QueueOutcome; label: string; icon: IconName }[] = [
  { value: "played", label: "Played", icon: "play" },
  { value: "skipped", label: "Skipped", icon: "skip" },
  { value: "removed", label: "Removed", icon: "close" },
];

function Outcome({ entry }: { entry: LeftRow }) {
  const { label, icon } = OUTCOMES.find(({ value }) => value === entry.outcome) as {
    label: string;
    icon: IconName;
  };
  const isOpenedProfile = entry.list === "profiles" && entry.outcome === "played";
  return (
    <small class={`bo-outcome is-${entry.outcome}`}>
      <Icon name={icon} size={12} />
      {isOpenedProfile ? "Opened" : label} {agoText(entry.at, Date.now())}
    </small>
  );
}

function HistoryRow({ shell, entry }: { shell: Shell; entry: LeftRow }) {
  const { state, labels, run } = shell;
  const isQueued = queueKeys(queueOf(state), entry.list).includes(rowKey(entry.row));
  const name =
    entry.list === "albums"
      ? albumName(labels, entry.row.id, entry.row.meta)
      : labels.creator(entry.row.name);
  /** Queued anew, an album counts as wanted again, so Skip opened lets it play. */
  const requeue = () => {
    const { list, row } = entry;
    const album =
      list === "albums" ? [{ id: row.id, ...(row.meta ? { meta: row.meta } : {}) }] : [];
    run({
      op: {
        type: "queueAdd",
        albums: album,
        profiles: list === "profiles" ? [row.name] : [],
        placement: "end",
      },
      text: "Back in Next Up",
    });
  };
  return (
    <li class="bo-history-row">
      {entry.list === "albums" ? (
        <AlbumFace
          labels={labels}
          id={entry.row.id}
          meta={entry.row.meta}
          onOpen={() => shell.playQueued(entry.row.id)}
        >
          <Outcome entry={entry} />
        </AlbumFace>
      ) : (
        <ProfileFace
          labels={labels}
          name={entry.row.name}
          onOpen={() => openQueuedProfile(shell, entry.row.name)}
        >
          <Outcome entry={entry} />
        </ProfileFace>
      )}
      <Chip
        icon={isQueued ? "check" : "history"}
        isOn={isQueued}
        label={isQueued ? `${name} is in Next Up` : `Re-queue ${name}`}
        onPress={() => !isQueued && requeue()}
      >
        {isQueued ? "Queued" : "Re-queue"}
      </Chip>
    </li>
  );
}

export function HistoryTab({ shell }: { shell: Shell }) {
  const [only, setOnly] = useState<QueueOutcome | null>(null);
  const { entries } = queueHistoryOf(shell.state);
  const shown = entries.filter(({ outcome }) => only === null || outcome === only);
  return (
    <>
      <div class="bo-history-filter" role="group" aria-label="Show">
        <Chip isOn={only === null} onPress={() => setOnly(null)}>
          All
        </Chip>
        {OUTCOMES.map(({ value, label }) => (
          <Chip key={value} isOn={only === value} onPress={() => setOnly(value)}>
            {label}
          </Chip>
        ))}
      </div>
      <ol class="bo-queue">
        {shown.map((entry) => (
          <HistoryRow key={leftKey(entry)} shell={shell} entry={entry} />
        ))}
      </ol>
      {shown.length === 0 && (
        <EmptyState
          title="Nothing here yet"
          detail="Albums and profiles land here when they leave Next Up."
        />
      )}
      {entries.length > 0 && (
        <SectionHeader title={`Last ${QUEUE_HISTORY_LIMIT}`} detail="Kept on this phone">
          <TextButton
            label="Clear the history"
            onPress={() =>
              shell.run({ op: { type: "historyRemove", entries }, text: "History cleared" })
            }
          >
            Clear
          </TextButton>
        </SectionHeader>
      )}
    </>
  );
}
