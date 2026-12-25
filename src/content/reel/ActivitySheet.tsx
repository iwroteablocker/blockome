/** An album's creator, tags, reposters and comments, all read from its page: no extra request. */

import type { AlbumPage, Comment, Person } from "../../erome/album-page";
import { PersonRow, SectionHeader, TextButton } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { isCreatorStarred, isProfileQueued, queueProfiles, toggleQueuedProfile } from "../actions";
import { cardDetail } from "../album-view";
import type { AlbumView } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { TagSearch } from "../TagSearch";
import { toggleStar } from "../toggle-star";

/** A profile the album's page names: open it, put it on Next Up, or star it. */
function AlbumPerson({ shell, person, detail }: { shell: Shell; person: Person; detail?: string }) {
  const { state, labels, run, goTo } = shell;
  const { name, avatar } = person;
  return (
    <PersonRow
      name={labels.creator(name)}
      avatar={labels.image(name.toLowerCase(), avatar)}
      detail={detail}
      isQueued={isProfileQueued(state, name)}
      isStarred={isCreatorStarred(state, name)}
      onOpen={() => goTo({ kind: "profile", name, tab: "all" })}
      onQueue={() => run(toggleQueuedProfile(state, name))}
      onStar={() => void toggleStar(shell, name)}
    />
  );
}

/** Every comment in page order, each under its author, who may well come up again. */
function Comments({ shell, comments }: { shell: Shell; comments: readonly Comment[] }) {
  return (
    <section aria-label="Comments">
      <SectionHeader
        title="Comments"
        {...(comments.length > 1 ? { detail: String(comments.length) } : {})}
      />
      {comments.length === 0 && <p class="bo-sheet-note">No comments on this album.</p>}
      {comments.map(({ id, author, text }) => (
        <article key={id} class="bo-comment">
          {author ? (
            <AlbumPerson shell={shell} person={author} />
          ) : (
            <p class="bo-comment-unsigned">No profile linked</p>
          )}
          {text && <p class="bo-comment-text">{shell.labels.comment(text)}</p>}
        </article>
      ))}
    </section>
  );
}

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
  const { state, run } = props.shell;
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
      {props.people.map((person) => (
        <AlbumPerson key={person.name} shell={props.shell} person={person} detail={props.role} />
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
      <Comments shell={shell} comments={album.comments} />
      <p class="bo-profile-note">
        Next Up is a to-do list you work through. A star stays until you remove it.
      </p>
    </Sheet>
  );
}
