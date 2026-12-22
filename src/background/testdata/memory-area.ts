/** In-memory `storage.local` over a plain object the test can inspect. */

import type { StorageArea } from "../store";

export function memoryArea(data: Record<string, unknown>): StorageArea {
  return {
    get: async (keys) =>
      structuredClone(
        Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, data[key]])),
      ),
    set: async (items) => void Object.assign(data, structuredClone(items)),
  };
}
