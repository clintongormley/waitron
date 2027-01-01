import { desc, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { handoverActivations, nodes, type Database, type Transaction } from "@waitron/db";
import { readCompletedReturns } from "./return-completion.js";
import type { Declaration } from "./handover-emergency-api.js";

export async function readHandoverIntervals(tx: Transaction) {
  const source = alias(nodes, "source");
  const destination = alias(nodes, "destination");
  const rows = await tx
    .select({
      operationId: handoverActivations.operationId,
      sourceName: source.name,
      destinationName: destination.name,
      evidence: handoverActivations.evidence,
      activatedAt: handoverActivations.activatedAt,
    })
    .from(handoverActivations)
    .innerJoin(source, eq(source.id, handoverActivations.sourceNodeId))
    .innerJoin(destination, eq(destination.id, handoverActivations.destinationNodeId))
    .where(eq(handoverActivations.scenario, "emergency"))
    .orderBy(desc(handoverActivations.activatedAt), asc(handoverActivations.operationId));
  const completed = await readCompletedReturns(tx);
  return rows.map(({ evidence, ...row }) => {
    const declaration = evidence.body as Declaration;
    return {
      ...row,
      inventoryReceived: completed.has(row.operationId),
      lastChangeAtMs: declaration.lastCopy.lastChangeAtMs,
      declaredAtMs: declaration.declaredAtMs,
      reason: declaration.reason,
    };
  });
}

/** The latest takeover from `sourceNodeId` this box activated, or null when there is none. */
export async function latestTakeoverFrom(db: Database, sourceNodeId: string) {
  const [row] = await db
    .select({
      operationId: handoverActivations.operationId,
    })
    .from(handoverActivations)
    .where(eq(handoverActivations.sourceNodeId, sourceNodeId))
    .orderBy(desc(handoverActivations.activatedAt), desc(handoverActivations.operationId))
    .limit(1);
  return row ?? null;
}
