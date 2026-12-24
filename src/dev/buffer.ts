/**
 * Dev builds only: the capture, kept across pages and tabs. Each entry has a key of its own, so
 * writers never overwrite each other; the keys exist in no release build.
 */

const PREFIX = "bo:capture:";
/** Orders entries written by one page within the same millisecond. */
let written = 0;

export const isCaptureKey = (key: string): boolean => key.startsWith(PREFIX);

export async function appendCapture(text: string): Promise<void> {
  written += 1;
  const order = `${String(Date.now()).padStart(15, "0")}-${String(written).padStart(6, "0")}`;
  const key = `${PREFIX}${order}-${Math.random().toString(36).slice(2, 6)}`;
  // eslint-disable-next-line no-restricted-syntax -- dev-only keys that never hold user data
  await browser.storage.local.set({ [key]: text });
}

async function captureKeys(): Promise<{ keys: string[]; stored: Record<string, unknown> }> {
  const stored = await browser.storage.local.get(null);
  return { keys: Object.keys(stored).filter(isCaptureKey).sort(), stored };
}

/** Everything captured, oldest first, as the one text to copy. */
export async function readCapture(): Promise<string> {
  const { keys, stored } = await captureKeys();
  return keys.map((key) => String(stored[key])).join("\n\n");
}

export async function clearCapture(): Promise<void> {
  const { keys } = await captureKeys();
  // eslint-disable-next-line no-restricted-syntax -- dev-only keys that never hold user data
  await browser.storage.local.remove(keys);
}
