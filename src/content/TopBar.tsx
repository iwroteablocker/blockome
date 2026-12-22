/** The bars that never leave the top of a list: search, Rules pill, Raw, and the list's filters. */

import { useRef, useState } from "preact/hooks";
import { CONDENSE_AFTER_PX, CONDENSE_TRAVEL_PX } from "../config/tunables";
import { CaptureButton } from "../dev/CaptureSheet";
import { libraryOf } from "../domain/ops";
import { normalizeText } from "../domain/rules";
import type { ExploreSort, ListRoute, SearchSort } from "../erome/routes";
import { Icon } from "../ui/icon";
import { Chip, FilterPill, IconButton, Segmented } from "../ui/primitives";
import { isTagPinned, togglePinnedTag } from "./actions";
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

/** Rules and Raw, in the same place on every list. */
export function BarActions({ shell, hiddenCount }: { shell: Shell; hiddenCount: number }) {
  return (
    <>
      <FilterPill hiddenCount={hiddenCount} onPress={() => shell.openSheet({ type: "rules" })} />
      <IconButton icon="raw" size={20} label="Show Erome's own page" onPress={shell.showRaw} />
      {__DEV__ && (
        <CaptureButton onPress={() => shell.openSheet({ type: "capture", page: null })} />
      )}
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
}) {
  const { shell, route, onlyUnopened } = props;
  const isSearch = route.kind === "search";
  return (
    <header class={`bo-browse-header${props.isCondensed ? " is-condensed" : ""}`}>
      <div class={`bo-search-row${isSearch ? " has-back" : ""}`}>
        {isSearch && <IconButton icon="chevronLeft" label="Back" onPress={shell.goBack} />}
        <SearchField shell={shell} query={isSearch ? route.query : ""} />
        <BarActions shell={shell} hiddenCount={props.hiddenCount} />
      </div>
      <div class="bo-filter-row">
        <SortSwitch shell={shell} route={route} />
        <div class="bo-chip-scroller">
          <Chip isOn={onlyUnopened} onPress={() => props.onOnlyUnopened(!onlyUnopened)}>
            Unopened
          </Chip>
          <SearchChips shell={shell} route={route} />
        </div>
        <SettingsButton />
      </div>
    </header>
  );
}
