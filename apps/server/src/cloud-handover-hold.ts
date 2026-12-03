import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { NodeTransaction } from "@waitron/db";
import { nodeHandoverEvents, type HandoverEvent } from "@waitron/node-db";
import {
  connectionPair,
  drizzleNodeSqlite,
  immutableFileUrl,
  NODE_FILE,
  NODE_WAL_FILE,
} from "@waitron/store";
import { desc, eq, sql } from "drizzle-orm";
import { bootReader, type BootReading } from "./boot-reader.js";

export const CLOUD_HANDOVER_HOLD = "cloud_handover_hold";
export const CLOUD_HANDOVER_HOLD_MS = 20_000;
export const CLOUD_RETURN_PAUSED =
  "This box is waiting for a planned Cloud handover. Wait 20 seconds and run this command again.";
export const readHandoverBoot = bootReader().readBoot;

export function latestCloudHold(node: Pick<NodeTransaction, "select">) {
  return node
    .select({ eventId: nodeHandoverEvents.eventId, detail: nodeHandoverEvents.detail })
    .from(nodeHandoverEvents)
    .where(eq(nodeHandoverEvents.kind, CLOUD_HANDOVER_HOLD))
    .orderBy(desc(sql`rowid`))
    .limit(1)
    .get();
}

/** Null if the recorded deadline and the current boot clock cannot be compared. */
export function cloudHoldActive({ bootId, untilMs }: HandoverEvent["detail"], boot: BootReading) {
  if (typeof bootId !== "string" || boot.id === null || typeof untilMs !== "number") return null;
  return boot.ms < (boot.id === bootId ? untilMs : CLOUD_HANDOVER_HOLD_MS);
}

/** The caller already holds the venue lock, so no other process can issue another confirmation. */
export async function cloudReturnPaused(
  venueDir: string,
  out: (line: string) => void,
  readBoot = readHandoverBoot,
) {
  const path = join(venueDir, NODE_FILE);
  try {
    if (lstatSync(path, { throwIfNoEntry: false }) === undefined) return false;
    // An ordinary read can create side files. An immutable read skips a hold still in the WAL.
    const wal = lstatSync(join(venueDir, NODE_WAL_FILE), { throwIfNoEntry: false });
    if (!wal?.size) {
      using file = new DatabaseSync(immutableFileUrl(path), {
        readOnly: true,
        allowExtension: false,
      });
      if (!file.prepare("select 1 from sqlite_schema where name = 'node_handover_events'").get())
        return false;
      const node = drizzleNodeSqlite(connectionPair(file, file), { schema: {} });
      const hold = latestCloudHold(node);
      if (hold === undefined) return false;
      const active = cloudHoldActive(hold.detail, readBoot());
      if (active !== null) return active;
    }
  } catch {
    // A restore can replace an unreadable node.db after any possible hold has expired.
  }
  out("Checking for a planned Cloud handover. This box is waiting 20 seconds.");
  await new Promise<void>((resolve) => setTimeout(resolve, CLOUD_HANDOVER_HOLD_MS));
  return false;
}
