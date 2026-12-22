/**
 * Dev builds only: pages of the mock Erome server count as Erome pages, so the Firefox ring can
 * scan real loaded tabs. The dev manifest grants the matching host permission; every caller
 * sits behind `__DEV__`, so release builds contain none of this module.
 */

export const MOCK_HOST = "127.0.0.1";
export const MOCK_TAB_PATTERN = "http://127.0.0.1/*";
