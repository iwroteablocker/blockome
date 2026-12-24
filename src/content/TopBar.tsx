/** The bars that never leave the top of a list: search, Rules pill, Raw, and the list's filters. */

import { useRef, useState } from "preact/hooks";
import { CONDENSE_AFTER_PX, CONDENSE_TRAVEL_PX } from "../config/tunables";
import { libraryOf, settingsOf } from "../domain/ops";
import { normalizeText } from "../domain/rules";
import type { ExploreSort, ListRoute, SearchSort } from "../erome/routes";
import { Icon } from "../ui/icon";
import { Chip, FilterPill, IconButton, Segmented } from "../ui/primitives";
import { isTagPinned, togglePinnedTag } from "./actions";
import { FullscreenButton } from "./FullscreenButton";
import { SettingsButton } from "./SettingsButton";
import type { Shell } from "./shell";

const EXPLORE_SORTS = [
  { value: "hot", label: "Hot" },
  { value: "new", label: "New" },
] as const satisfies { value: ExploreSort; label: string }[];

const SEARCH_SORTS = [
  { value: "best", label: "Best" },
  { value: "new", label: "New" },
] as const satisfies { value: SearchSort; label: string }[];

/** The rules switched off for the list on screen, and only for as long as it is. */
export type Bypass = { isOn: boolean; set: (isOn: boolean) => void };

/** One tap shows what the rules block on this page, another puts the rules back. */
export function BypassChip(props: { shell: Shell; hiddenCount: number; bypass: Bypass }) {
  const { hiddenCount, bypass } = props;
  if (!settingsOf(props.shell.state).enabled) return null;
  const whileOn = hiddenCount > 0 ? `Show ${hiddenCount} blocked` : "Bypass rules";
  const whileOff = hiddenCount > 0 ? `Rules off (${hiddenCount})` : "Rules off";
  return (
    <Chip icon="shield" isSolid isOn={bypass.isOn} onPress={() => bypass.set(!bypass.isOn)}>
      {bypass.isOn ? whileOff : whileOn}
    </Chip>
  );
}

/** Rules and Raw, in the same place on every list. */
export function BarActions(props: { shell: Shell; hiddenCount: number; isBypassed?: boolean }) {
  const { shell } = props;
  return (
    <>
      <FilterPill
        hiddenCount={props.hiddenCount}
        isOff={props.isBypassed ?? false}
        onPress={() => shell.openSheet({ type: "rules" })}
      />
      <IconButton icon="raw" size={20} label="Show Erome's own page" onPress={shell.showRaw} />
    </>
  );
}

/** Folds the filter row away on the way down and brings it back on the way up. */
export function useCondensed() {
  const [isCondensed, setCondensed] = useState(false);
  const lastTop = useRef(0);
  const onScroll = (scrollTop: number) => {
    if (Math.abs(scrollTop - lastTop.current) < CONDENSE_TRAVEL_PX) return;
    setCondensed(scrollTop > CONDENSE_AFTER_PX && scrollTop > lastTop.current);
    lastTop.current = scrollTop;
  };
  return { isCondensed, onScroll };
}

function SearchField({ shell, query }: { shell: Shell; query: string }) {
  const submit = (event: Event) => {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget as HTMLFormElement).get("q")).trim();
    if (text) shell.goTo({ kind: "search", query: text, sort: "best" });
  };
  const shown = query && shell.labels.word(query);
  return (
    <form class="bo-search-field" role="search" onSubmit={submit}>
      <Icon name="search" size={18} />
      <input
        type="search"
        name="q"
        enterkeyhint="search"
        autocomplete="off"
        autocapitalize="none"
        aria-label="Search Erome"
        placeholder={shown || "Search"}
        defaultValue={shown === query ? query : ""}
      />
    </form>
  );
}

type BrowseRoute = Exclude<ListRoute, { kind: "profile" }>;

function SortSwitch({ shell, route }: { shell: Shell; route: BrowseRoute }) {
  if (route.kind === "explore") {
    return (
      <Segmented
        label="Sort"
        value={route.sort}
        options={EXPLORE_SORTS}
        onChange={(sort) => shell.goTo({ kind: "explore", sort })}
      />
    );
  }
  return (
    <Segmented
      label="Sort"
      value={route.sort}
      options={SEARCH_SORTS}
      onChange={(sort) => shell.goTo({ ...route, sort })}
    />
  );
}

/** Pinned searches lead to their results; on a results page the star pins the search itself. */
function SearchChips({ shell, route }: { shell: Shell; route: BrowseRoute }) {
  const { state, labels } = shell;
  const query = route.kind === "search" ? route.query : "";
  const pinned = libraryOf(state).pinnedTags.filter((tag) => tag !== normalizeText(query));
  return (
    <>
      {query && (
        <Chip
          icon="star"
          isOn={isTagPinned(state, query)}
          label={isTagPinned(state, query) ? "Unpin this search" : "Pin this search to Browse"}
          onPress={() => shell.run(togglePinnedTag(state, query))}
        >
          Pin
        </Chip>
      )}
      {pinned.map((tag) => (
        <Chip key={tag} onPress={() => shell.goTo({ kind: "search", query: tag, sort: "best" })}>
          {labels.word(tag)}
        </Chip>
      ))}
    </>
  );
}

export function BrowseHeader(props: {
  shell: Shell;
  route: BrowseRoute;
  hiddenCount: number;
  isCondensed: boolean;
  onlyUnopened: boolean;
  onOnlyUnopened: (isOn: boolean) => void;
  /** Offered on search results only. */
  bypass: Bypass;
}) {
  const { shell, route, onlyUnopened, bypass } = props;
  const isSearch = route.kind === "search";
  return (
    <header class={`bo-browse-header${props.isCondensed ? " is-condensed" : ""}`}>
      <div class={`bo-search-row${isSearch ? " has-back" : ""}`}>
        {isSearch && <IconButton icon="chevronLeft" label="Back" onPress={shell.goBack} />}
        <SearchField shell={shell} query={isSearch ? route.query : ""} />
        <BarActions shell={shell} hiddenCount={props.hiddenCount} isBypassed={bypass.isOn} />
      </div>
      <div class="bo-filter-row">
        <SortSwitch shell={shell} route={route} />
        <div class="bo-chip-scroller">
          {isSearch && <BypassChip shell={shell} hiddenCount={props.hiddenCount} bypass={bypass} />}
          <Chip isOn={onlyUnopened} onPress={() => props.onOnlyUnopened(!onlyUnopened)}>
            Unopened
          </Chip>
          <SearchChips shell={shell} route={route} />
        </div>
        <FullscreenButton />
        <SettingsButton />
      </div>
    </header>
  );
}
