/** Top of a creator's page: queue the profile, star, follow or block the creator, pick a tab. */

import { useEffect } from "preact/hooks";
import { findRules } from "../domain/rules";
import { queueOf, rulesOf, syncOf } from "../domain/ops";
import { profileKey } from "../domain/queue";
import { areStarsLinked } from "../domain/sync";
import type { Follow } from "../erome/follow";
import type { ListRoute, ProfileTab } from "../erome/routes";
import { Icon } from "../ui/icon";
import { Button, IconButton, Segmented, ToggleTile } from "../ui/primitives";
import {
  isCreatorStarred,
  isProfileQueued,
  queueAlbums,
  toggleQueuedProfile,
  toggleRule,
} from "./actions";
import { isRuledOut } from "./album-view";
import type { AlbumView } from "./album-view";
import { FullscreenButton } from "./FullscreenButton";
import { openQueuedProfile, takeOpenedProfile } from "./next-up/opened-profile";
import type { Shell } from "./shell";
import { BarActions, BypassChip } from "./TopBar";
import type { Bypass } from "./TopBar";
import { toggleStar } from "./toggle-star";
import { useFollow } from "./use-follow";

const TABS = [
  { value: "all", label: "All" },
  { value: "posts", label: "Posts" },
  { value: "reposts", label: "Reposts" },
] as const satisfies { value: ProfileTab; label: string }[];

export function ProfileBar(props: {
  shell: Shell;
  name: string;
  hiddenCount: number;
  isBypassed: boolean;
}) {
  const { shell } = props;
  return (
    <header class="bo-title-bar">
      <IconButton icon="chevronLeft" label="Back" onPress={shell.goBack} />
      <h1>{shell.labels.creator(props.name)}</h1>
      <FullscreenButton />
      <BarActions shell={shell} hiddenCount={props.hiddenCount} isBypassed={props.isBypassed} />
    </header>
  );
}

/** One tap on to the next queued creator, for working through them one by one. */
function NextProfile({ shell, name }: { shell: Shell; name: string }) {
  const waiting = queueOf(shell.state).profiles.filter(
    (row) => profileKey(row.name) !== profileKey(name),
  );
  const [next] = waiting;
  if (!next) return null;
  return (
    <button type="button" class="bo-step-strip" onClick={() => openQueuedProfile(shell, next.name)}>
      <span>{waiting.length} more in Next Up</span>
      <b>Next: {shell.labels.creator(next.name)}</b>
      <Icon name="chevronRight" size={18} />
    </button>
  );
}

export function ProfileHeader(props: {
  shell: Shell;
  route: Extract<ListRoute, { kind: "profile" }>;
  avatar: string | null;
  follow: Follow;
  onFollow: (follow: Follow) => void;
  views: readonly AlbumView[];
  hiddenCount: number;
  bypass: Bypass;
}) {
  const { shell, route, views } = props;
  const { state, labels, run } = shell;
  const { name } = route;
  const block = { kind: "block", on: "user", user: name } as const;
  const isCreatorBlocked = findRules(rulesOf(state), block).length > 0;
  const isQueued = isProfileQueued(state, name);
  const isStarred = isCreatorStarred(state, name);
  const isLinked = areStarsLinked(syncOf(state));
  const learnFollow = (isFollowing: boolean) => {
    const { follow } = props;
    if (follow && follow !== "logged_out") props.onFollow({ ...follow, isFollowing });
  };
  const following = useFollow(shell, name, props.follow, props.onFollow);
  // Bypassed or not, what the rules block stays off Next Up's to-do: it would be passed over there.
  const unopened = views.filter((view) => !isRuledOut(view) && !view.isOpened);
  const waiting = unopened.filter((view) => !view.isQueued).map((view) => view.card);

  useEffect(() => {
    const opened = takeOpenedProfile(name);
    if (opened && isQueued) run(opened);
  }, []);

  const toggleCreatorBlock = () => {
    const action = toggleRule(
      state,
      block,
      labels,
      views.map((view) => view.facts),
    );
    if (action) run(action);
  };

  return (
    <>
      <NextProfile shell={shell} name={name} />
      <section class="bo-profile-head" aria-label="Profile">
        <img src={labels.image(name.toLowerCase(), props.avatar)} alt="" />
        <div>
          <h2>{labels.creator(name)}</h2>
          <p>
            {unopened.length} unopened · {views.length} loaded
          </p>
        </div>
        <Button tone="danger" icon="block" onPress={toggleCreatorBlock}>
          {isCreatorBlocked ? "Unblock" : "Block"}
        </Button>
      </section>
      <div class="bo-tile-pair">
        <ToggleTile
          icon={isQueued ? "check" : "queueAdd"}
          title={isQueued ? "In Next Up" : "+ Next Up"}
          detail="Browse it soon"
          isOn={isQueued}
          onPress={() => run(toggleQueuedProfile(state, name))}
        />
        <ToggleTile
          icon="star"
          title={isStarred ? "Starred" : "Star creator"}
          detail={isLinked ? "Follows on Erome too" : "Keep in Library"}
          isOn={isStarred}
          onPress={() => void toggleStar(shell, name, learnFollow)}
        />
        {following && (
          <ToggleTile
            icon={following.isFollowing ? "check" : "people"}
            title={following.isFollowing ? "Following" : "Follow"}
            detail={following.isBusy ? "Asking Erome" : "On your Erome account, stars them too"}
            isOn={following.isFollowing}
            onPress={following.toggle}
          />
        )}
      </div>
      <p class="bo-profile-note">
        Next Up is a to-do list you work through. A star stays until you remove it or unfollow.
      </p>
      <div class="bo-wide-action">
        <Button
          tone="primary"
          icon="plus"
          isDisabled={waiting.length === 0}
          onPress={() => run(queueAlbums(waiting, `Added ${waiting.length} to Next Up`))}
        >
          {waiting.length === 0
            ? "Nothing unopened to queue"
            : `Queue ${waiting.length} unopened ${waiting.length === 1 ? "album" : "albums"}`}
        </Button>
      </div>
      <div class="bo-tab-bar">
        <Segmented
          label="Albums shown"
          value={route.tab}
          options={TABS}
          onChange={(tab) => shell.goTo({ ...route, tab })}
        />
        <BypassChip shell={shell} hiddenCount={props.hiddenCount} bypass={props.bypass} />
      </div>
    </>
  );
}
