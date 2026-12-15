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
import { hasRelinquishmentMark } from "./stop-mark.js";
import "./errors.js";

type Roots = { stateDir: string; venueDir: string };

// Only a private copy may roll back a journal or rebuild a missing WAL index.
async function readOnCopy(roots: Roots, source: string) {
  const scratch = await makeBackupReadScratch(roots.stateDir, "handover-");
  try {
    const refuse = (): never => {
      throw new AppError("setup.not_ready", {});
    };
    if (!(await copyVenueFiles(roots.venueDir, scratch, refuse, NODE_FILE))) return null;
    using file = new DatabaseSync(join(scratch, NODE_FILE));
    const node = drizzleNodeSqlite(connectionPair(file, file), { schema: {} });
    return await knownHandoverSuccessor(node as unknown as NodeDatabase, source);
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
      ? readOnCopy(roots, source).catch(() => null)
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
