import type { NodeDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { connectionPair, drizzleNodeSqlite, NODE_FILE } from "@waitron/store";
import { makeBackupReadScratch } from "./admin-shutdown-backup.js";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { copyVenueFiles } from "./venue-private-copy.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { pairedOrHandingOver } from "./other-box-check.js";
import { eq } from "drizzle-orm";
import {
  beginSetupMove,
  errnoOf,
  setAsideDestinations,
  START_AGAIN_SET_ASIDE_DIR,
} from "@waitron/provisioning";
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

async function handover(db: NodeDatabase) {
  const restrictions = await db
    .select()
    .from(nodeHandoverRestriction)
    .catch(() => null);
  const operations = await db
    .select()
    .from(nodeHandoverOperations)
    .catch(() => null);
  const events = await db
    .select()
    .from(nodeHandoverEvents)
    .where(eq(nodeHandoverEvents.kind, HANDOVER_EVENT.filingRelinquished))
    .catch(() => null);
  const outgoing = operations?.filter(
    (op) => op.role === "source" && !HANDOVER_CLOSED_STATES.some((state) => state === op.state),
  );
  const sources = [...(restrictions ?? []), ...(outgoing ?? [])];
  return {
    successorNodeId: restrictions?.[0]?.successorNodeId ?? outgoing?.[0]?.destinationNodeId ?? null,
    ask: !restrictions || !operations || !events || sources.length > 0 || events.length > 0,
    blocked: sources.some(
      (row) =>
        !events?.some(
          (event) => event.nodeId === row.nodeId && event.operationId === row.operationId,
        ),
    ),
    marks: new Set(events?.map((event) => event.nodeId)),
  };
}

export async function restoreHandover(roots: Roots, source: string) {
  const evidence = await readRecoveryDatabase(
    roots,
    (db) => handover(db as NodeDatabase),
    NODE_FILE,
  ).catch((error: unknown) =>
    errnoOf(error) === "ENOENT"
      ? null
      : readOnCopy(roots, handover).catch(() => ({ ask: true, successorNodeId: null })),
  );
  return evidence?.ask || !source || (await hasRestoreMark(roots.stateDir, source))
    ? { successorNodeId: evidence?.successorNodeId ?? null }
    : {};
}

export async function requireSuccessorGone(
  roots: Roots,
  source: string,
  confirmed: boolean,
  move?: { ask: boolean; successorNodeId: string | null } | null,
) {
  if (confirmed) return;
  const successorNodeId =
    move === undefined
      ? (await restoreHandover(roots, source)).successorNodeId
      : move?.ask || !source || (await hasRestoreMark(roots.stateDir, source))
        ? (move?.successorNodeId ?? null)
        : undefined;
  if (successorNodeId !== undefined)
    throw new AppError("restore.successor_unconfirmed", { successorNodeId });
}

/** The caller holds the venue lock through inspection, marking and Move. */
export async function moveSetupFiles(roots: Roots, source: string, confirmed = false) {
  const evidence = await readOnCopy(roots, async (db) => {
    const result = await handover(db);
    if (!result.ask)
      result.ask = !source || (await pairedOrHandingOver(db, source).catch(() => true));
    return result;
  }).catch(() => {
    throw new AppError("setup.not_ready", {});
  });
  if (evidence?.blocked) throw new AppError("setup.not_ready", {});
  await requireSuccessorGone(roots, source, confirmed, evidence);
  for (const id of evidence?.marks ?? [])
    if (!(await hasRelinquishmentMark(roots.stateDir, id)))
      await writeRelinquishmentMark(roots.stateDir, id);
  return beginSetupMove(roots);
}
