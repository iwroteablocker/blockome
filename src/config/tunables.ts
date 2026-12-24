/** Tunable limits and timings shared by the background, the admin page and the shell. */

export const SCHEMA_VERSION = 9;

/** History is split into this many storage keys so one mark rewrites a small object. */
export const HISTORY_SHARD_COUNT = 32;

/**
 * Per shard and per mark state. 32 shards x 1000 keeps at least the 25,000 seen and
 * 25,000 opened marks v0.8.0 allowed, with headroom for uneven hashing.
 */
export const MARKS_PER_SHARD_PER_STATE = 1000;

/** Rolling safety copies of rules and settings taken before bulk changes. */
export const SNAPSHOT_LIMIT = 5;

/** How long the undo snackbar stays on screen. */
export const UNDO_WINDOW_MS = 6000;

/** How long one request to Erome may take before its answer counts as lost. */
export const EROME_TIMEOUT_MS = 8000;

/** Albums whose Erome tags are remembered for tag rules; the oldest are dropped. */
export const TAG_CACHE_LIMIT = 2000;

/** Rows that left Next Up are remembered up to this many, for Re-queue. */
export const QUEUE_HISTORY_LIMIT = 200;

/** An album left in its first clip before this much of it was played counts as skipped. */
export const SKIP_THRESHOLD_S = 8;

/** Pause between two saves sent to Erome in a row. */
export const SEND_PAUSE_MS = 1500;

/** Typing or pasting must rest this long before the links in the text are counted. */
export const IMPORT_PREVIEW_DELAY_MS = 250;

/** The next page of a grid is fetched once its end is this close to the screen. */
export const PRELOAD_DISTANCE_PX = 1200;

/** Pages in a row that may add nothing visible before the user has to ask for more. */
export const EMPTY_PAGE_LIMIT = 3;

/** Scrolling must rest this long before the albums scrolled past are marked seen. */
export const SEEN_DELAY_MS = 800;

/** Scroll position and travel that fold the filter row away under the search row. */
export const CONDENSE_AFTER_PX = 64;
export const CONDENSE_TRAVEL_PX = 6;

/** A finger resting this long on the reel plays at double speed; moving further is a swipe. */
export const REEL_HOLD_MS = 380;
export const REEL_SLOP_PX = 10;
export const REEL_HOLD_RATE = 2;

/** A second tap coming down within this time of the first makes a double tap, which seeks. */
export const DOUBLE_TAP_MS = 330;
/** After a seek, a further tap on the same side within this time seeks again. */
export const SEEK_BURST_MS = 650;
export const TAP_SEEK_S = 10;

/** One arrow key press on the scrubber. */
export const SCRUB_STEP_S = 5;

/** Seeks stop this short of the end, so that they never count as watching a clip through. */
export const SEEK_END_GAP_S = 0.1;

export const DEFAULT_HIGHLIGHT_COLOR = "#f59e0b";
export const HIGHLIGHT_STRENGTH_MIN = 1;
export const HIGHLIGHT_STRENGTH_MAX = 4;
