/** What every screen of the shell shares: stored state, sheets, notice, history, nav and Raw. */

import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { CaptureSheet } from "../dev/CaptureSheet";
import { settingsOf } from "../domain/ops";
import { ALL_SHARD_KEYS, KEYS } from "../domain/schema";
import { onAgeNoticeCleared } from "../erome/age-notice";
import type { PageFailure } from "../erome/page-source";
import type { Reactions } from "../erome/reactions";
import { eromeUrl, parseEromeRoute } from "../erome/routes";
import type { EromeRoute } from "../erome/routes";
import { useStorage } from "../platform/use-storage";
import { Snackbar } from "../ui/primitives";
import { BottomNav } from "./BottomNav";
import { enterFullscreen } from "./fullscreen";
import { labelsFor } from "./labels";
import { RawControls } from "./RawControls";
import { SharedSheets } from "./SharedSheets";
import type { SheetState, Shell } from "./shell";
import type { HostMode } from "./shell-host";
import { rawChoice } from "./tab-choice";
import { useNotice } from "./use-notice";
import { useShellHistory } from "./use-shell-history";

/** Why the shell steps aside for the page itself. Accepting Erome's notice is up to the user. */
export type ShellFailure = PageFailure | "age_notice";

const WATCHED = [
  KEYS.settings,
  KEYS.rules,
  KEYS.library,
  KEYS.queue,
  KEYS.queueHistory,
  KEYS.tags,
  KEYS.dev,
  ...ALL_SHARD_KEYS,
];

const EXPLORE: EromeRoute = { kind: "explore", sort: "hot" };
const goTo = (route: EromeRoute) => location.assign(eromeUrl(route, location.href));
const goBack = () => {
  if (history.length > 1) history.back();
  else goTo(EXPLORE);
};

/** `documentAlbum` is the album whose own page the browser loaded, `null` on a list. */
export function ShellFrame(props: {
  documentAlbum: string | null;
  failure: ShellFailure | null;
  onRetry: () => void;
  setHostMode: (mode: HostMode) => void;
  children: (shell: Shell) => ComponentChildren;
}) {
  const { documentAlbum, failure, setHostMode } = props;
  const state = useStorage(WATCHED);
  const view = useRef<HTMLDivElement>(null);
  const [isRaw, setRaw] = useState(rawChoice.isMade);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [queuedAlbum, setQueuedAlbum] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Record<string, Reactions>>({});
  const { notice, notify, run, takeBack } = useNotice();
  const closeSheet = useCallback(() => setSheet(null), []);
  const { albumId, place, showAlbum, leaveAlbum, showPlace, leavePlace } = useShellHistory({
    isOpen: sheet !== null,
    close: closeSheet,
  });

  const isCovering = !isRaw && !failure;
  useLayoutEffect(() => setHostMode(isCovering ? "cover" : "overlay"), [isCovering]);

  /** Accepting the notice is all it takes to get the shell; a Raw the user chose stays Raw. */
  useEffect(
    () => (failure === "age_notice" ? onAgeNoticeCleared(document, props.onRetry) : undefined),
    [failure],
  );

  /**
   * After a reload, Back and Forward can name a page this document does not hold: an album's
   * document knows no list, and Raw knows only the page the browser loaded.
   */
  const isElsewhere = isRaw
    ? albumId !== documentAlbum
    : documentAlbum !== null && albumId === null;
  useEffect(() => {
    if (isElsewhere) location.replace(location.href);
  }, [isElsewhere]);

  /** Raw means Erome's own page of what is on screen: over a list, that of the open album. */
  const switchRaw = (isOn: boolean) => {
    rawChoice.make(isOn);
    if (isOn && albumId !== documentAlbum) return location.replace(location.href);
    setRaw(isOn);
    setSheet(null);
    if (!isOn && failure) props.onRetry();
  };

  const play = (id: string, isQueued: boolean) => {
    if (albumId === null) enterFullscreen();
    setSheet(null);
    setQueuedAlbum(isQueued ? id : null);
    showAlbum(id);
  };

  const browse = () => {
    if (place) return leavePlace();
    if (parseEromeRoute(location.href)?.kind !== "explore") return goTo(EXPLORE);
    view.current?.querySelector(".bo-page")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!state) return <div class="bo bo-view" aria-busy="true" />;

  const settings = settingsOf(state);
  const shell: Shell = {
    state,
    labels: labelsFor(state),
    sheet,
    albumId,
    isFromQueue: albumId !== null && queuedAlbum === albumId,
    place,
    reactions,
    learnReactions: (id, learned) => setReactions((known) => ({ ...known, [id]: learned })),
    run: (action) => void run(action),
    notify,
    openAlbum: (id) => play(id, false),
    playQueued: (id) => play(id, true),
    leaveAlbum,
    openPlace: showPlace,
    browse,
    goTo,
    goBack,
    openSheet: setSheet,
    closeSheet,
    showRaw: () => switchRaw(true),
  };
  const undo = notice?.undo;
  const classes = [
    "bo bo-view",
    isCovering && albumId !== null && "has-reel",
    place && "has-place",
  ];

  return (
    <div
      ref={view}
      class={classes.filter(Boolean).join(" ")}
      data-bo-glass={settings.glass}
      style={{
        "--bo-highlight": settings.highlight.color,
        "--bo-highlight-width": `${settings.highlight.strength}px`,
      }}
    >
      {isCovering ? (
        <>
          {props.children(shell)}
          {albumId === null && <BottomNav shell={shell} />}
          <SharedSheets shell={shell} />
        </>
      ) : (
        <RawControls
          failure={isRaw ? null : failure}
          onReturn={() => switchRaw(false)}
          onCapture={() => setSheet({ type: "capture", page: null })}
        />
      )}
      {__DEV__ && sheet?.type === "capture" && (
        <CaptureSheet page={sheet.page ?? document} onClose={closeSheet} />
      )}
      {notice && (
        <Snackbar
          key={notice.text}
          message={notice.text}
          {...(undo ? { action: "Undo", onAction: () => void takeBack(undo) } : {})}
        />
      )}
    </div>
  );
}
