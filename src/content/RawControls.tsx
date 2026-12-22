/** All the shell shows while Erome's own page is up: the way back, and why it stepped aside. */

import { CaptureButton } from "../dev/CaptureSheet";
import { Icon } from "../ui/icon";
import type { ShellFailure } from "./ShellFrame";

const REASONS: Record<ShellFailure, string> = {
  age_notice: "Erome asks you to accept its age notice first.",
  interstitial: "Erome is showing its wait page.",
  unreadable: "block-ome cannot read this page.",
  network: "This page did not load.",
  gone: "Erome has removed this album.",
};

export function RawControls(props: {
  failure: ShellFailure | null;
  onReturn: () => void;
  onCapture: () => void;
}) {
  return (
    <div class="bo-raw-controls">
      {props.failure && <p role="status">{REASONS[props.failure]}</p>}
      <div>
        <button type="button" class="bo-raw-return" onClick={props.onReturn}>
          <Icon name="chevronLeft" size={18} />
          {props.failure ? "Try block-ome again" : "Back to block-ome"}
        </button>
        {__DEV__ && <CaptureButton onMedia onPress={props.onCapture} />}
      </div>
    </div>
  );
}
