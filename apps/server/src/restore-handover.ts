import type { NodeDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { connectionPair, drizzleNodeSqlite, NODE_FILE } from "@waitron/store";
import { makeBackupReadScratch } from "./admin-shutdown-backup.js";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { copyVenueFiles } from "./venue-private-copy.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { eq } from "drizzle-orm";
import {
  beginSetupMove,
  errnoOf,
  setAsideDestinations,
  START_AGAIN_SET_ASIDE_DIR,
} from "@waitron/provisioning";
import {
  readHandoverRestriction,
  readOpenHandoverOperation,
  readHandoverEvent,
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
async function readOnCopy<T>(roots: Roots, read: (db: NodeDatabase) => Promise<T>) {
  const scratch = await makeBackupReadScratch(roots.stateDir, "handover-");
  try {
    const refuse = (): never => {
      throw new AppError("setup.not_ready", {});
    };
    if (!(await copyVenueFiles(roots.venueDir, scratch, refuse, NODE_FILE))) return null;
    using file = new DatabaseSync(join(scratch, NODE_FILE));
    const node = drizzleNodeSqlite(connectionPair(file, file), { schema: {} });
    return await read(node as unknown as NodeDatabase);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function hasRestoreMark(stateDir: string, source: string) {
  if (await hasRelinquishmentMark(stateDir, source)) return true;
  const folders = await readdir(join(stateDir, START_AGAIN_SET_ASIDE_DIR), {
    withFileTypes: true,
  }).catch((error: unknown) => {
    if (errnoOf(error) === "ENOENT") return [];
    throw error;
  });
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const saved = join(stateDir, setAsideDestinations(folder.name).state);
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
    .select({ kind: nodeHandoverEvents.kind })
    .from(nodeHandoverEvents)
    .where(eq(nodeHandoverEvents.kind, HANDOVER_EVENT.filingRelinquished))
    .limit(1)
    .catch(() => null);
  const outgoing = operations?.filter(
    (op) => op.role === "source" && !HANDOVER_CLOSED_STATES.some((state) => state === op.state),
  );
  return {
    successorNodeId:
      restrictions?.find((row) => row.nodeId === source)?.successorNodeId ??
      outgoing?.find((row) => row.nodeId === source)?.destinationNodeId ??
      restrictions?.[0]?.successorNodeId ??
      outgoing?.[0]?.destinationNodeId ??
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
  return evidence?.ask || !source || (await hasRestoreMark(roots.stateDir, source))
    ? { successorNodeId: evidence?.successorNodeId ?? null }
    : {};
}

export async function requireSuccessorGone(roots: Roots, source: string, confirmed: boolean) {
  const { successorNodeId } = await restoreHandover(roots, source);
  if (successorNodeId !== undefined && !confirmed)
    throw new AppError("restore.successor_unconfirmed", { successorNodeId });
}

/** The caller holds the venue lock through inspection, marking and Move. */
export async function moveSetupFiles(roots: Roots, source: string) {
  let sourceFound = false;
  const evidence = await readOnCopy(roots, async (db) => {
    const restriction = await readHandoverRestriction(db, source);
    const open = restriction ?? (await readOpenHandoverOperation(db, source));
    if (!open || ("role" in open && open.role !== "source")) return null;
    sourceFound = true;
    return (
      (await readHandoverEvent(db, source, open.operationId, HANDOVER_EVENT.filingRelinquished)) !==
      null
    );
  }).catch((error: unknown) => {
    const code = error instanceof Error && "errcode" in error ? Number(error.errcode) & 255 : 0;
    if (!sourceFound && (code === 11 || code === 26)) return null;
    throw new AppError("setup.not_ready", {});
  });
  if (evidence === false) throw new AppError("setup.not_ready", {});
  if (evidence && !(await hasRelinquishmentMark(roots.stateDir, source)))
    await writeRelinquishmentMark(roots.stateDir, source);
  return beginSetupMove(roots);
}
