/** Dev builds only: the Capture button and the sheet that shows a page's structure for copying. */

import { useMemo, useState } from "preact/hooks";
import { Button, IconButton } from "../ui/primitives";
import { Sheet } from "../ui/sheet";
import { captureStructure } from "./capture";

export function CaptureButton(props: { onPress: () => void; onMedia?: boolean }) {
  return (
    <IconButton
      icon="export"
      size={20}
      label="Capture DOM structure"
      onMedia={props.onMedia ?? false}
      onPress={props.onPress}
    />
  );
}

/** Shows the text before anything leaves the page, so the user can check that it holds nothing private. */
export function CaptureSheet({ page, onClose }: { page: Document; onClose: () => void }) {
  const text = useMemo(() => captureStructure(page, location.href), [page]);
  const [outcome, setOutcome] = useState("");
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setOutcome("Copied"),
      () => setOutcome("Copying was refused. Select the text and copy it."),
    );
  return (
    <Sheet
      title="Page structure"
      onClose={onClose}
      footer={
        <Button tone="primary" onPress={() => void copy()}>
          {outcome === "Copied" ? outcome : "Copy structure"}
        </Button>
      }
    >
      <p class="bo-sheet-note" role="status">
        {outcome && outcome !== "Copied"
          ? outcome
          : "Tags, classes and link shapes only. No text, names, ids or pictures."}
      </p>
      <textarea class="bo-capture" readOnly rows={18} aria-label="Structure" value={text} />
    </Sheet>
  );
}
