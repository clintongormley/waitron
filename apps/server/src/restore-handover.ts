import type { NodeDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { connectionPair, drizzleNodeSqlite, NODE_FILE } from "@waitron/store";
import { makeBackupReadScratch } from "./admin-shutdown-backup.js";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { copyVenueFiles } from "./venue-private-copy.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { knownHandoverSuccessor } from "./start-peer-check.js";
import { beginSetupMove } from "@waitron/provisioning";
import {
  readHandoverRestriction,
  readOpenHandoverOperation,
  readHandoverEvent,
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

/** A mark survives losing node.db but names only the source. */
export async function restoreHandover(roots: Roots, source: string) {
  const successorNodeId = await readRecoveryDatabase(
    roots,
    (db) => knownHandoverSuccessor(db as NodeDatabase, source),
    NODE_FILE,
  ).catch((error: unknown) =>
    error instanceof AppError && error.code === "setup.not_ready"
      ? readOnCopy(roots, (db) => knownHandoverSuccessor(db, source)).catch(() => null)
      : null,
  );
  return successorNodeId !== null || (await hasRelinquishmentMark(roots.stateDir, source))
    ? { successorNodeId }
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
