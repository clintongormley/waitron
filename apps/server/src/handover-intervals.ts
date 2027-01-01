import { desc, eq } from "drizzle-orm";
import { handoverActivations, type Database } from "@waitron/db";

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
