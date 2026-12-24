import { readVariable } from "@waitron/shared";
import {
  VENUE_DIR_NAME,
  TRADING_ENV_FILE,
  VENUE_FILE,
  BACKUP_ENV_FILE,
  CLOUD_CONNECTION_FILE,
  CLOUD_STAFF_KEY_FILE,
} from "@waitron/store";

import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
// The store backup query forbids PRAGMAs; this read-only copy needs integrity_check.
import { DatabaseSync } from "node:sqlite";
import { readVenue, openVenueDatabase } from "@waitron/db";
import { loadBackupKey } from "../src/backup-config.js";
import { backupKeyFrameInput } from "../src/backup-key-record.js";
import { loadBoxEnv } from "../src/box-env.js";
import { encryptArtifact } from "../src/artifact-cipher.js";
import { compressArchive } from "../src/backup-compression.js";
import { runOnce } from "../src/backup-sweep.js";
import { validateArtifact, writeValidated } from "../src/restore.js";
import { ALL_MODULES } from "../src/modules.js";
import { parseEnvFile } from "../src/env-file.js";
import { BACKUP_STAGING_DIR } from "../src/start-space.js";

// This process handles only disposable integration roots and never starts a server or workers.
const root = await realpath(resolve(process.env.CLOUD_TEST_ROOT ?? ""));
const temporary = await realpath(tmpdir());
assert(root.startsWith(temporary + sep) && root.includes("cloud-integration-backup-"));
const networkDenied = await new Promise<boolean>((done) => {
  try {
    const socket = createConnection({ host: "127.0.0.1", port: 9 });
    socket.once("error", (error) =>
      done((error as NodeJS.ErrnoException).code === "ERR_ACCESS_DENIED"),
    );
    socket.once("connect", () => {
      socket.destroy();
      done(false);
    });
  } catch (error) {
    done((error as NodeJS.ErrnoException).code === "ERR_ACCESS_DENIED");
  }
});
let input = "";
for await (const chunk of process.stdin) {
  input += String(chunk);
  assert(input.length < 65536);
}
const request = JSON.parse(input) as {
  command: "capture" | "restore";
  recoveryKey: string;
  masterKey?: string;
  sourceNodeId?: string;
  modules?: Record<string, number>;
  expectedVenue?: string;
  stateSubdir?: "state";
};
assert(/^[A-Za-z0-9_-]{43}$/.test(request.recoveryKey));
assert(request.stateSubdir === undefined || request.stateSubdir === "state");
const stateDir = request.stateSubdir === "state" ? join(root, "state") : root;
const validation = {
  recoveryKey: request.recoveryKey,
  stateDir,
  stagingDir: join(stateDir, BACKUP_STAGING_DIR),
  modules: ALL_MODULES,
  migrationsRoot: null,
  environment: "preproduction" as const,
};
const exists = async (name: string, directory = root) => {
  try {
    await stat(join(directory, name));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return false;
  }
};
if (request.command === "capture") {
  assert(networkDenied, "Run this fixture with Node network permission denied");
  // No lock: Cloud's runner captures while the fixture server on this folder is still running.
  const store = await openVenueDatabase(join(root, VENUE_DIR_NAME), { exclusive: false });
  try {
    const held = loadBackupKey(await loadBoxEnv({}, stateDir));
    assert(held, "Source box has no numbered backup key");
    const frame = backupKeyFrameInput(held);
    let artifact: Uint8Array | undefined;
    let errorCode: string | null = null;
    await runOnce({
      nodeId: readVariable(
        parseEnvFile(await readFile(join(stateDir, TRADING_ENV_FILE), "utf8")),
        "WAITRON_NODE_ID",
      )!,
      backends: [],
      cloud: {
        // The real target flushes with fsync, which the permission model refuses, so this one
        // compresses and seals the entries in memory.
        target: {
          id: "cloud",
          roomNeeded: async () => 0,
          async store({ entries, signal }) {
            const chunks: Uint8Array[] = [];
            for await (const chunk of compressArchive(entries(), signal)) chunks.push(chunk);
            artifact = encryptArtifact(Buffer.concat(chunks), request.recoveryKey);
            return { stored: true, errorCode: null };
          },
        },
        readClock: async () => ({ timeZone: "UTC", dayCutover: "04:00", cutoverChanges: [] }),
      },
      db: store.venue,
      node: store.node,
      modules: ALL_MODULES,
      environment: "preproduction",
      resolvers: {},
      stateDir,
      backupKey: frame,
      stagingDir: validation.stagingDir,
      retain: 100,
      retainDays: 3650,
      destinationTimeoutMs: 15 * 60 * 1000,
      signal: new AbortController().signal,
      log: () => {},
      onDestinationResult: (result) => {
        errorCode = result.uploadErrorCode;
      },
      archive: (file) => store.venue.archiveTo(file),
    });
    // The sweep reports a Cloud failure instead of throwing it.
    assert(artifact, `Waitron did not capture a Cloud copy (${errorCode})`);
    const checked = await validateArtifact({
      ...validation,
      artifact,
      skipSecrets: true,
      markKey: frame.backupKey,
    });
    try {
      assert(checked.sealedRecovery, "Captured archive has no sealed recovery files");
      const trading = checked.secretEntries.find((entry) => entry.name === "secrets/trading.env");
      assert(trading);
      const identity = parseEnvFile(Buffer.from(trading.bytes).toString());
      const venue = await readVenue(store.venue);
      await writeFile(join(root, "captured.backup.enc"), artifact, { mode: 0o600 });
      console.log(
        JSON.stringify({
          networkDenied,
          manifest: checked.manifest,
          sourceNodeId: readVariable(identity, "WAITRON_NODE_ID"),
          venueName: venue.name,
          entries: [...checked.secretEntries.map((entry) => entry.name), "sealed.wsp"],
        }),
      );
    } finally {
      await checked.discard();
    }
  } finally {
    await store.close();
  }
} else if (request.command === "restore") {
  assert.equal(
    await exists(`${VENUE_DIR_NAME}/${VENUE_FILE}`),
    false,
    "Restore target must be fresh",
  );
  const artifact = await readFile(join(root, "input.backup.enc"));
  assert(request.masterKey, "Restore needs the venue master key");
  const checked = await validateArtifact({ ...validation, artifact, masterKey: request.masterKey });
  try {
    assert.deepEqual(checked.manifest.modules, request.modules);
    const trading = checked.secretEntries.find((entry) => entry.name === "secrets/trading.env");
    assert(trading);
    assert.equal(
      readVariable(parseEnvFile(Buffer.from(trading.bytes).toString()), "WAITRON_NODE_ID"),
      request.sourceNodeId,
    );
    assert(!checked.secretEntries.some((entry) => entry.name.startsWith("secrets/cloud/")));
    {
      const db = new DatabaseSync(checked.databasePath, { readOnly: true });
      try {
        assert.deepEqual(
          db
            .prepare("PRAGMA integrity_check")
            .all()
            .map((row) => row.integrity_check),
          ["ok"],
        );
      } finally {
        db.close();
      }
    }
    // A replacement receives fresh destination credentials; it must not reuse captured backup.env.
    const managed = {
      ...checked,
      secretEntries: checked.secretEntries.filter((entry) => entry.name !== "secrets/backup.env"),
    };
    const hooks: string[] = [];
    await mkdir(join(root, VENUE_DIR_NAME), { mode: 0o700 });
    await writeValidated(managed, {
      ...validation,
      venueDir: join(root, VENUE_DIR_NAME),
      log: (_level, code, params) => {
        if (code === "restore.hook.done") hooks.push(String(params?.module));
      },
    });
    const store = await openVenueDatabase(join(root, VENUE_DIR_NAME));
    try {
      const venue = await readVenue(store.venue);
      assert.equal(venue.name, request.expectedVenue);
    } finally {
      await store.close();
    }
    assert.equal(await exists(BACKUP_ENV_FILE, stateDir), false);
    console.log(
      JSON.stringify({
        networkDenied,
        integrityOk: true,
        hooks,
        cloudCredentialPresent: await exists(CLOUD_CONNECTION_FILE, stateDir),
        staffKeyPresent: await exists(CLOUD_STAFF_KEY_FILE, stateDir),
      }),
    );
  } finally {
    await checked.discard();
  }
} else {
  throw new Error("Unknown backup fixture command");
}
