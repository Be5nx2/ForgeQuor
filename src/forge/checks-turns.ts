/** Frees the turn a Run holds; calling it again does nothing. */
export type ReleaseTurn = () => void;

/**
 * Checks turns: the Checks of one Run at a time, across every Project and Run of this Forgequor. Parallel Runs share one
 * machine and, often, one database; two full test suites at once slow each other down until tests time out, and a red
 * Check must mean a real failure (chk-01). Runs wait in the order they asked. Kept in memory: after a restart, the
 * Checks Steps that were running start again and ask anew.
 */
export interface ChecksTurns {
  /**
   * Waits for `runId`'s turn. Resolves with the function that frees the turn (idempotent), or null when `stop` aborts
   * first (the Run then leaves the line without ever holding the turn).
   */
  take(runId: number, stop: AbortSignal): Promise<ReleaseTurn | null>;
  /** The Run holding the turn while `runId` waits for it; null when `runId` is not waiting. */
  waitingBehind(runId: number): number | null;
}

interface Waiting {
  runId: number;
  grant: (release: ReleaseTurn) => void;
}

/** `onChange` hears the Run whose standing changed: it took the turn, started waiting, released the turn or left the line. */
export function createChecksTurns(onChange: (runId: number) => void = () => {}): ChecksTurns {
  let holder: number | null = null;
  const line: Waiting[] = [];

  function releaseFor(runId: number): ReleaseTurn {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      holder = null;
      onChange(runId);
      const next = line.shift();
      if (next) next.grant(give(next.runId));
    };
  }

  function give(runId: number): ReleaseTurn {
    holder = runId;
    onChange(runId);
    return releaseFor(runId);
  }

  return {
    take(runId, stop) {
      if (stop.aborted) return Promise.resolve(null);
      if (holder === null) return Promise.resolve(give(runId));
      return new Promise((resolve) => {
        const waiting: Waiting = {
          runId,
          grant: (release) => {
            stop.removeEventListener("abort", leave);
            resolve(release);
          },
        };
        const leave = () => {
          const at = line.indexOf(waiting);
          if (at < 0) return;
          line.splice(at, 1);
          onChange(runId);
          resolve(null);
        };
        line.push(waiting);
        stop.addEventListener("abort", leave, { once: true });
        onChange(runId);
      });
    },

    waitingBehind(runId) {
      return line.some((w) => w.runId === runId) ? holder : null;
    },
  };
}
