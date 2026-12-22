/** The toolbar popup: where things stand, Hide or Dim, and the ways into Erome and the add-on. */

import { useState } from "preact/hooks";
import { queueOf, rulesOf, settingsOf } from "../domain/ops";
import type { Settings } from "../domain/schema";
import { KEYS } from "../domain/schema";
import { eromeUrl } from "../erome/routes";
import { openAdmin, sendOp } from "../platform/messages";
import type { AdminTab } from "../platform/messages";
import { useStorage } from "../platform/use-storage";
import { Button, Segmented } from "../ui/primitives";

const WATCHED = [KEYS.settings, KEYS.rules, KEYS.queue];

const HIDDEN_MODES = [
  { value: "hide", label: "Hide" },
  { value: "dim", label: "Dim" },
] as const;

function Count({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <dt>{value}</dt>
      <dd>{label}</dd>
    </div>
  );
}

export function Popup() {
  const state = useStorage(WATCHED);
  const [failure, setFailure] = useState<string | null>(null);
  if (!state) return <main class="popup" aria-busy="true" />;
  const { enabled, hiddenMode } = settingsOf(state);
  const { albums, profiles } = queueOf(state);

  const attempt = (task: Promise<unknown>) =>
    void task.catch((error: unknown) => setFailure(String(error)));
  const setMode = (mode: Settings["hiddenMode"]) =>
    attempt(sendOp({ type: "setSettings", patch: { hiddenMode: mode } }));
  /** On Android the popup is a tab of its own, elsewhere a panel that would stay in the way. */
  const openAnd = (task: Promise<unknown>) => attempt(task.then(() => window.close()));
  const openPage = (tab: AdminTab) => openAnd(openAdmin(tab));

  return (
    <main class="popup">
      <h1>block-ome</h1>
      <dl>
        <Count value={rulesOf(state).length} label="rules" />
        <Count value={albums.length + profiles.length} label="in Next Up" />
      </dl>
      <Segmented
        label="Blocked albums"
        value={hiddenMode}
        options={HIDDEN_MODES}
        onChange={setMode}
      />
      <p>
        {!enabled
          ? "Filtering is off in Settings, so no rule applies."
          : hiddenMode === "hide"
            ? "Blocked albums are left out."
            : "Blocked albums are dimmed, with the reason."}
      </p>
      <Button
        tone="primary"
        icon="browse"
        onPress={() =>
          openAnd(
            browser.tabs.create({ url: eromeUrl({ kind: "explore", sort: "hot" }, location.href) }),
          )
        }
      >
        Open Erome
      </Button>
      <div class="popup-pair">
        <Button icon="shield" onPress={() => openPage("rules")}>
          Rules
        </Button>
        <Button icon="export" onPress={() => openPage("backup")}>
          Backup
        </Button>
      </div>
      {failure && <p role="alert">{failure}</p>}
    </main>
  );
}
