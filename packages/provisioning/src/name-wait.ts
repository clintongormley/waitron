export interface NameWait {
  restart(): void;
  /** The time since the setup page was last opened: undefined, never 0, until the first restart. */
  waitedMs(): number | undefined;
}

/** Counts on the box's steady clock, which setting its time does not move. */
export function createNameWait(monotonic: () => number = () => performance.now()): NameWait {
  let from: number | undefined;
  return {
    restart() {
      from = monotonic();
    },
    waitedMs: () => (from === undefined ? undefined : monotonic() - from),
  };
}
