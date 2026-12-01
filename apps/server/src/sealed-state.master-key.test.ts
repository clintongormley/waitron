import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backupKey,
  diskRoot,
  makeMasterKey,
  masterKeyId,
  packetMasterKeyId,
  sealingPublicKey,
} from "@waitron/credentials";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { writeBackupKey } from "./backup-env-writer.js";
import { parseEnvFile } from "./env-file.js";
import { ALL_MODULES } from "./modules.js";
import {
  createSealedStateRefresher,
  readSealedStateRow,
  readSealingKeyFrom,
  unsealNodeState,
  type SealedStateDeps,
} from "./sealed-state.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { backupKeyEnv, heldBackupKey } from "./testing/backup-key.js";
import { mintMasterKey } from "./testing/master-key.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const NODE_ID = "33333333-3333-4333-8333-333333333333";
const VAULT_KEY = Buffer.from("vault-ring-key-thirty-two-bytes!").toString("base64");

let stateDir: string;
beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "sealed-state-master-key-"));
  for (const rel of RECOVERY_FILES) {
    await mkdir(join(stateDir, dirname(rel)), { recursive: true });
    await writeFile(join(stateDir, rel), `${rel}-contents`);
  }
  await writeFile(join(stateDir, "secrets.env"), `WAITRON_CREDENTIALS_KEY=${VAULT_KEY}\n`);
});
afterEach(async () => {
  await rm(stateDir, { recursive: true, force: true });
});

/** The refresher with boot's key reader. */
const refresher = (log: SealedStateDeps["log"] = vi.fn()) =>
  createSealedStateRefresher({
    db: suite.db,
    node: suite.node,
    nodeId: NODE_ID,
    stateDir,
    modules: ALL_MODULES,
    resolvers: {},
    environment: "preproduction",
    readSealingKey: () => readSealingKeyFrom(suite.db, stateDir, {}),
    now: () => new Date("2026-11-29T10:00:00.000Z"),
    log,
    status: { failedSince: null, errorCode: null },
  });

const row = () => withTransaction(suite.db, (tx) => readSealedStateRow(tx, NODE_ID));

const OTHER_MASTER_KEY = {
  code: "backup.artifact_invalid",
  params: { reason: "sealed_packet.other_master_key" },
};

describe("the sealed row opens with the master key and with nothing the box holds", () => {
  it("opens with backup.env's master key, names it, and refuses every secret the box keeps", async () => {
    const master = makeMasterKey();
    await mintMasterKey(suite.db, { bytes: master });
    const held = heldBackupKey(master);
    await writeBackupKey(stateDir, held);
    const root = diskRoot(master);
    await mkdir(join(stateDir, "disk-root"));
    await writeFile(join(stateDir, "disk-root", held.masterKeyId), root);

    expect(await refresher().refresh()).toBe("sealed");
    const sealed = (await row())!;

    expect(packetMasterKeyId(sealed).toString("hex")).toBe(held.masterKeyId);
    const opened = unsealNodeState(sealed, master);
    expect(opened.map((e) => e.name)).toContain("secrets/backup.env");
    expect(opened.some((entry) => Buffer.from(entry.bytes).includes(root))).toBe(false);

    // Every value the box's own files hold, as text and decoded, whole and cut to a master key's
    // length; the backup key's bytes too.
    const values = [
      ...Object.values(backupKeyEnv(held)),
      ...Object.values(
        parseEnvFile(
          Buffer.from(opened.find((e) => e.name === "secrets/secrets.env")!.bytes).toString(),
        ),
      ),
    ];
    expect(values).toContain(VAULT_KEY);
    expect(values).toContain(held.key);
    const candidates = [backupKey(master, 1)];
    for (const value of values) {
      for (const bytes of [
        Buffer.from(value, "utf8"),
        Buffer.from(value, "base64url"),
        Buffer.from(value, "base64"),
        Buffer.from(value, "hex"),
      ]) {
        candidates.push(bytes, bytes.subarray(0, 16));
      }
    }
    expect(candidates.filter((c) => c.length === 16).length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(() => unsealNodeState(sealed, candidate)).toThrow(
        expect.objectContaining(
          candidate.length === 16 ? OTHER_MASTER_KEY : { code: "master_key.code_invalid" },
        ),
      );
    }
  });
});

describe("with no master key to seal to", () => {
  it("writes no row when backup.env names no numbered key", async () => {
    await mintMasterKey(suite.db);
    await writeFile(
      join(stateDir, "backup.env"),
      "WAITRON_BACKUP_RECOVERY_KEY=unnumbered-backup-key\n",
    );
    const log = vi.fn();
    expect(await refresher(log).refresh()).toBe("no_key");
    expect(await row()).toBeNull();
    expect(log).toHaveBeenCalledWith("info", "backup.sealed_state_skipped", {
      reason: "no_master_key",
    });
  });

  it("writes no row when no master_keys row has backup.env's master key id", async () => {
    await mintMasterKey(suite.db);
    await writeBackupKey(stateDir, heldBackupKey(makeMasterKey()));
    const log = vi.fn();
    expect(await refresher(log).refresh()).toBe("no_key");
    expect(await row()).toBeNull();
    expect(log).toHaveBeenCalledWith("info", "backup.sealed_state_skipped", {
      reason: "no_master_key",
    });
  });
});

describe("which master key the row is sealed to", () => {
  it("follows backup.env's master key, not the newest master_keys row", async () => {
    const named = makeMasterKey();
    const newest = makeMasterKey();
    await mintMasterKey(suite.db, { bytes: named });
    await mintMasterKey(suite.db, { bytes: newest });
    await writeBackupKey(stateDir, heldBackupKey(named));

    expect(await refresher().refresh()).toBe("sealed");
    const sealed = (await row())!;
    expect(packetMasterKeyId(sealed).equals(masterKeyId(sealingPublicKey(named)))).toBe(true);
    expect(unsealNodeState(sealed, named).length).toBeGreaterThan(0);
    expect(() => unsealNodeState(sealed, newest)).toThrow(
      expect.objectContaining(OTHER_MASTER_KEY),
    );

    // The next refresh reads backup.env again: naming the newest key moves the row to it.
    await writeBackupKey(stateDir, heldBackupKey(newest));
    expect(await refresher().refresh()).toBe("sealed");
    expect(packetMasterKeyId((await row())!).equals(masterKeyId(sealingPublicKey(newest)))).toBe(
      true,
    );
  });
});
