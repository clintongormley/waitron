import { lstat, mkdtemp, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createProblemReportStore } from "./problem-report-store.js";
import { join, relative } from "node:path";
import { ALL_MODULES } from "@waitron/composition";
import { loadKeyRing, nodeSigningPublicKey, masterKeyId } from "@waitron/credentials";
import {
  masterKeys,
  readMembershipTrustSetTx,
  readNodeMembership,
  type Transaction,
} from "@waitron/db";
import { isMembershipDocument, servingPrimaryNodeId, standingOf } from "@waitron/membership";
import { DatabaseSync } from "node:sqlite";
import type { Database } from "@waitron/db";
import { changeUnfinished, replacedOrHandedOver } from "./other-box-check.js";
import { withBackupReadScratch } from "./admin-shutdown-backup.js";
import { copyVenueFiles } from "./venue-private-copy.js";
import { AppError, readVariable } from "@waitron/shared";
import {
  connectionPair,
  drizzleNodeSqlite,
  NODE_FILE,
  KEPT_SETTINGS_DIR,
  JOURNAL_SUFFIX,
  SIDE_FILE_SUFFIXES,
} from "@waitron/store";
import { mkdirDurable } from "./fs-atomic.js";
import { reachDisk } from "./sync-path.js";
import { loadBoxEnv } from "./box-env.js";
import { readImmutableNodeDb } from "./emergency-copy-check.js";
import { publishNodeDb } from "./emergency-copy-placement.js";
import { errnoOf } from "./errno.js";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { box } from "@waitron/node-db";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { damageOf, readSetupDatabase } from "./first-setup-database-holdings.js";
import type { Logger } from "./logger.js";
import type { FirstSetupRoots } from "./first-setup-resolution-inspection.js";
import { readNodeIdentityKey } from "./node-identity.js";
import { openRecoveryEntries, recoveryRecipient } from "./archive-recovery.js";
import { readSealedStateRow } from "./sealed-state.js";

async function present(file: string) {
  return lstat(file).then(
    () => true,
    (error: unknown) => errnoOf(error) !== "ENOENT",
  );
}

async function keepSettings({ venueDir, stateDir }: FirstSetupRoots) {
  const parent = join(venueDir, KEPT_SETTINGS_DIR);
  await mkdirDurable(parent, 0o700);
  if (!(await lstat(parent)).isDirectory()) throw new AppError("setup.not_ready", {});
  let kept: string | undefined;
  // Move the main file first so an interruption cannot boot it without its committed log.
  for (const suffix of ["", ...SIDE_FILE_SUFFIXES, JOURNAL_SUFFIX]) {
    const name = NODE_FILE + suffix;
    const source = join(venueDir, name);
    if (!(await present(source))) continue;
    if (!kept) {
      kept = await mkdtemp(join(parent, "settings-"));
      await reachDisk(parent);
    }
    await rename(source, join(kept, name));
    await reachDisk(kept);
    await reachDisk(venueDir);
    if (!suffix) {
      const reports = createProblemReportStore(
        stateDir,
        () => true,
        () => new Date(),
      );
      await reports
        .save("setup", {
          reportId: randomUUID(),
          deviceName: "Setup",
          description: "Box settings kept",
          text: JSON.stringify({ file: relative(venueDir, join(kept, name)) }),
        })
        .catch(() => undefined);
    }
  }
  return parent;
}

export async function settingsRecovery(
  roots: FirstSetupRoots,
  base: NodeJS.ProcessEnv,
  log?: Logger,
) {
  const { stateDir, venueDir } = roots;
  const env = await loadBoxEnv(base, stateDir);
  const id = readVariable(env, "WAITRON_NODE_ID");
  if (!id) return;
  const identity = async (db: Database) => {
    if (
      db.all<{ integrity_check: string }>(sql`pragma integrity_check`)[0]?.integrity_check !== "ok"
    )
      return [];
    return db
      .select({ id: box.nodeId })
      .from(box)
      .where(and(eq(box.nodeId, id), isNotNull(box.signingKeyCiphertext)));
  };
  try {
    const [key] = await readRecoveryDatabase(roots, identity, NODE_FILE).catch(
      async (error: unknown) => {
        if (!(error instanceof AppError && error.code === "setup.not_ready")) throw error;
        // Only a private copy may replay a rollback journal or reconstruct missing shared memory.
        return withBackupReadScratch(stateDir, "settings-", async (scratch) => {
          if (
            !(await copyVenueFiles(
              venueDir,
              scratch,
              () => {
                throw error;
              },
              NODE_FILE,
            ))
          )
            throw error;
          using connection = new DatabaseSync(join(scratch, NODE_FILE));
          return await identity(
            drizzleNodeSqlite(connectionPair(connection, connection), {
              schema: {},
            }) as unknown as Database,
          );
        });
      },
    );
    if (key) return;
  } catch (error) {
    if (errnoOf(error) !== "ENOENT" && !damageOf(error)) throw error;
  }
  if ((await replacedOrHandedOver(stateDir, id)) || (await changeUnfinished(stateDir))) return;
  const primary = async (db: Transaction) => {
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
    return { expected, spare };
  };
  let inspected = false;
  let role: Awaited<ReturnType<typeof primary>>;
  let recovery:
    | { status: { copy: boolean; spare: boolean }; restore: (code: string) => Promise<void> }
    | undefined;
  const result = await readSetupDatabase(roots, ALL_MODULES, async (connection) => {
    const db = drizzleNodeSqlite(connectionPair(connection, connection), {
      schema: {},
    }) as unknown as Transaction;
    role = await primary(db);
    inspected = true;
    if (!role) return;
    const { expected, spare } = role;
    const packet = await readSealedStateRow(db, id);
    const names = packet
      ? await db.select({ name: masterKeys.name, publicKey: masterKeys.publicKey }).from(masterKeys)
      : [];
    recovery = {
      status: { copy: packet !== null, spare },
      async restore(code: string) {
        if (!packet) throw new AppError("setup.attempt_conflict", {});
        const recipient = recoveryRecipient(packet);
        const entries = await openRecoveryEntries(
          packet,
          code,
          recipient,
          async () => names.find((row) => masterKeyId(row.publicKey).equals(recipient))?.name,
        );
        const dump = entries.find((entry) => entry.name === "node.dump");
        if (!dump) throw new AppError("backup.artifact_invalid", { reason: "node.dump" });
        await withBackupReadScratch(stateDir, "settings-", async (dir) => {
          const staged = join(dir, NODE_FILE);
          await writeFile(staged, dump.bytes, { mode: 0o600, flag: "wx" });
          const key = await readImmutableNodeDb(staged, (node) =>
            readNodeIdentityKey(node, loadKeyRing(env), id),
          ).catch((error: unknown) => {
            if (
              damageOf(error) ||
              (error instanceof AppError && error.code.startsWith("credentials."))
            )
              throw new AppError("backup.artifact_invalid", { reason: "node.dump" });
            throw error;
          });
          if (nodeSigningPublicKey(key) !== expected)
            throw new AppError("backup.artifact_invalid", { reason: "node.identity_mismatch" });
          const parent = await keepSettings(roots);
          await publishNodeDb(staged, venueDir, parent);
        });
      },
    };
  }).catch((error: unknown) => {
    inspected = false;
    return { code: error instanceof AppError ? error.code : (errnoOf(error) ?? "unknown") };
  });
  if (inspected) return recovery;

  // Damage can skip the callback before it identifies a spare.
  if (!role) {
    try {
      role = await readRecoveryDatabase(roots, primary);
      if (!role) return;
    } catch (error) {
      if (errnoOf(error) === "ENOENT") return;
    }
  }
  log?.("warn", "settings.inspection_failed", {
    code: "code" in result ? result.code : "incomplete_read",
  });
  return {
    inspectionFailed: true,
    unknownRole: !role,
    status: { copy: false, spare: role?.spare ?? false },
    restore: async () => {
      throw new AppError("setup.attempt_conflict", {});
    },
  };
}
