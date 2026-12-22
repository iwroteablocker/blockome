/** True in dev builds; esbuild replaces it so release builds drop every dev-only branch. */
declare const __DEV__: boolean;

/**
 * The admin page imports a stylesheet for its side effect and esbuild writes it beside the
 * page. The content script gets the text, for its shadow root.
 */
declare module "*.css" {
  const text: string;
  export default text;
}

/** Fonts are bundled as bytes. */
declare module "*.woff2" {
  const bytes: Uint8Array<ArrayBuffer>;
  export default bytes;
}

/** Figtree, set by `font.js`, which each surface loads ahead of its own script. */
declare const blockOmeFigtree: Uint8Array<ArrayBuffer>;

/** Firefox's handle on the page's own globals, for requests sent as the page. */
declare const content: { fetch: typeof fetch };
