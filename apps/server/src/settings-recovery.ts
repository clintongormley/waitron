import { lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ALL_MODULES } from "@waitron/composition";
import { loadKeyRing, nodeSigningPublicKey } from "@waitron/credentials";
import { readMembershipTrustSetTx, readNodeMembership, type Transaction } from "@waitron/db";
import { isMembershipDocument, servingPrimaryNodeId, standingOf } from "@waitron/membership";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import { AppError, decodeMasterKeyCode, readVariable } from "@waitron/shared";
import {
  connectionPair,
  drizzleNodeSqlite,
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  NODE_FILE,
  NODE_WAL_FILE,
  REPLACED_RESET_FILE,
  RESET_REQUEST_FILE,
} from "@waitron/store";
import { loadBoxEnv } from "./box-env.js";
import { readImmutableNodeDb } from "./emergency-copy-check.js";
import { publishNodeDb } from "./emergency-copy-placement.js";
import { errnoOf } from "./errno.js";
import { readSetupDatabase } from "./first-setup-database-holdings.js";
import type { FirstSetupRoots } from "./first-setup-resolution-inspection.js";
import { readNodeIdentityKey } from "./node-identity.js";
import { readSealedStateRow, unsealNodeState } from "./sealed-state.js";
import { hasRelinquishmentMark, hasReplacementMark } from "./stop-mark.js";

async function present(file: string) {
  return lstat(file).then(
    () => true,
    (error: unknown) => errnoOf(error) !== "ENOENT",
  );
}

export async function settingsRecovery(roots: FirstSetupRoots, base: NodeJS.ProcessEnv) {
  const { stateDir, venueDir } = roots;
  const env = await loadBoxEnv(base, stateDir);
  const id = readVariable(env, "WAITRON_NODE_ID");
  if (!id || (await present(join(venueDir, NODE_FILE)))) return;
  for (const name of [NODE_WAL_FILE, NODE_FILE + "-shm", NODE_FILE + "-journal"])
    if (await present(join(venueDir, name))) return;
  if (
    (await hasReplacementMark(stateDir)) ||
    (await hasRelinquishmentMark(stateDir, id)) ||
    (await readRestoreFlowPhase(stateDir))
  )
    return;
  for (const name of [RESET_REQUEST_FILE, REPLACED_RESET_FILE, ENVIRONMENT_RECOVERY_MOVE_FILE])
    if (await present(join(stateDir, name))) return;
  let recovery:
    | { status: { copy: boolean; spare: boolean }; restore: (code: string) => Promise<void> }
    | undefined;
  await readSetupDatabase(roots, ALL_MODULES, async (connection) => {
    const db = drizzleNodeSqlite(connectionPair(connection, connection), {
      schema: {},
    }) as unknown as Transaction;
    const held = await readNodeMembership(db);
    if (
      !isMembershipDocument(held) ||
      servingPrimaryNodeId(held) !== id ||
      standingOf(held, id) !== "serving-primary"
    )
      return;
    const keys = await readMembershipTrustSetTx(db);
    const expected = keys[id];
    if (!expected) return;
    const spare = held.body.nodes.some(
      (n) => n.standing === "serving-secondary" && keys[n.nodeId] !== undefined,
    );
    const packet = await readSealedStateRow(db, id);
    recovery = {
      status: { copy: packet !== null, spare },
      async restore(code: string) {
        if (!packet) throw new AppError("setup.attempt_conflict", {});
        const dump = unsealNodeState(packet, decodeMasterKeyCode(code)).find(
          (entry) => entry.name === "node.dump",
        );
        if (!dump) throw new AppError("backup.artifact_invalid", { reason: "node.dump" });
        const dir = await mkdtemp(join(venueDir, ".settings-"));
        try {
          const staged = join(dir, NODE_FILE);
          await writeFile(staged, dump.bytes, { mode: 0o600, flag: "wx" });
          const key = await readImmutableNodeDb(staged, (node) =>
            readNodeIdentityKey(node, loadKeyRing(env), id),
          );
          if (nodeSigningPublicKey(key) !== expected)
            throw new AppError("node.identity_mismatch", {});
          await publishNodeDb(staged, venueDir);
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      },
    };
  });
  return recovery;
}
