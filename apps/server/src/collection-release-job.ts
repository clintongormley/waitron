import { codeOf } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { queueReadyCollections } from "./collection-ready-mail.js";
import { releaseCollection } from "./collection-release.js";
import { businessDayAt, businessDayBounds } from "@waitron/shared";
import {
  readVenueClock,
  collectionSchedule,
  workingOrders,
  withTransaction,
  type Database,
} from "@waitron/db";
import type { JobDefinition, JobRunner } from "./job-runner.js";
import type { TradingContext } from "./trading-context.js";

export function registerCollectionRelease(
  runner: JobRunner,
  db: Database,
  cfg: TradingContext,
  isPrimary: () => boolean,
  now: () => Date,
  log: Logger,
) {
  runner.add(collectionReleaseJob({ db, cfg, isPrimary, now, log }));
}

export function collectionReleaseJob(deps: {
  db: Database;
  log?: Logger;
  cfg: TradingContext;
  isPrimary: () => boolean;
  now: () => Date;
}): JobDefinition {
  const maxSleepMs = 10_000;
  return {
    name: "collection.release",
    applies: deps.isPrimary,
    minSleepMs: 500,
    maxSleepMs,
    backoff: { firstMs: 5000, maxMs: maxSleepMs },
    async pass({ signal }) {
      const stopped = () => signal.aborted || !deps.isPrimary() || deps.cfg.clockUnconfirmed?.();
      if (stopped()) return { nextDueAt: null };
      const now = deps.now();
      const clock = await readVenueClock(deps.db);
      const { startAt } = businessDayBounds(clock, businessDayAt(clock, now));
      const due = await deps.db
        .select({ id: collectionSchedule.orderId })
        .from(collectionSchedule)
        .crossJoin(workingOrders)
        .where(
          and(
            eq(workingOrders.id, collectionSchedule.orderId),
            eq(workingOrders.status, "settled"),
            isNull(collectionSchedule.cancelledAt),
            isNull(collectionSchedule.releasedAt),
            gte(collectionSchedule.prepareAt, startAt),
            lte(collectionSchedule.prepareAt, now.toISOString()),
          ),
        )
        .orderBy(collectionSchedule.prepareAt);
      const failures: unknown[] = [];
      for (const { id } of due) {
        if (stopped()) break;
        try {
          await withTransaction(deps.db, async (tx) => {
            if (!stopped())
              await releaseCollection(tx, deps.cfg, id, deps.now(), "automatic", deps.log);
          });
        } catch (error) {
          failures.push(error);
          deps.log?.("warn", "collection.release_failed", {
            orderId: id,
            errorCode: codeOf(error),
          });
        }
      }
      if (!stopped()) await queueReadyCollections(deps.db, deps.now(), stopped);
      if (failures.length) throw failures[0];
      return { nextDueAt: null };
    },
  };
}
