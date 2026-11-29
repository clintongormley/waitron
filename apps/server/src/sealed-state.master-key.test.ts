import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backupKey,
  makeMasterKey,
  masterKeyId,
  packetMasterKeyId,
  sealingPublicKey,
} from "@waitron/credentials";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { decryptArtifact } from "./artifact-cipher.js";
import { loadBoxEnv } from "./box-env.js";
import { parseEnvFile } from "./env-file.js";
import { ALL_MODULES } from "./modules.js";
import {
  createSealedStateRefresher,
  readSealedStateRow,
  sealingKeyNamedBy,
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

async function writeBackupEnv(values: Record<string, string>): Promise<void> {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`);
  await writeFile(join(stateDir, "backup.env"), lines.join(""));
}

/** The refresher as boot wires it: backup.env read afresh, the matching master_keys row. */
const refresher = (log: SealedStateDeps["log"] = vi.fn()) =>
  createSealedStateRefresher({
    db: suite.db,
    node: suite.node,
    nodeId: NODE_ID,
    stateDir,
    modules: ALL_MODULES,
    resolvers: {},
    environment: "preproduction",
    readSealingKey: async () => sealingKeyNamedBy(suite.db, await loadBoxEnv({}, stateDir)),
    now: () => new Date("2026-11-29T10:00:00.000Z"),
    log,
    status: { failedSince: null, errorCode: null },
  });

const row = () => withTransaction(suite.db, (tx) => readSealedStateRow(tx, NODE_ID));

function threw(fn: () => unknown): boolean {
  try {
    fn();
  } catch {
    return true;
  }
  return false;
}

describe("the sealed row opens with the master key and with nothing the box holds", () => {
  it("opens with backup.env's master key, names it, and refuses every secret the box keeps", async () => {
    const master = makeMasterKey();
    await mintMasterKey(suite.db, { bytes: master });
    const held = heldBackupKey(master);
    await writeBackupEnv(backupKeyEnv(held));

    expect(await refresher().refresh()).toBe("sealed");
    const sealed = (await row())!;

    expect(packetMasterKeyId(sealed).toString("hex")).toBe(held.masterKeyId);
    const opened = unsealNodeState(sealed, master);
    expect(opened.map((e) => e.name)).toContain("secrets/backup.env");

    // Every value the box's own files hold, as text and decoded, whole and cut to a master key's
    // length; the backup key's bytes too. The old WBK1 reader is refused under each text value.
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
      expect(threw(() => decryptArtifact(sealed, value))).toBe(true);
    }
    for (const candidate of candidates) {
      expect(threw(() => unsealNodeState(sealed, candidate))).toBe(true);
    }
  });
});

describe("with no master key to seal to", () => {
  it("writes no row when backup.env names no numbered key", async () => {
    await mintMasterKey(suite.db);
    await writeBackupEnv({ WAITRON_BACKUP_RECOVERY_KEY: "unnumbered-backup-key" });
    const log = vi.fn();
    expect(await refresher(log).refresh()).toBe("no_key");
    expect(await row()).toBeNull();
    expect(log).toHaveBeenCalledWith("info", "backup.sealed_state_skipped", {
      reason: "no_master_key",
    });
  });

  it("writes no row when no master_keys row has backup.env's master key id", async () => {
    await mintMasterKey(suite.db);
    await writeBackupEnv(backupKeyEnv(heldBackupKey(makeMasterKey())));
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
    await writeBackupEnv(backupKeyEnv(heldBackupKey(named)));

    expect(await refresher().refresh()).toBe("sealed");
    const sealed = (await row())!;
    expect(packetMasterKeyId(sealed).equals(masterKeyId(sealingPublicKey(named)))).toBe(true);
    expect(unsealNodeState(sealed, named).length).toBeGreaterThan(0);
    expect(threw(() => unsealNodeState(sealed, newest))).toBe(true);

    // The next refresh reads backup.env again: naming the newest key moves the row to it.
    await writeBackupEnv(backupKeyEnv(heldBackupKey(newest)));
    expect(await refresher().refresh()).toBe("sealed");
    expect(packetMasterKeyId((await row())!).equals(masterKeyId(sealingPublicKey(newest)))).toBe(
      true,
    );
  });
});
