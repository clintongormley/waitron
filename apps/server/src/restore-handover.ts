import { SetupDatabaseReadFailed } from "./setup-database-read-failed.js";
import type { Database, NodeDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  connectionPair,
  drizzleNodeSqlite,
  NODE_FILE,
  SQLITE_HEADER_BYTES,
  VENUE_FILE,
} from "@waitron/store";
import { makeBackupReadScratch } from "./admin-shutdown-backup.js";
import { lstat, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { copyVenueFiles } from "./venue-private-copy.js";
import { readSetupDatabase } from "./first-setup-database-holdings.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { eq } from "drizzle-orm";
import { beginSetupMove, errnoOf, setAsideStateFolders } from "@waitron/provisioning";
import {
  nodePairLink,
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
  read: (db: Database & NodeDatabase) => Promise<T>,
  name: typeof VENUE_FILE | typeof NODE_FILE = NODE_FILE,
) {
  const scratch = await makeBackupReadScratch(roots.stateDir, "handover-");
  try {
    const refuse = (): never => {
      throw new AppError("setup.not_ready", {});
    };
    if (!(await copyVenueFiles(roots.venueDir, scratch, refuse, name))) return null;
    using file = new DatabaseSync(join(scratch, name));
    const db = drizzleNodeSqlite(connectionPair(file, file), { schema: {} });
    return await read(db as unknown as Database & NodeDatabase);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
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

async function venueFile(roots: Roots) {
  return lstat(join(roots.venueDir, VENUE_FILE)).catch((error: unknown) => {
    if (errnoOf(error) === "ENOENT") return null;
    throw new SetupDatabaseReadFailed("venue file check failed", error);
  });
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

export async function requireSuccessorGone(
  roots: Roots,
  source: string,
  confirmed: boolean,
  move?: Awaited<ReturnType<typeof handover>> | null,
) {
  if (confirmed) return;
  const { successorNodeId } = await (move === undefined
    ? restoreHandover(roots, source)
    : successorQuestion(roots, source, move));
  if (successorNodeId !== undefined)
    throw new AppError("restore.successor_unconfirmed", { successorNodeId });
}

/** The caller holds the venue lock through inspection, marking and Move. */
export async function moveSetupFiles(
  roots: Roots,
  source: string,
  confirmed = false,
  beforeMove?: () => Promise<void>,
) {
  const evidence = await readOnCopy(roots, async (db) => {
    const result = await handover(db, source);
    if (!result.ask) {
      const pairs = await db
        .select({ id: nodePairLink.nodeId })
        .from(nodePairLink)
        .limit(1)
        .catch(() => null);
      result.ask = !pairs || pairs.length > 0;
    }
    return result;
  }).catch((error: unknown) => {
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
    const file = await venueFile(roots);
    // Opening a file shorter than SQLite's header can discard its write-ahead log.
    if (file && !file.isFile()) throw new AppError("setup.not_ready", {});
    if (file && file.size >= SQLITE_HEADER_BYTES) {
      const venue = await readSetupDatabase(roots, []);
      if (venue.kind !== "damaged" || venue.seen.kept) throw new AppError("setup.not_ready", {});
    }
  }
  await requireSuccessorGone(roots, source, confirmed, evidence);
  for (const id of new Set(evidence?.events?.map((event) => event.nodeId)))
    if (!(await hasRelinquishmentMark(roots.stateDir, id)))
      await writeRelinquishmentMark(roots.stateDir, id);
  await beforeMove?.();
  return beginSetupMove(roots);
}
