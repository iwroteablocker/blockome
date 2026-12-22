/** Choices the browser tab remembers for this session: Erome's own pages, and a muted reel. */

export type TabChoice = { isMade(): boolean; make(isOn: boolean): void };

/** Firefox refuses `sessionStorage` where site data is blocked; the choice then lasts one page. */
function tabChoice(key: string): TabChoice {
  let isMadeHere = false;
  return {
    isMade() {
      try {
        return sessionStorage.getItem(key) !== null;
      } catch {
        return isMadeHere;
      }
    },
    make(isOn) {
      isMadeHere = isOn;
      try {
        if (isOn) sessionStorage.setItem(key, "1");
        else sessionStorage.removeItem(key);
      } catch {
        // The choice stays in `isMadeHere`.
      }
    },
  };
}

export const rawChoice = tabChoice("block-ome-raw");
export const muteChoice = tabChoice("block-ome-muted");
