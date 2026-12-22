/** Import into Next Up: the loaded Erome tabs, or any pasted text such as the tab tray's links. */

import { useEffect, useRef, useState } from "preact/hooks";
import { IMPORT_PREVIEW_DELAY_MS } from "../../config/tunables";
import type { ImportCounts } from "../../domain/import-links";
import { settingsOf } from "../../domain/ops";
import { pasteLinks, scanTabs, sendOp } from "../../platform/messages";
import type { ImportResult } from "../../platform/messages";
import { Icon } from "../../ui/icon";
import { Button, Chip } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { SwitchRow } from "../../ui/switch-row";
import { patchNextUp } from "../actions";
import { counted } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";

type Source = { kind: "scan" } | { kind: "paste"; text: string };

/** The tab in front is the one the user is looking at, so an import never takes it. */
function importFrom(source: Source, preview: boolean, closeTabs: boolean): Promise<ImportResult> {
  const options = { placement: "end", preview, closeTabs } as const;
  if (source.kind === "paste") return pasteLinks({ ...options, text: source.text });
  return scanTabs({ ...options, skipActive: true });
}

function summaryOf({ counts, closedTabs }: ImportResult): string {
  const added = [
    counts.addedAlbums > 0 && counted(counts.addedAlbums, "album"),
    counts.addedProfiles > 0 && counted(counts.addedProfiles, "profile"),
  ].filter(Boolean);
  const closed = closedTabs > 0 ? `, ${counted(closedTabs, "tab")} closed` : "";
  return `${added.join(" and ") || "Nothing"} added to Next Up${closed}`;
}

/** Counts what an import would do. Only the answer to the latest question is shown. */
function usePreview(source: Source | null) {
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);
  useEffect(() => {
    asked.current += 1;
    const question = asked.current;
    setPreview(null);
    setError(null);
    if (!source || (source.kind === "paste" && !source.text.trim())) return undefined;
    const settle = (show: () => void) => question === asked.current && show();
    const ask = () =>
      importFrom(source, true, false).then(
        (result) => settle(() => setPreview(result)),
        (reason: unknown) => settle(() => setError(String(reason))),
      );
    const timer = setTimeout(ask, source.kind === "paste" ? IMPORT_PREVIEW_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [source]);
  return { preview, error };
}

function Counts({ counts, isScan }: { counts: ImportCounts; isScan: boolean }) {
  const rows = [
    [counts.addedAlbums, "new albums"],
    [counts.addedProfiles, "new profiles"],
    [counts.skippedDuplicates, "queued already or repeated"],
    [counts.ignoredLines, isScan ? "other tabs ignored" : "other lines ignored"],
  ] as const;
  return (
    <dl class="bo-counts" aria-live="polite">
      {rows.map(([count, label]) => (
        <div key={label}>
          <dt>{count}</dt>
          <dd>{label}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Off until asked for: it closes tabs without another question. */
function CatchSwitch({ shell }: { shell: Shell }) {
  const { catchBackgroundTabs } = settingsOf(shell.state).nextUp;
  return (
    <div class="bo-import-catch">
      <SwitchRow
        title="Catch tabs opened in the background"
        detail="Open an Erome album or profile in a new tab without switching to it: it goes to Next Up and the tab closes by itself. The tab you are looking at always stays."
        isOn={catchBackgroundTabs}
        onPress={() =>
          shell.run(patchNextUp(shell.state, { catchBackgroundTabs: !catchBackgroundTabs }))
        }
      />
    </div>
  );
}

export function ImportSheet({ shell }: { shell: Shell }) {
  const [source, setSource] = useState<Source | null>(null);
  const [isKeepingTabs, setKeepingTabs] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const { preview, error } = usePreview(source);
  const isScan = source?.kind === "scan";
  const counts = preview?.counts;
  const fresh = counts ? counts.addedAlbums + counts.addedProfiles : 0;
  const openTabs = preview?.tabs ?? 0;
  const isClosing = openTabs > 0 && !isKeepingTabs;
  const canImport = fresh > 0 || isClosing;

  const submit = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const result = await importFrom(source, false, isClosing);
      const { inverse } = result;
      shell.notify(summaryOf(result), inverse && (() => sendOp(inverse)));
      const isOnlyProfiles = result.counts.addedAlbums === 0 && result.counts.addedProfiles > 0;
      shell.openSheet({ type: "queue", tab: isOnlyProfiles ? "profiles" : "albums" });
    } catch (reason) {
      shell.notify(`Not imported: ${String(reason)}`);
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Import open tabs"
      size={sheetSize(shell)}
      onClose={shell.closeSheet}
      footer={
        <Button
          tone="primary"
          icon="import"
          isDisabled={!canImport || isBusy}
          onPress={() => void submit()}
        >
          {fresh > 0
            ? `Add ${fresh} to Next Up`
            : canImport
              ? "Close these tabs"
              : "Nothing to add"}
        </Button>
      }
    >
      <div class="bo-import">
        <button
          type="button"
          class="bo-import-option"
          aria-pressed={isScan}
          onClick={() => setSource({ kind: "scan" })}
        >
          <Icon name="phone" size={22} />
          <span>
            <b>Scan open Erome tabs</b>
            <small>
              Finds the tabs that are awake. Android hides sleeping tabs from add-ons: paste those.
            </small>
          </span>
          <Icon name={isScan ? "check" : "chevronRight"} size={18} />
        </button>
        <CatchSwitch shell={shell} />
        <label class="bo-paste">
          <b>Paste links, sleeping tabs too</b>
          <small>
            In the tab tray: menu, Select all. Then menu, Share, Copy to clipboard. Sleeping tabs
            stay open after the import: close them in the tray.
          </small>
          <textarea
            rows={5}
            value={source?.kind === "paste" ? source.text : ""}
            placeholder="Any text with Erome links"
            aria-label="Paste links"
            autocomplete="off"
            spellcheck={false}
            onInput={(event) => setSource({ kind: "paste", text: event.currentTarget.value })}
          />
        </label>
        {error && <p role="status">The links could not be counted: {error}</p>}
        {counts && <Counts counts={counts} isScan={isScan} />}
        {openTabs > 0 && (
          <div>
            <Chip
              icon={isClosing ? "check" : "close"}
              isOn={isClosing}
              onPress={() => setKeepingTabs(isClosing)}
            >
              Close {counted(openTabs, "matching open tab")}
            </Chip>
          </div>
        )}
      </div>
    </Sheet>
  );
}
