/** An album's creator, tags, reposters and commenters, all read from its page: no extra request. */

import type { AlbumPage, Person } from "../../erome/album-page";
import { PersonRow, SectionHeader, TextButton } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import {
  isCreatorStarred,
  isProfileQueued,
  queueProfiles,
  toggleQueuedProfile,
  toggleStarredCreator,
} from "../actions";
import { cardDetail } from "../album-view";
import type { AlbumView } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { TagSearch } from "../TagSearch";

/** `none` says why a group can be empty; without it an empty group is left out. */
function PeopleGroup(props: {
  shell: Shell;
  title: string;
  role: string;
  people: readonly Person[];
  none?: string;
  /** Offers to put everyone of the group who is not on Next Up yet there. */
  canQueueAll?: boolean;
}) {
  const { state, labels, run, goTo } = props.shell;
  const waiting = props.people
    .map(({ name }) => name)
    .filter((name) => !isProfileQueued(state, name));
  if (props.people.length === 0 && !props.none) return null;
  return (
    <section aria-label={props.title}>
      <SectionHeader
        title={props.title}
        {...(props.people.length > 1 ? { detail: String(props.people.length) } : {})}
      >
        {props.canQueueAll && waiting.length > 0 && (
          <TextButton
            label={`Queue all: ${props.title}`}
            onPress={() => run(queueProfiles(waiting))}
          >
            Queue all
          </TextButton>
        )}
      </SectionHeader>
      {props.people.length === 0 && <p class="bo-sheet-note">{props.none}</p>}
      {props.people.map(({ name, avatar }) => (
        <PersonRow
          key={name}
          name={labels.creator(name)}
          avatar={labels.image(name.toLowerCase(), avatar)}
          detail={props.role}
          isQueued={isProfileQueued(state, name)}
          isStarred={isCreatorStarred(state, name)}
          onOpen={() => goTo({ kind: "profile", name, tab: "all" })}
          onQueue={() => run(toggleQueuedProfile(state, name))}
          onStar={() => run(toggleStarredCreator(state, name))}
        />
      ))}
    </section>
  );
}

export function ActivitySheet(props: {
  shell: Shell;
  album: AlbumPage;
  view: AlbumView;
  tags: readonly string[];
}) {
  const { shell, album, view } = props;
  const title = shell.labels.title(album.id, album.title);
  return (
    <Sheet title="Activity" size={sheetSize(shell)} onClose={shell.closeSheet}>
      <p class="bo-album-meta">{[title, cardDetail(view.card)].filter(Boolean).join(" · ")}</p>
      <PeopleGroup
        shell={shell}
        title="Creator"
        role="Uploaded this album"
        people={album.creator ? [album.creator] : []}
      />
      <TagSearch shell={shell} tags={props.tags} />
      <PeopleGroup
        shell={shell}
        title="Reposted by"
        role="Reposted this album"
        people={album.reposters}
        canQueueAll
        none="Nobody named here. Erome shows reposters only while you are logged in."
      />
      <PeopleGroup
        shell={shell}
        title="Commented"
        role="Commented here"
        people={album.commenters}
        none="No comments on this album."
      />
      <p class="bo-profile-note">
        Next Up is a to-do list you work through. A star stays until you remove it.
      </p>
    </Sheet>
  );
}
