import { isAppError } from "@waitron/shared";
import { closeOfDayJob } from "../close-of-day.js";
import type { Logger } from "../logger.js";
import { gateSeatOnStartClock } from "../start-clock-gate.js";
import type { BillVenue } from "./bill-venue.js";
import { testTradingAdmission } from "./trading-admission.js";

export interface Logged {
  event: string;
  fields: Record<string, unknown>;
}

/** A day close on the venue that has not run before, whose clock reads `at`. `holding` answers
 * whether the box's time waits to be confirmed. */
export function newDayCloseJob(
  { clock, db, cfg, backend }: Pick<BillVenue, "clock" | "db" | "cfg" | "backend">,
  {
    at,
    emailing = false,
    holding = () => false,
    stuckBills = { current: [] },
    log,
  }: {
    at: Date;
    emailing?: boolean;
    holding?: () => boolean;
    stuckBills?: { current: readonly string[] };
    log?: Logger;
  },
) {
  const logged: Logged[] = [];
  let instant = at;
  const job = closeOfDayJob({
    admission: testTradingAdmission(),
    db,
    backend: gateSeatOnStartClock(backend, holding),
    clock: { ...clock, now: () => ({ ...clock.now(), instant }) },
    cfg,
    log: log ?? ((_level, event, fields) => void logged.push({ event, fields: fields ?? {} })),
    selling: { mode: () => "primary", role: () => "primary", fenced: () => false },
    clockUnconfirmed: holding,
    clockHoldsBegun: () => 0,
    clockReleasedAt: () => null,
    stuckBills,
    invoiceEmailAvailable: () => Promise.resolve(emailing),
  });
  return {
    logged,
    /** One pass, from now on at `when`; the code of the failure it ends with, or null. */
    pass: async (when: Date = instant): Promise<string | null> => {
      instant = when;
      try {
        await job.pass({ now: instant, signal: new AbortController().signal });
        return null;
      } catch (error) {
        if (!isAppError(error)) throw error;
        return error.code;
      }
    },
  };
}
