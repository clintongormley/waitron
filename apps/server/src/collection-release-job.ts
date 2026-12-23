import { codeOf } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { and, eq, isNull, lte } from "drizzle-orm";
import { releaseCollection } from "./collection-release.js";
import { collectionSchedule, workingOrders, withTransaction, type Database } from "@waitron/db";
import type { JobDefinition } from "./job-runner.js";
import type { TradingContext } from "./trading-context.js";

export function collectionReleaseJob(deps: {
  db: Database;
  log?: Logger;
  cfg: TradingContext;
  isPrimary: () => boolean;
  now: () => Date;
}): JobDefinition {
  return {
    name: "collection.release",
    applies: deps.isPrimary,
    minSleepMs: 500,
    maxSleepMs: 10_000,
    backoff: { firstMs: 5000, maxMs: 60000 },
    async pass({ signal }) {
      const stopped = () => signal.aborted || !deps.isPrimary() || deps.cfg.clockUnconfirmed?.();
      if (stopped()) return { nextDueAt: null };
      const due = await deps.db
        .select({ id: collectionSchedule.orderId })
        .from(collectionSchedule)
        .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
        .where(
          and(
            eq(workingOrders.status, "settled"),
            isNull(collectionSchedule.cancelledAt),
            isNull(collectionSchedule.releasedAt),
            lte(collectionSchedule.prepareAt, deps.now().toISOString()),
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
      if (failures.length) throw failures[0];
      return { nextDueAt: null };
    },
  };
}
