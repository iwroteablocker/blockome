/**
 * What the browser tab remembers for this session: Erome's own pages, a muted reel, and the list
 * it showed last. The page can read and write it too.
 */

export type TabValue = { get(): string | null; set(value: string | null): void };
export type TabChoice = { isMade(): boolean; make(isOn: boolean): void };

/** Firefox refuses `sessionStorage` where site data is blocked; a value then lasts one page. */
function tabValue(key: string): TabValue {
  let here: string | null = null;
  return {
    get() {
      try {
        return sessionStorage.getItem(key);
      } catch {
        return here;
      }
    },
    set(value) {
      here = value;
      try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
      } catch {
        // The value stays in `here`.
      }
    },
  };
}

function tabChoice(key: string): TabChoice {
  const value = tabValue(key);
  return {
    isMade: () => value.get() !== null,
    make: (isOn) => value.set(isOn ? "1" : null),
  };
}

export const rawChoice = tabChoice("block-ome-raw");
export const muteChoice = tabChoice("block-ome-muted");
/** Where the reel leads out to from an album page that the browser names nothing under. */
export const shownList = tabValue("block-ome-list");
