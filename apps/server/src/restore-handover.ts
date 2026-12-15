import type { NodeDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { NODE_FILE } from "@waitron/store";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { knownHandoverSuccessor } from "./start-peer-check.js";
import { hasRelinquishmentMark } from "./stop-mark.js";
import "./errors.js";

type Roots = { stateDir: string; venueDir: string };

/** A mark survives losing node.db but names only the source. */
export async function restoreHandover(roots: Roots, source: string) {
  const successorNodeId = await readRecoveryDatabase(
    roots,
    (db) => knownHandoverSuccessor(db as NodeDatabase, source),
    NODE_FILE,
  ).catch(() => null); // Recovery can replace a missing or damaged database.
  return successorNodeId !== null || (await hasRelinquishmentMark(roots.stateDir, source))
    ? { successorNodeId }
    : {};
}

export async function requireSuccessorGone(roots: Roots, source: string, confirmed: boolean) {
  const { successorNodeId } = await restoreHandover(roots, source);
  if (successorNodeId !== undefined && !confirmed)
    throw new AppError("restore.successor_unconfirmed", { successorNodeId });
}
