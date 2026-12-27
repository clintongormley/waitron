import { SetupDatabaseReadFailed } from "./setup-database-read-failed.js";
import type { Database, NodeDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { connectionPair, drizzleNodeSqlite, NODE_FILE, VENUE_FILE } from "@waitron/store";
import { withBackupReadScratch } from "./admin-shutdown-backup.js";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { copyVenueFiles } from "./venue-private-copy.js";
import { readSetupDatabase } from "./first-setup-database-holdings.js";
import { checkMoveFiles, readRecoveryDatabase, venueFile } from "./recovery-environment.js";
import { eq } from "drizzle-orm";
import { beginSetupMove, errnoOf, setAsideStateFolders } from "@waitron/provisioning";
import {
  HANDOVER_CLOSED_STATES,
  nodeHandoverRestriction,
  nodeHandoverOperations,
  nodeHandoverEvents,
} from "@waitron/node-db";
import { HANDOVER_EVENT } from "./handover-store.js";
import { hasRelinquishmentMark, writeRelinquishmentMark } from "./stop-mark.js";
import "./errors.js";

type Roots = { stateDir: string; venueDir: string };

// Only a private copy may roll back a journal or rebuild a missing WAL index.
export async function readOnCopy<T>(
  roots: Roots,
  read: (db: Database & NodeDatabase, file: DatabaseSync) => Promise<T>,
  name: typeof VENUE_FILE | typeof NODE_FILE = NODE_FILE,
) {
  return withBackupReadScratch(roots.stateDir, "handover-", async (scratch) => {
    const refuse = (): never => {
      throw new AppError("setup.not_ready", {});
    };
    if (!(await copyVenueFiles(roots.venueDir, scratch, refuse, name))) return null;
    using file = new DatabaseSync(join(scratch, name));
    const db = drizzleNodeSqlite(connectionPair(file, file), { schema: {} });
    return await read(db as unknown as Database & NodeDatabase, file);
  });
}

async function hasRestoreMark(stateDir: string, source: string) {
  if (await hasRelinquishmentMark(stateDir, source)) return true;
  for (const saved of await setAsideStateFolders(stateDir)) {
    if (await hasRelinquishmentMark(saved, source)) return true;
  }
  return false;
}

async function handover(db: NodeDatabase, source: string) {
  const restrictions = await db
    .select()
    .from(nodeHandoverRestriction)
    .catch(() => null);
  const operations = await db
    .select()
    .from(nodeHandoverOperations)
    .catch(() => null);
  const events = await db
    .select({ nodeId: nodeHandoverEvents.nodeId, operationId: nodeHandoverEvents.operationId })
    .from(nodeHandoverEvents)
    .where(eq(nodeHandoverEvents.kind, HANDOVER_EVENT.filingRelinquished))
    .catch(() => null);
  const outgoing = operations?.filter(
    (op) => op.role === "source" && !HANDOVER_CLOSED_STATES.some((state) => state === op.state),
  );
  return {
    events,
    sources: [...(restrictions ?? []), ...(outgoing ?? [])],
    successorNodeId:
      restrictions?.find((row) => row.nodeId === source)?.successorNodeId ??
      outgoing?.find((row) => row.nodeId === source)?.destinationNodeId ??
      null,
    ask:
      !restrictions ||
      !operations ||
      !events ||
      restrictions.length > 0 ||
      !!outgoing?.length ||
      events.length > 0,
  };
}

export async function restoreHandover(roots: Roots, source: string) {
  const evidence = await readRecoveryDatabase(
    roots,
    (db) => handover(db as NodeDatabase, source),
    NODE_FILE,
  ).catch((error: unknown) =>
    errnoOf(error) === "ENOENT" ? null : readOnCopy(roots, (db) => handover(db, source)),
  );
  return successorQuestion(roots, source, evidence);
}

async function successorQuestion(
  roots: Roots,
  source: string,
  evidence: Awaited<ReturnType<typeof handover>> | null,
) {
  return evidence?.ask ||
    !source ||
    (!evidence && (await venueFile(roots))) ||
    (await hasRestoreMark(roots.stateDir, source))
    ? { successorNodeId: evidence?.successorNodeId ?? null }
    : {};
}

export async function requireSuccessorGone(roots: Roots, source: string, confirmed: boolean) {
  if (confirmed) return;
  const { successorNodeId } = await restoreHandover(roots, source);
  if (successorNodeId !== undefined)
    throw new AppError("restore.successor_unconfirmed", { successorNodeId });
}

export async function inspectSetupMove(roots: Roots, source: string) {
  const readable = await checkMoveFiles(roots);
  const evidence = !readable.has(NODE_FILE)
    ? null
    : await readOnCopy(roots, (db) => handover(db, source)).catch((error: unknown) => {
        throw new SetupDatabaseReadFailed("handover check failed", error);
      });
  if (
    evidence?.sources.some(
      (row) =>
        !evidence.events?.some(
          (event) => event.nodeId === row.nodeId && event.operationId === row.operationId,
        ),
    )
  ) {
    if (!evidence.events) throw new AppError("setup.not_ready", {});
    if (readable.has(VENUE_FILE)) {
      const venue = await readSetupDatabase(roots, []);
      if (venue.kind !== "damaged" || venue.seen.kept) throw new AppError("setup.not_ready", {});
    }
  }
  return evidence;
}

/** The caller holds the venue lock through inspection, marking and Move. */
export async function moveSetupFiles(
  roots: Roots,
  source: string,
  confirmed = false,
  beforeMove?: () => Promise<void>,
) {
  const evidence = await inspectSetupMove(roots, source);
  if (!confirmed)
    throw new AppError("restore.successor_unconfirmed", {
      successorNodeId: evidence?.successorNodeId ?? null,
    });
  for (const id of new Set(evidence?.events?.map((event) => event.nodeId)))
    if (!(await hasRelinquishmentMark(roots.stateDir, id)))
      await writeRelinquishmentMark(roots.stateDir, id);
  await beforeMove?.();
  return beginSetupMove(roots);
}
