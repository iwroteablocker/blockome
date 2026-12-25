/** The starred creators of the Library, and which of those stars Erome knows as a follow. */

import { privateStars } from "../../domain/follow-sync";
import { starredShelf } from "../../domain/library-query";
import { libraryOf, syncOf } from "../../domain/ops";
import type { Op } from "../../domain/ops";
import { areStarsLinked } from "../../domain/sync";
import { sendOp } from "../../platform/messages";
import { Button, PersonRow, SectionHeader, TextButton } from "../../ui/primitives";
import { isProfileQueued, queueProfiles, toggleQueuedProfile } from "../actions";
import { counted } from "../album-view";
import type { Shell } from "../shell";
import { toggleStar } from "../toggle-star";
import { useSending } from "./use-sending";

/** Stars from before the first sync say nothing to anyone until the user sends them. */
function PrivateStars({ shell, names }: { shell: Shell; names: readonly string[] }) {
  const { isSending, send } = useSending(shell);
  const followAll = async () => {
    const ops = names.map((name): Op => ({
      type: "starWant",
      name,
      isStarred: true,
      isPending: true,
    }));
    try {
      await sendOp({ type: "batch", ops });
      await send();
    } catch (error) {
      shell.notify(`Not sent: ${String(error)}`);
    }
  };
  if (names.length === 0 && !isSending) return null;
  return (
    <>
      <p class="bo-sheet-note">
        {counted(names.length, "star")} only on this phone. Creators may see that you follow them.
      </p>
      <div class="bo-wide-action is-sheet">
        <Button icon="people" isDisabled={isSending} onPress={() => void followAll()}>
          {isSending ? "Following" : `Follow ${names.length} on Erome`}
        </Button>
      </div>
    </>
  );
}

export function CreatorShelf({ shell }: { shell: Shell }) {
  const { state, labels, run } = shell;
  const library = libraryOf(state);
  const isLinked = areStarsLinked(syncOf(state));
  const creators = starredShelf(library);
  const alone = new Set(isLinked ? privateStars(library) : []);
  const waiting = creators.filter(({ name }) => !isProfileQueued(state, name));
  const queueAll = () => run(queueProfiles(waiting.map(({ name }) => name)));
  const detailOf = (name: string, count: number) =>
    [
      count > 0 ? `${counted(count, "album")} saved` : "Starred",
      alone.has(name) && "only on this phone",
      library.followPending?.includes(name) && "waiting for Erome",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <section aria-label="Creators">
      <SectionHeader
        title="Creators"
        icon="star"
        detail={isLinked ? "Starred and followed" : "Starred"}
      >
        {waiting.length > 0 && <TextButton onPress={queueAll}>Queue all</TextButton>}
      </SectionHeader>
      {creators.length === 0 && (
        <p class="bo-sheet-note">Star a creator on their page and they stay here.</p>
      )}
      {isLinked && <PrivateStars shell={shell} names={[...alone]} />}
      {creators.map(({ name, count }) => (
        <PersonRow
          key={name}
          name={labels.creator(name)}
          avatar={null}
          detail={detailOf(name, count)}
          isQueued={isProfileQueued(state, name)}
          isStarred
          onOpen={() => shell.goTo({ kind: "profile", name, tab: "all" })}
          onQueue={() => run(toggleQueuedProfile(state, name))}
          onStar={() => void toggleStar(shell, name)}
        />
      ))}
    </section>
  );
}
