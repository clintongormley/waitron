import type { Logger } from "./logger.js";
import { arrangeAfterClosure, missRequests, settleBookingDays } from "@waitron/bookings";
import { subscribeToChanges, withTransaction, type Database } from "@waitron/db";
import { refreshBookingWarning } from "./booking-room-alert.js";
import type { BookingRoom } from "@waitron/module";
import { START_QUIET_MS, type JobRunner } from "./job-runner.js";
import { realSleep } from "./loop.js";

const plans = new Set([
  "bookings.released",
  "dining_tables",
  "floor_zones",
  "floor_plans",
  "floor_plan_tables",
  "table_types",
  "seasons",
  "special_days",
  "special_day_dates",
  "opening_hours",
]);
const today = new Set(["bookings", "dining_tables.today", "parties", "party_tables"]);

export function registerBookingRoom(
  runner: JobRunner,
  db: Database,
  room: BookingRoom,
  isPrimary: () => boolean,
  log: Logger,
  clockUnconfirmed?: () => boolean,
) {
  let pending = new Set<string>();
  let future = false;
  let gathering = false;
  const unsubscribe = subscribeToChanges(({ resources }) => {
    for (const { type, id } of resources) if (type === "bookings.released" && id) pending.add(id);
    // The change feed names the written row first. A booking's related table did not change layout.
    if (resources[0] && plans.has(resources[0].type)) future = true;
    else if (!resources.some(({ type }) => today.has(type))) return;
    if (!gathering) runner.wake("booking.room");
  });
  runner.add({
    name: "booking.room",
    applies: isPrimary,
    firstPassAfterMs: START_QUIET_MS,
    minSleepMs: 0,
    maxSleepMs: 5 * 60_000,
    backoff: { firstMs: 5000, maxMs: 60_000 },
    async pass({ now, signal }) {
      gathering = true;
      await realSleep(500, signal);
      gathering = false;
      if (!signal.aborted && isPrimary()) {
        const includeFuture = future;
        const losses = pending;
        pending = new Set();
        future = false;
        try {
          await settleBookingDays(db, room, now, includeFuture, signal, losses);
          if (!signal.aborted && isPrimary())
            await withTransaction(db, (tx) => refreshBookingWarning(tx, losses, now));
        } catch (error) {
          for (const id of losses) pending.add(id);
          future ||= includeFuture;
          throw error;
        }
      }
      return { nextDueAt: null };
    },
    async onStop() {
      unsubscribe();
    },
  });
  runner.add({
    name: "booking.missed_requests",
    applies: isPrimary,
    firstPassAfterMs: START_QUIET_MS,
    minSleepMs: 0,
    maxSleepMs: 60_000,
    backoff: { firstMs: 5000, maxMs: 60_000 },
    async pass({ now, signal }) {
      if (clockUnconfirmed?.()) return { nextDueAt: null };
      const missed = await withTransaction(db, (tx) => missRequests(tx, now));
      for (const id of missed) {
        if (signal.aborted || !isPrimary()) break;
        await arrangeAfterClosure(db, room, id, log);
      }
      return { nextDueAt: null };
    },
  });
}
