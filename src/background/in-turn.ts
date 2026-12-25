/** Runs tasks one after another, in the order they were asked for. */

export type InTurn = <T>(task: () => Promise<T>) => Promise<T>;

/** A new line of its own. A task that fails does not hold up the ones behind it. */
export function createTurns(): InTurn {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>) => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}
