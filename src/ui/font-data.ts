/** `font.js`: the only copy of the font in the package, shared by every surface. */

import figtree from "./figtree-latin.woff2";

Object.assign(globalThis, { blockOmeFigtree: figtree });
