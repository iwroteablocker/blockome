/** The ways around the shell: Browse, Next Up with what waits in it, the Library, and Play. */

import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import { queueOf } from "../domain/ops";
import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { nextQueued } from "./next-up/next-up";
import type { Shell } from "./shell";

function NavItem(props: {
  icon: IconName;
  label: string;
  name?: string;
  isCurrent?: boolean;
  onPress: () => void;
  children?: ComponentChildren;
}) {
  return (
    <button
      type="button"
      class="bo-nav-item"
      aria-label={props.name ?? props.label}
      aria-current={props.isCurrent ? "page" : undefined}
      onClick={props.onPress}
    >
      <span class="bo-nav-icon">
        <Icon name={props.icon} size={23} />
        {props.children}
      </span>
      <small>{props.label}</small>
    </button>
  );
}

/** Plays Next Up in one tap. With nothing to play it opens the queue, which says why. */
function PlayButton({ shell }: { shell: Shell }) {
  const { state, labels } = shell;
  const next = useMemo(() => nextQueued(state, null), [state]);
  return (
    <button
      type="button"
      class={`bo-nav-play${next ? "" : " is-empty"}`}
      aria-label={
        next ? `Play Next Up: ${labels.title(next.id, next.title)}` : "Nothing to play in Next Up"
      }
      onClick={() => (next ? shell.playQueued(next.id) : shell.openSheet({ type: "queue" }))}
    >
      {next && <img src={labels.image(next.id, next.cover)} alt="" />}
      <Icon name="play" size={20} isFilled />
    </button>
  );
}

export function BottomNav({ shell }: { shell: Shell }) {
  const { albums, profiles } = queueOf(shell.state);
  const waiting = albums.length + profiles.length;
  const isInLibrary = shell.place !== null;
  return (
    <nav class="bo-nav" aria-label="Main">
      <div class="bo-nav-items">
        <NavItem icon="browse" label="Browse" isCurrent={!isInLibrary} onPress={shell.browse} />
        <NavItem
          icon="queue"
          label="Next Up"
          name={waiting > 0 ? `Next Up, ${waiting} waiting` : "Next Up"}
          onPress={() => shell.openSheet({ type: "queue" })}
        >
          {waiting > 0 && (
            <i key={waiting} class="bo-badge">
              {waiting}
            </i>
          )}
        </NavItem>
        <NavItem
          icon="library"
          label="Library"
          isCurrent={isInLibrary}
          onPress={() => {
            if (shell.place?.kind !== "library") shell.openPlace({ kind: "library" });
          }}
        />
      </div>
      <PlayButton shell={shell} />
    </nav>
  );
}
