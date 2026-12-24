/** Dev builds only: the Capture button and the sheet that shows what was captured, for copying. */

import { useEffect, useRef, useState } from "preact/hooks";
import { parseEromeRoute } from "../erome/routes";
import { Button, IconButton } from "../ui/primitives";
import { Sheet } from "../ui/sheet";
import { appendCapture, clearCapture, isCaptureKey, readCapture } from "./buffer";
import { captureStructure } from "./capture";
import type { Redactor } from "./redact";
import { sweepAccount } from "./sweep";

const PAUSE_MS = 3000;
const FILE_NAME = "block-ome-capture.txt";
/** A phone may ask before it saves, and may read the file's address only then. */
const KEEP_FILE_MS = 60_000;

export type CaptureTools = {
  redactor: Redactor;
  learn(page: Document, pageUrl: string): Promise<void>;
};

/** The stored capture, kept current while other pages and requests add to it. */
function useCapture(): string {
  const [text, setText] = useState("");
  useEffect(() => {
    const refresh = () => void readCapture().then(setText);
    const onChanged = (changes: object) => {
      if (Object.keys(changes).some(isCaptureKey)) refresh();
    };
    refresh();
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);
  return text;
}

/** A file holds the whole capture; Android cuts a paste off at about 20 KB. */
function downloadText(text: string, parent: ParentNode): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = FILE_NAME;
  parent.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_FILE_MS);
}

/** The account pass lives here, so closing the sheet does not lose its progress. */
function useSweep({ redactor, learn }: CaptureTools) {
  const [status, setStatus] = useState("");
  const [isRunning, setRunning] = useState(false);
  const start = () => {
    setRunning(true);
    sweepAccount(document, location.href, {
      redactor,
      learn,
      fetch: (url, init) => content.fetch(url, init),
      pause: () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)),
      record: appendCapture,
      onProgress: (step, total) => setStatus(`Capturing ${step}/${total}...`),
    })
      .then(setStatus, (error: unknown) => {
        console.warn("block-ome: the capture failed", error);
        setStatus("The capture failed.");
      })
      .finally(() => setRunning(false));
  };
  return { status, setStatus, isRunning, start };
}

function CaptureContent(props: {
  tools: CaptureTools;
  sweep: ReturnType<typeof useSweep>;
  onClose: () => void;
}) {
  const { redactor, learn } = props.tools;
  const { status, setStatus, isRunning, start } = props.sweep;
  const text = useCapture();
  const actions = useRef<HTMLDivElement>(null);
  const isAlbum = parseEromeRoute(location.href)?.kind === "album";
  const addPage = async () => {
    await learn(document, location.href);
    await appendCapture(`=== page\n${captureStructure(document, location.href, redactor)}`);
    setStatus("Page added");
  };
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setStatus("Copied"),
      () => setStatus("Copying was refused. Select the text and copy it."),
    );
  const download = () => {
    if (!actions.current) return;
    downloadText(text, actions.current);
    setStatus(`Downloaded ${FILE_NAME}`);
  };
  return (
    <Sheet
      title="Capture"
      onClose={props.onClose}
      footer={
        <div class="bo-capture-actions" ref={actions}>
          <Button tone="primary" isDisabled={!isAlbum || isRunning} onPress={start}>
            Capture account
          </Button>
          <Button onPress={() => void addPage()}>Capture this page</Button>
          <Button isDisabled={!text} onPress={() => void copy()}>
            Copy
          </Button>
          <Button isDisabled={!text} onPress={download}>
            Download .txt
          </Button>
          <Button
            tone="danger"
            isDisabled={isRunning}
            onPress={() => void clearCapture().then(() => setStatus("Cleared"))}
          >
            Clear
          </Button>
        </div>
      }
    >
      <p class="bo-sheet-note" role="status">
        {status ||
          (isAlbum
            ? "Capture account reads your pages, about 40 seconds. Stay on this page."
            : "Capture account starts on an album page.")}
      </p>
      <textarea class="bo-capture" readOnly rows={18} aria-label="Captured" value={text} />
      <p class="bo-sheet-note">No text, names, ids, pictures or tokens. Read it before pasting.</p>
    </Sheet>
  );
}

export function CapturePanel({ tools }: { tools: CaptureTools }) {
  const [isOpen, setOpen] = useState(false);
  const sweep = useSweep(tools);
  return (
    <>
      <div class="bo-capture-open">
        <IconButton icon="export" label="Open capture" onMedia onPress={() => setOpen(true)} />
        {sweep.isRunning && <small>{sweep.status.replace(/\D*(\d+\/\d+).*/, "$1")}</small>}
      </div>
      {isOpen && <CaptureContent tools={tools} sweep={sweep} onClose={() => setOpen(false)} />}
    </>
  );
}
