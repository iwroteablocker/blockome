/** Sends the changes Erome has yet to hear about, and reports how that went. */

import { useState } from "preact/hooks";
import { SEND_PAUSE_MS } from "../../config/tunables";
import { csrfTokenOf } from "../../erome/request";
import { sendNextSave } from "../../platform/messages";
import type { Shell } from "../shell";
import { FAILURE_REASONS } from "./use-save";

const pause = () => new Promise((resolve) => setTimeout(resolve, SEND_PAUSE_MS));

/** Sends what waits one album at a time, and stops at the first one Erome does not take. */
export function useSending(shell: Shell) {
  const [isSending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      let result = await sendNextSave(csrfTokenOf(document));
      while (result.kind === "ok" && result.left > 0) {
        await pause();
        result = await sendNextSave(csrfTokenOf(document));
      }
      shell.notify(
        result.kind === "ok"
          ? "Everything is on Erome"
          : `${result.left} still waiting. ${FAILURE_REASONS[result.kind]}`,
      );
    } catch (error) {
      shell.notify(`Not sent: ${String(error)}`);
    }
    setSending(false);
  };
  return { isSending, send };
}
