import { ensureStreamId } from "@waitron/db";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { loadKeyRing } from "@waitron/credentials";
import {
  CORE_MIGRATIONS,
  openVenueDatabase,
  withNodeTransaction,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { NODE_MIGRATIONS, appendHandoverEventTx } from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import type { BucketConfig, ObjectStore } from "@waitron/stream";
import {
  bucketRestoreArgs,
  bucketRestoreEnv,
  TEST_MASTER_KEY,
} from "../test/bucket-restore-command.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { encryptArtifact } from "./artifact-cipher.js";
import { type ArchiveEntry, packArchive } from "./backup-archive.js";
import type { BackupManifest } from "./backup-manifest.js";
import { DEFAULT_MIGRATIONS_ROOT, DEFAULT_STATE_ROOT } from "./boot.js";
import { cloudReturnPaused } from "./cloud-handover-hold.js";
import { ALL_MODULES } from "./modules.js";
import { runRejoin } from "./rejoin-command.js";
import type { RestoreFileDeps, ValidatedArtifact } from "./restore.js";
import { runRestore } from "./restore-command.js";
import { publishRestoreFlow } from "./restore-flow.js";
import { writeStreamSettings } from "./stream-host.js";
import type { restoreFromStream, RestoredVenue } from "./restore-stream.js";

const RECOVERY_KEY = "s3cr3t-recovery-key-value";

/** For the cases that keep the state folder at its default, inside the source tree. */
const unlockedVenue = async () => ({ release: () => {} });

const COLD_RESTORE_NOTICE =
  "cold restore: use only when no peer (mirror or local secondary) survived — a survivor holds more history and is promoted, not overwritten";

function makeArtifact(dir: string): Promise<string> {
  const artifactPath = join(dir, "backup.wrb");
  return writeFile(artifactPath, "not a real artifact, never decrypted in this suite").then(
    () => artifactPath,
  );
}

describe("waitron-restore restore", () => {
  it("returns 2 and prints usage on an unknown subcommand", async () => {
    const out: string[] = [];
    const code = await runRestore({
      argv: ["frobnicate", "x"],
      env: {},
      out: (line) => out.push(line),
    });
    expect(code).toBe(2);
    expect(out).toEqual([expect.stringMatching(/usage/i)]);
  });

  it("returns 2 and prints usage when the artifact path is missing", async () => {
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore"],
      env: {},
      out: (line) => out.push(line),
    });
    expect(code).toBe(2);
    expect(out).toEqual([expect.stringMatching(/usage/i)]);
  });

  it("returns 1 and names both key settings when no key is given", async () => {
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", "/does/not/matter"],
      env: {},
      out: (line) => out.push(line),
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      expect.stringMatching(/WAITRON_MASTER_KEY.*--master-key-file.*WAITRON_BACKUP_RECOVERY_KEY/),
    ]);
  });

  it("takes the default venue directory when WAITRON_VENUE_DIR is EMPTY, never the working directory", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-empty-venue-"));
    const artifactPath = await makeArtifact(dir);
    const stateDir = join(dir, "state");
    let received: RestoreFileDeps | undefined;
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: "",
      },
      out: () => {},
      restore: async (args) => {
        received = args;
      },
    });
    expect(code).toBe(0);
    expect(received?.venueDir).toBe(join(resolve(stateDir), "venue"));
    expect(received?.venueDir).not.toBe(resolve(""));
  });

  it("resolves an OVERRIDDEN venue directory to an absolute path", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-venue-override-"));
    const artifactPath = await makeArtifact(dir);
    let received: RestoreFileDeps | undefined;
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        WAITRON_VENUE_DIR: join(dir, "elsewhere"),
      },
      out: () => {},
      restore: async (args) => {
        received = args;
      },
    });
    expect(code).toBe(0);
    expect(received?.venueDir).toBe(resolve(join(dir, "elsewhere")));
  });

  it("returns 1 and names the path when the artifact file is missing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-missing-"));
    const artifactPath = join(dir, "does-not-exist.wrb");
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
      },
      out: (line) => out.push(line),
    });
    expect(code).toBe(1);
    expect(out).toEqual([expect.stringContaining(artifactPath)]);
  });

  it("reads the artifact, resolves default dirs/environment/modules, calls the injected orchestrator, and returns 0", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-happy-"));
    const artifactPath = await makeArtifact(dir);
    let received: RestoreFileDeps | undefined;
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async (args) => {
        received = args;
        args.log("info", "restore.db.placed", { bytes: 123 });
      },
    });
    expect(code).toBe(0);
    expect(received).toBeDefined();
    expect(received?.recoveryKey).toBe(RECOVERY_KEY);
    expect(received?.venueDir).toBe(join(DEFAULT_STATE_ROOT, "venue"));
    expect(received?.stateDir).toBe(DEFAULT_STATE_ROOT);
    expect(received?.stagingDir).toBe(join(DEFAULT_STATE_ROOT, "scratch/restore"));
    expect(received?.migrationsRoot).toBe(DEFAULT_MIGRATIONS_ROOT);
    expect(received?.modules).toBe(ALL_MODULES);
    expect(received?.environment).toBe("preproduction");
    expect(received!.artifactPath).toBe(artifactPath);
    const { readFile } = await import("node:fs/promises");
    expect(await readFile(received!.artifactPath, "utf8")).toBe(
      "not a real artifact, never decrypted in this suite",
    );
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      expect.stringContaining("restore.db.placed"),
      `restored ${artifactPath}`,
    ]);
    expect(out.join("\n")).not.toContain(RECOVERY_KEY);
  });

  it.each(["staged", "placing"] as const)(
    "refuses a restore command while a %s restore waits and leaves it untouched",
    async (phase) => {
      const stateDir = await mkdtemp(join(tmpdir(), "restore-command-waiting-"));
      try {
        const artifactPath = await makeArtifact(stateDir);
        const names = [
          "record.json",
          "artifact",
          "key",
          "venue.db",
          "entries",
          "placement.db",
          "node-key",
        ];
        await publishRestoreFlow(stateDir, { version: 1, phase, request: {} }, async (dir) => {
          for (const name of names.slice(1)) await writeFile(join(dir, name), `original ${name}`);
        });
        const bytes = () =>
          Promise.all(names.map((name) => readFile(join(stateDir, "flows/restore", name))));
        const before = await bytes();
        const out: string[] = [];
        const release = vi.fn();
        const restore = vi.fn(async () => {});
        expect(
          await runRestore({
            argv: ["restore", artifactPath],
            env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY, WAITRON_STATE_DIR: stateDir },
            lockVenue: async () => ({ release }),
            out: (line) => out.push(line),
            restore,
          }),
        ).toBe(1);
        expect(out.at(-1)).toContain("restore.request_waiting");
        expect(out.at(-1)).toContain("Discard this recovery");
        expect(out.at(-1)).toContain("start the server");
        expect(out.at(-1)).toContain("setup page");
        expect(restore).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledOnce();
        expect(await bytes()).toEqual(before);
      } finally {
        await rm(stateDir, { recursive: true, force: true });
      }
    },
  );

  it("uses the real restoreFromArtifact when no orchestrator is injected", async () => {
    // The environment gate refuses (production target, preproduction manifest) before a venue file
    // is placed. The gate reads real migration folders, and the default root exists only beside a
    // built bundle, so they are copied in.
    const dir = mkdtempSync(join(tmpdir(), "restore-command-real-orchestrator-"));
    const migrationsRoot = await mkdtemp(join(tmpdir(), "restore-command-migrations-"));
    const fromSource = migrationOptionsFor(manifestSets(), null);
    for (const [index, set] of manifestSets().entries()) {
      await cp(fromSource[index]!.migrationsFolder, join(migrationsRoot, set.name), {
        recursive: true,
      });
    }
    const manifest: BackupManifest = {
      manifestVersion: 1,
      createdAt: "2026-09-05T00:00:00.000Z",
      environment: "preproduction",
      modules: {},
    };
    const entries: ArchiveEntry[] = [
      { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
      {
        name: "db.dump",
        bytes: Buffer.from("SQLite format 3\u0000 — never opened: the gate refuses first"),
      },
      { name: "node.dump", bytes: Buffer.from("never opened either") },
    ];
    const artifactPath = join(dir, "backup.wrb");
    await writeFile(artifactPath, encryptArtifact(packArchive(entries), RECOVERY_KEY));
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      expect.stringContaining("restore.environment_mismatch"),
    ]);
  });

  it("resolves overridden state/migrations dirs and environment from env, like boot does", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-overrides-"));
    const artifactPath = await makeArtifact(dir);
    const stateDir = join(dir, "state");
    let received: RestoreFileDeps | undefined;
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_MIGRATIONS_DIR: "/custom/migrations",
        WAITRON_ENV: "production",
      },
      out: () => {},
      restore: async (args) => {
        received = args;
      },
    });
    expect(code).toBe(0);
    expect(received?.stateDir).toBe(resolve(stateDir));
    expect(received?.venueDir).toBe(join(resolve(stateDir), "venue"));
    expect(received?.stagingDir).toBe(join(resolve(stateDir), "scratch/restore"));
    expect(received?.migrationsRoot).toBe("/custom/migrations");
    expect(received?.environment).toBe("production");
  });

  it("returns 1 (never rejects raw) on an invalid WAITRON_ENV", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-bad-env-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    await expect(
      runRestore({
        argv: ["restore", artifactPath],
        env: {
          WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
          WAITRON_ENV: "garbage",
        },
        out: (line) => out.push(line),
      }),
    ).resolves.toBe(1);
    expect(out).toEqual([expect.stringContaining("server.config_invalid")]);
  });

  it("collapses a decrypt-phase AppError into one non-leaking message and returns 1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-badkey-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new AppError("recovery.passphrase_invalid", {});
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      "restore failed: wrong recovery key, or the backup is damaged or was changed after it was made",
    ]);
  });

  it("words backup.archive_key_invalid as a key or file refusal, not by its prefix", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-archive-key-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new AppError("backup.archive_key_invalid", { input: "backup_key" });
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      "restore failed: wrong recovery key, or the backup is damaged or was changed after it was made",
    ]);
  });

  it("reports a gate/guard AppError by code and returns 1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-gate-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new AppError("restore.environment_mismatch", {
          backup: "production",
          target: "preproduction",
        });
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      expect.stringContaining("restore.environment_mismatch"),
    ]);
  });

  it("names another process holding the venue folder as the reason, and returns 1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-in-use-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new AppError("provisioning.database_in_use", { database: "/var/lib/waitron/venue" });
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      "restore failed: provisioning.database_in_use — another process, usually the Waitron server, is using this venue folder; stop it first (docker compose stop app)",
    ]);
  });

  it.each(["second_clock_missing", "clock_unconfirmed"])(
    "says the box could not confirm its time when the series check refuses for %s",
    async (reason) => {
      const dir = mkdtempSync(join(tmpdir(), "restore-command-clock-"));
      const artifactPath = await makeArtifact(dir);
      const out: string[] = [];
      const code = await runRestore({
        argv: ["restore", artifactPath],
        env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
        lockVenue: unlockedVenue,
        out: (line) => out.push(line),
        restore: async () => {
          throw new AppError("sif.allocation_invalid", { reason });
        },
      });
      expect(code).toBe(1);
      expect(out).toEqual([
        COLD_RESTORE_NOTICE,
        `restore failed: sif.allocation_invalid (${reason}) — the box's time is not confirmed.`,
      ]);
    },
  );

  it.each(["clock_stale", "clock_disagreement"])(
    "keeps the fixed line for a series refusal for %s",
    async (reason) => {
      const dir = mkdtempSync(join(tmpdir(), "restore-command-allocation-"));
      const artifactPath = await makeArtifact(dir);
      const out: string[] = [];
      const code = await runRestore({
        argv: ["restore", artifactPath],
        env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
        lockVenue: unlockedVenue,
        out: (line) => out.push(line),
        restore: async () => {
          throw new AppError("sif.allocation_invalid", { reason });
        },
      });
      expect(code).toBe(1);
      expect(out).toEqual([COLD_RESTORE_NOTICE, "restore failed"]);
    },
  );

  it("reports an AppError outside restore/recovery/backup namespaces generically, never rethrown", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-other-apperror-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new AppError("server.config_invalid", {
          variable: "x",
          reason: "not_a_deployment_environment",
        });
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([COLD_RESTORE_NOTICE, "restore failed"]);
  });

  it("never echoes a raw error's .message, whatever the thrower put in it", async () => {
    // Nothing in the chain composes this message: the CLI cannot know what a thrower wrote, so it
    // prints none of it.
    const dir = mkdtempSync(join(tmpdir(), "restore-command-no-message-leak-"));
    const artifactPath = await makeArtifact(dir);
    const secretish = "S3CR3T-ADMIN-PASSWORD";
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new Error(`EACCES: permission denied, open '/var/lib/waitron/${secretish}'`);
      },
    });
    expect(code).toBe(1);
    expect(out.join("\n")).not.toContain(secretish);
    expect(out).toEqual([COLD_RESTORE_NOTICE, "restore failed"]);
  });

  it("explains insufficient restore space with a next step", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-capacity-"));
    try {
      const artifactPath = await makeArtifact(dir);
      const out: string[] = [];
      expect(
        await runRestore({
          argv: ["restore", artifactPath],
          env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
          lockVenue: unlockedVenue,
          out: (line) => out.push(line),
          restore: async () => {
            throw new AppError("restore.archive_resource_limit", {});
          },
        }),
      ).toBe(1);
      expect(out.at(-1)).toMatch(/space.*[Ff]ree.*try again/);
      expect(out.at(-1)).not.toContain("temporary");
      expect(out.at(-1)).not.toContain("corrupt");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("reports restore.hook_failed with the module and the inner code, never a message", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-hook-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        WAITRON_ENV: "preproduction",
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restore: async () => {
        throw new AppError("restore.hook_failed", {
          module: "fiscal-verifactu",
          code: "series.code_too_long",
        });
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      expect.stringMatching(/^cold restore: use only when no peer/),
      "restore failed: restore.hook_failed (module fiscal-verifactu: series.code_too_long)",
    ]);
  });

  it.each([
    [
      "a step that fails",
      { code: "ERR_SQLITE_ERROR", errcode: 1, errstr: "SQL logic error" },
      "restore failed: migrations.apply_failed — the backup's database could not be updated to this version of Waitron; install a version that fixes this, then run the same command again: it starts the restore over",
    ],
    [
      "a full disk",
      { code: "ERR_SQLITE_ERROR", errcode: 13, errstr: "database or disk is full" },
      "restore failed: the disk filled during the restore; free some space and run it again",
    ],
  ])("says what a schema update that fails on %s means", async (_name, engine, line) => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-migration-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: {
        WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        WAITRON_ENV: "preproduction",
      },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      // The shape `runSet` (`packages/migrations/src/apply.ts`) throws.
      restore: async () => {
        throw Object.assign(
          new AppError("migrations.apply_failed", { set: "__drizzle_migrations_db" }),
          { cause: Object.assign(new Error("migration failed"), { cause: engine }) },
        );
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([COLD_RESTORE_NOTICE, line]);
  });
});

const BUCKET: BucketConfig = {
  endpoint: "https://s3.example.net",
  region: "eu-west-1",
  bucket: "venue-copy",
  prefix: "waitron/",
  accessKeyId: "AKIAEXAMPLE",
  secretAccessKey: "not-a-real-secret-0123456789",
};
const BUCKET_ARGS = bucketRestoreArgs(BUCKET);
const BUCKET_FLAGS = BUCKET_ARGS.slice(1);
const BUCKET_ENV = bucketRestoreEnv(BUCKET);

const BUCKET_NOTICE =
  "cold restore from the bucket: use only when the old server is gone — two servers selling from one database cannot be reconciled";

type StreamDeps = Parameters<typeof restoreFromStream>[0];
type RestoreStreamFake = (deps: StreamDeps) => Promise<void>;
const VENUE: RestoredVenue = { legalName: "Waitron SL", taxId: "89890001K", venueName: "Local" };

async function refusedWith(error: unknown): Promise<{ code: number; out: string[] }> {
  const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
  const out: string[] = [];
  const code = await runRestore({
    argv: [...BUCKET_ARGS, "--confirm-venue", VENUE.taxId],
    env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction", WAITRON_STATE_DIR: dir },
    out: (line) => out.push(line),
    restoreStream: async () => {
      throw error;
    },
  });
  return { code, out };
}

describe("waitron-restore restore --from-bucket", () => {
  it("uses the credentials file in place of stale bucket credentials from the environment", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-credentials-"));
    onTestFinished(() => rm(dir, { recursive: true }));
    const file = join(dir, "bucket.env");
    const credentials = {
      WAITRON_RESTORE_BUCKET_ACCESS_KEY_ID: "file-access-key",
      WAITRON_RESTORE_BUCKET_SECRET_ACCESS_KEY: "file-secret-key",
    };
    await writeFile(
      file,
      Object.entries(credentials)
        .map(([name, value]) => name + "=" + value)
        .join("\n"),
    );
    const out: string[] = [];
    const restoreStream = vi.fn<RestoreStreamFake>();
    const code = await runRestore({
      argv: [...BUCKET_ARGS, "--bucket-credentials-file", file],
      env: { ...BUCKET_ENV, WAITRON_STATE_DIR: dir },
      out: (line) => out.push(line),
      lockVenue: unlockedVenue,
      restoreStream,
    });
    expect(code).toBe(0);
    expect(restoreStream).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        bucket: { ...BUCKET, accessKeyId: "file-access-key", secretAccessKey: "file-secret-key" },
      }),
    );
    expect(out.join("\n")).not.toContain("file-secret-key");
  });

  it.each([
    ["unreadable file", "restore failed: give a readable bucket credentials file"],
    [
      "incomplete file",
      "restore failed: set WAITRON_RESTORE_BUCKET_ACCESS_KEY_ID and WAITRON_RESTORE_BUCKET_SECRET_ACCESS_KEY in the environment or bucket credentials file",
    ],
    ["unsafe endpoint", "restore failed: check the bucket setting endpoint"],
    ["missing master key", "restore failed: set WAITRON_MASTER_KEY or give --master-key-file"],
  ] as const)(
    "refuses a bucket restore with %s before opening the bucket",
    async (problem, message) => {
      const dir = await mkdtemp(join(tmpdir(), "waitron-cli-credentials-"));
      onTestFinished(() => rm(dir, { recursive: true }));
      const file = join(dir, "bucket.env");
      if (problem === "incomplete file") {
        await writeFile(file, "WAITRON_RESTORE_BUCKET_ACCESS_KEY_ID=file-access-key\n");
      }
      const argv =
        problem === "unsafe endpoint"
          ? bucketRestoreArgs({ ...BUCKET, endpoint: "https://s3.example.net?unexpected=1" })
          : [
              ...BUCKET_ARGS,
              ...(problem.endsWith("file") ? ["--bucket-credentials-file", file] : []),
            ];
      const restoreStream = vi.fn<RestoreStreamFake>();
      const out: string[] = [];
      const code = await runRestore({
        argv,
        env: {
          ...BUCKET_ENV,
          WAITRON_STATE_DIR: dir,
          ...(problem === "missing master key" ? { WAITRON_MASTER_KEY: "" } : {}),
        },
        out: (line) => out.push(line),
        lockVenue: unlockedVenue,
        restoreStream,
      });
      expect(code).toBe(1);
      expect(out).toEqual([message]);
      expect(restoreStream).not.toHaveBeenCalled();
    },
  );

  it("passes the bucket settings and master key through the normal restore command", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
    const out: string[] = [];
    let received: StreamDeps | undefined;
    const code = await runRestore({
      argv: [...BUCKET_ARGS, "--confirm-venue", VENUE.taxId],
      env: {
        ...BUCKET_ENV,
        WAITRON_ENV: "preproduction",
        WAITRON_STATE_DIR: dir,
        WAITRON_LITESTREAM_BIN: "/opt/litestream",
      },
      out: (line) => out.push(line),
      restoreStream: async (d) => {
        received = d;
        d.log("info", "restore.stream_prepared", { generation: "gen-3" });
      },
    });
    expect(code).toBe(0);
    expect(received).toMatchObject({
      bucket: BUCKET,
      masterKey: TEST_MASTER_KEY,
      oldBoxGone: false,
      environment: "preproduction",
      stateDir: resolve(dir),
      venueDir: join(resolve(dir), "venue"),
      stagingDir: join(resolve(dir), "scratch/restore"),
      migrationsRoot: DEFAULT_MIGRATIONS_ROOT,
      modules: ALL_MODULES,
      litestreamBin: "/opt/litestream",
    });
    expect(received!.now()).toBeInstanceOf(Date);
    expect(out).toEqual([
      BUCKET_NOTICE,
      expect.stringContaining("restore.stream_prepared"),
      "restored from the bucket",
    ]);
    expect(out.join("\n")).not.toContain(TEST_MASTER_KEY);
    expect(out.join("\n")).not.toContain(BUCKET.secretAccessKey);
  });

  // It goes ahead only when --confirm-venue names the copy's tax id exactly.
  it.each([
    [[], false, "production", "Live"],
    [["--confirm-venue", "B00000000"], false, null, ""],
    [["--confirm-venue", "89890001k"], false, "production", "Live"],
    [["--confirm-venue", "89890001K"], true, "preproduction", "Preparation, demo or development"],
  ] as const)(
    "shows the restored venue and, with %j, confirms it: %s (%s)",
    async (flags, confirmed, environment, mode) => {
      const out: string[] = [];
      let answer: boolean | undefined;
      await runRestore({
        argv: [...BUCKET_ARGS, ...flags],
        env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction" },
        lockVenue: unlockedVenue,
        out: (line) => out.push(line),
        restoreStream: async (d) => {
          answer = d.confirmVenue(VENUE, environment);
        },
      });
      expect(answer).toBe(confirmed);
      const shown = "the copy in the bucket is: Waitron SL, tax id 89890001K, venue Local";
      expect(out).toContain(shown + (mode && `, mode ${mode}`));
    },
  );

  it("never confirms a copy that names no tax id, even against an empty --confirm-venue", async () => {
    let answer: boolean | undefined;
    await runRestore({
      argv: [...BUCKET_ARGS, "--confirm-venue", ""],
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction" },
      lockVenue: unlockedVenue,
      out: () => {},
      restoreStream: async (d) => {
        answer = d.confirmVenue({ legalName: "", taxId: "", venueName: "" }, null);
      },
    });
    expect(answer).toBe(false);
  });

  it("tells the operator how to confirm the venue", async () => {
    expect(await refusedWith(new AppError("restore.stream_venue_unconfirmed", VENUE))).toEqual({
      code: 1,
      out: [
        BUCKET_NOTICE,
        "restore failed: restore.stream_venue_unconfirmed — if Waitron SL (tax id 89890001K) is your business, re-run with --confirm-venue 89890001K",
      ],
    });
  });

  it("says a copy naming no business cannot be confirmed", async () => {
    const { out } = await refusedWith(
      new AppError("restore.stream_venue_unconfirmed", {
        legalName: "",
        taxId: "",
        venueName: "",
      }),
    );
    expect(out.at(-1)).toBe(
      "restore failed: restore.stream_venue_unconfirmed — the copy in the bucket names no business tax id, so it cannot be confirmed or restored",
    );
  });

  it("passes the operator's confirmation that the old box is gone", async () => {
    const restoreStream = vi.fn<RestoreStreamFake>(async () => {});
    await runRestore({
      argv: [...BUCKET_ARGS, "--confirm-old-box-gone"],
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction" },
      lockVenue: unlockedVenue,
      out: () => {},
      restoreStream,
    });
    expect(restoreStream).toHaveBeenCalledWith(expect.objectContaining({ oldBoxGone: true }));
  });

  it.each([
    [
      new AppError("restore.manifest_invalid", { reason: "invalid" }),
      "restore failed: the backup's manifest is malformed. Choose another complete backup",
    ],
    [
      new AppError("restore.manifest_invalid", { reason: "unsupported" }),
      "restore failed: this backup's manifest version is not supported. Use a Waitron version that supports this backup",
    ],
    [
      new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-23T11:58:00.000Z" }),
      "restore failed: restore.stream_source_live — the old server wrote to its bucket at 2026-09-23T11:58:00.000Z and may still be selling; if it is switched off for good, re-run with --confirm-old-box-gone",
    ],
    [
      new AppError("restore.stream_source_unchecked", { reason: "clock" }),
      "restore failed: restore.stream_source_unchecked — whether the old server is still writing to its bucket could not be checked; if it is switched off for good, re-run with --confirm-old-box-gone",
    ],
    [
      new AppError("restore.stream_disk_full", {}),
      "restore failed: restore.stream_disk_full — the disk filled while the copy was downloading; nothing on this server changed. Free some space and run it again",
    ],
    [
      new AppError("provisioning.database_in_use", { database: "/var/lib/waitron/venue" }),
      "restore failed: provisioning.database_in_use — another process, usually the Waitron server, is using this venue folder; stop it first (docker compose stop app)",
    ],
    [
      new AppError("restore.stream_pointer_missing", {}),
      "restore failed: restore.stream_pointer_missing — no backup copy was found; check the bucket and folder",
    ],
    [
      new AppError("restore.stream_only_backup_files", {}),
      "restore failed: restore.stream_only_backup_files — this location holds backup files, not a continuous copy",
    ],
    [
      new AppError("restore.stream_folder_required", {
        folders: ["waitron/first", "waitron/second"],
      }),
      `restore failed: restore.stream_folder_required — give the backup's specific folder with --prefix, then run the command again. Folders found: "waitron/first", "waitron/second"`,
    ],
    [
      new AppError("restore.stream_folder_required", { folders: [] }),
      "restore failed: restore.stream_folder_required — give the backup's specific folder with --prefix, then run the command again",
    ],
    [
      new AppError("restore.stream_pointer_unverified", { reason: "signature" }),
      "restore failed: restore.stream_pointer_unverified — the backup's pointer did not pass its signature check; choose another backup",
    ],
    [
      new AppError("restore.stream_pointer_unverified", { reason: "key_or_access" }),
      "restore failed: restore.stream_pointer_unverified — check that this copy matches the master key and the storage credentials can read it",
    ],
    [
      new AppError("restore.stream_integrity_failed", {}),
      "restore failed: restore.stream_integrity_failed — the downloaded copy did not pass its checks; try again, or choose another backup",
    ],
    [
      new AppError("restore.stream_state_missing", { nodeId: "n1" }),
      "restore failed: restore.stream_state_missing — the copy in the bucket does not hold the old server's locked secrets, so it cannot be restored",
    ],
    [
      new AppError("restore.identity_unknown", { nodeId: "n1" }),
      "restore failed: restore.identity_unknown — the copy in the bucket does not say which business it belongs to, so it cannot be restored",
    ],
    [
      new AppError("recovery.passphrase_invalid", {}),
      "restore failed: the backup's locked secrets could not be opened; try another backup copy",
    ],
    [
      new AppError("backup.artifact_invalid", { reason: "tag" }),
      "restore failed: the backup's locked secrets could not be opened; try another backup copy",
    ],
    [
      new AppError("provisioning.database_ahead", { set: "core", unknownMigrations: ["0009"] }),
      "restore failed: provisioning.database_ahead — the copy in the bucket was made by a different version of Waitron; this server's version cannot restore it. Install that version on this server and run it again",
    ],
    [
      new AppError("backup.stream_restore_failed", { exitCode: 1, diskFull: false }),
      "restore failed: backup.stream_restore_failed — the copy could not be downloaded from the bucket, for a reason on this server, on its network or at the bucket; check this server's network, the bucket, and that this server's disk and state folder can be written, then run it again",
    ],
    [
      new AppError("backup.stream_restore_failed", { exitCode: null, diskFull: false }),
      "restore failed: backup.stream_restore_failed — the copy could not be downloaded from the bucket, for a reason on this server, on its network or at the bucket; check this server's network, the bucket, and that this server's disk and state folder can be written, then run it again",
    ],
    [
      new AppError("backup.stream_request_failed", {
        operation: "get",
        key: "k",
        status: 403,
        name: "AccessDenied",
      }),
      "restore failed: backup.stream_request_failed — the bucket did not answer or refused access; check the network, bucket and storage credentials",
    ],
    [
      new AppError("restore.hook_failed", { module: "fiscal-verifactu", code: "series.x" }),
      "restore failed: restore.hook_failed (module fiscal-verifactu: series.x)",
    ],
    [
      new AppError("restore.environment_mismatch", { backup: "production", target: "x" }),
      "restore failed: restore.environment_mismatch",
    ],
    [
      new AppError("promotion.break_glass_invalid", {}),
      "restore failed: promotion.break_glass_invalid — use the selected backup's master key",
    ],
    [new AppError("server.config_invalid", { variable: "x", reason: "y" }), "restore failed"],
    [new Error("EACCES: open '/var/lib/waitron/S3CR3T'"), "restore failed"],
  ])("says what went wrong in words: %s", async (error, line) => {
    expect(await refusedWith(error)).toEqual({ code: 1, out: [BUCKET_NOTICE, line] });
  });

  it("names the master key from the refusal in the terminal", async () => {
    expect(
      await refusedWith(
        new AppError("promotion.break_glass_invalid", { keyName: "2026-11-02 · QZJV" }),
      ),
    ).toEqual({
      code: 1,
      out: [
        BUCKET_NOTICE,
        "restore failed: promotion.break_glass_invalid — wrong master key; use the one dated 2026-11-02 · QZJV",
      ],
    });
  });

  it("reports an invalid WAITRON_ENV by code and runs no restore", async () => {
    const out: string[] = [];
    const restoreStream = vi.fn(async () => {});
    const code = await runRestore({
      argv: BUCKET_ARGS,
      env: { ...BUCKET_ENV, WAITRON_ENV: "garbage" },
      out: (line) => out.push(line),
      restoreStream,
    });
    expect(code).toBe(1);
    expect(out).toEqual(["restore failed: server.config_invalid"]);
    expect(restoreStream).not.toHaveBeenCalled();
  });

  it.each([
    [["restore", "--from-bucket"]],
    [["restore", "--from-bucket", "--confirm-old-box-gone"]],
  ])("prints the one-line usage for %j", async (argv) => {
    const out: string[] = [];
    expect(await runRestore({ argv, env: {}, out: (l) => out.push(l) })).toBe(2);
    expect(out).toEqual([expect.stringMatching(/usage/i)]);
  });

  it("takes the bucket form when flags come before --from-bucket", async () => {
    const out: string[] = [];
    let received: StreamDeps | undefined;
    let answer: boolean | undefined;
    const code = await runRestore({
      argv: ["restore", "--confirm-venue", VENUE.taxId, "--confirm-old-box-gone", ...BUCKET_FLAGS],
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction" },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      restoreStream: async (d) => {
        received = d;
        answer = d.confirmVenue(VENUE, null);
      },
    });
    expect(code).toBe(0);
    expect(received).toMatchObject({
      bucket: BUCKET,
      masterKey: TEST_MASTER_KEY,
      oldBoxGone: true,
    });
    expect(answer).toBe(true);
    expect(out.at(-1)).toBe("restored from the bucket");
  });

  it("prints the one-line usage when --from-bucket comes last with no location", async () => {
    const out: string[] = [];
    const restoreStream = vi.fn<RestoreStreamFake>();
    const code = await runRestore({
      argv: ["restore", "--confirm-venue", VENUE.taxId, "--from-bucket"],
      env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
      out: (l) => out.push(l),
      restoreStream,
    });
    expect(code).toBe(2);
    expect(out).toEqual([expect.stringMatching(/usage/i)]);
    expect(restoreStream).not.toHaveBeenCalled();
  });

  it("uses the real bucket restore when none is injected", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
    const out: string[] = [];
    const empty: ObjectStore = {
      get: async () => null,
      put: async () => ({ etag: "e" }),
      list: async () => [],
      delete: async () => {},
      deleteMany: async () => {},
    };
    const opened: unknown[] = [];
    const code = await runRestore({
      argv: BUCKET_ARGS,
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction", WAITRON_STATE_DIR: dir },
      out: (line) => out.push(line),
      openStore: (bucket) => {
        opened.push(bucket);
        return empty;
      },
    });
    expect(code).toBe(1);
    expect(opened).toEqual([BUCKET]);
    expect(out.at(-1)).toMatch(/^restore failed: restore\.stream_pointer_missing — /);
  });

  it("gives up on a bucket call that never answers", async () => {
    const out: string[] = [];
    const code = await runRestore({
      argv: BUCKET_ARGS,
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction" },
      lockVenue: unlockedVenue,
      out: (line) => out.push(line),
      openStore: () => ({
        get: () => new Promise<never>(() => {}),
        put: () => new Promise<never>(() => {}),
        list: () => new Promise<never>(() => {}),
        delete: () => new Promise<never>(() => {}),
        deleteMany: () => new Promise<never>(() => {}),
      }),
      bucketTimeoutMs: 20,
      restoreStream: async (d) => {
        await d.openStore!(BUCKET).get("current.json");
      },
    });
    expect(code).toBe(1);
    expect(out.at(-1)).toMatch(/^restore failed: backup\.stream_request_failed — /);
  });
});

describe("waitron-restore restore --from-bucket, where things live", () => {
  it("resolves overridden venue and migrations folders as the archive path does", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
    let received: StreamDeps | undefined;
    await runRestore({
      argv: BUCKET_ARGS,
      env: {
        ...BUCKET_ENV,
        WAITRON_ENV: "production",
        WAITRON_STATE_DIR: dir,
        WAITRON_VENUE_DIR: join(dir, "elsewhere"),
        WAITRON_MIGRATIONS_DIR: "/custom/migrations",
      },
      out: () => {},
      restoreStream: async (d) => {
        received = d;
      },
    });
    expect(received).toMatchObject({
      environment: "production",
      venueDir: join(resolve(dir), "elsewhere"),
      migrationsRoot: "/custom/migrations",
    });
  });

  it("opens the real bucket client when no opener is injected, without sending anything", async () => {
    let opened: ObjectStore | undefined;
    await runRestore({
      argv: BUCKET_ARGS,
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction" },
      lockVenue: unlockedVenue,
      out: () => {},
      restoreStream: async (d) => {
        opened = d.openStore!(BUCKET);
      },
    });
    expect(Object.keys(opened!).sort()).toEqual([
      "delete",
      "deleteMany",
      "get",
      "list",
      "listFolders",
      "put",
    ]);
  });
});

describe("waitron-restore restore <artifact>, the old server's bucket", () => {
  const suite = useVenueDb({
    migrations: migrationOptionsFor(manifestSets(), null),
    resetPerTest: false,
    timeoutMs: 120_000,
  });
  const VAULT_KEY = Buffer.alloc(32, 5).toString("base64");

  it("reads the bucket named in the archive's settings through the bounded opener", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-cli-archive-bucket-"));
    const file = join(await mkdtemp(join(tmpdir(), "waitron-cli-archive-db-")), "venue.db");
    await suite.db.archiveTo(file);
    await suite.node.archiveTo(join(dirname(file), "node.db"));
    const copy = await openVenueDatabase(dirname(file));
    try {
      const ring = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: VAULT_KEY,
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      });
      await seedVenueSettings(copy.venue, {
        name: "Archive venue",
        invoiceLocales: ["es"],
      });
      await withTransaction(copy.venue, ensureStreamId);
      await withTransaction(copy.venue, (tx) => writeStreamSettings(tx, ring, BUCKET, null));
    } finally {
      await copy.close();
    }
    const validated = {
      manifest: { manifestVersion: 1, createdAt: "", environment: "preproduction", modules: {} },
      databasePath: file,
      discard: () => rm(dirname(file), { recursive: true, force: true }),
      secretEntries: [
        {
          name: "secrets/secrets.env",
          bytes: Buffer.from(
            `WAITRON_CREDENTIALS_KEY=${VAULT_KEY}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
          ),
        },
      ],
    } as unknown as ValidatedArtifact;
    const opened: unknown[] = [];
    let check: RestoreFileDeps["checkSourceLive"];
    await runRestore({
      argv: ["restore", await makeArtifact(dir)],
      env: { WAITRON_STATE_DIR: dir, WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
      out: () => {},
      openStore: (bucket) => {
        opened.push(bucket);
        return {
          get: () => new Promise<never>(() => {}),
          put: () => new Promise<never>(() => {}),
          list: () => new Promise<never>(() => {}),
          delete: () => new Promise<never>(() => {}),
          deleteMany: () => new Promise<never>(() => {}),
        };
      },
      bucketTimeoutMs: 20,
      restore: async (d) => {
        check = d.checkSourceLive;
      },
    });
    await expect(check!(validated)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "bucket" },
    });
    expect(opened).toEqual([BUCKET]);
  });
});

describe("waitron-restore restore <artifact> and the old server", () => {
  it.each([
    [[], false],
    [["--confirm-old-box-gone"], true],
  ] as const)(
    "hands an archive restore the old-box check (flags %j; settles at once: %s)",
    async (flags, settles) => {
      const dir = mkdtempSync(join(tmpdir(), "waitron-cli-archive-"));
      const artifactPath = await makeArtifact(dir);
      const unreadable = {
        manifest: { manifestVersion: 1, createdAt: "", environment: "preproduction", modules: {} },
        databasePath: join(dir, "venue.db"),
        discard: async () => {},
        secretEntries: [
          { name: "secrets/secrets.env", bytes: Buffer.from("WAITRON_CREDENTIALS_KEY=x\n") },
        ],
      } as unknown as ValidatedArtifact;
      await writeFile(unreadable.databasePath, "not a database");
      let check: RestoreFileDeps["checkSourceLive"];
      await runRestore({
        argv: ["restore", artifactPath, ...flags],
        env: { WAITRON_STATE_DIR: dir, WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
        out: () => {},
        restore: async (d) => {
          check = d.checkSourceLive;
        },
      });
      expect(check).toBeDefined();
      // With the flag the check returns at once; without it, it reads the archive's database.
      const outcome = await check!(unreadable).then(
        () => true,
        () => false,
      );
      expect(outcome).toBe(settles);
    },
  );

  it.each([
    [
      new AppError("restore.manifest_invalid", { reason: "invalid" }),
      "restore failed: the backup's manifest is malformed. Choose another complete backup",
    ],
    [
      new AppError("restore.manifest_invalid", { reason: "unsupported" }),
      "restore failed: this backup's manifest version is not supported. Use a Waitron version that supports this backup",
    ],
    [
      new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-23T11:58:00.000Z" }),
      "restore failed: restore.stream_source_live — the server this backup came from wrote to its bucket at 2026-09-23T11:58:00.000Z and may still be selling; if it is switched off for good, re-run with --confirm-old-box-gone",
    ],
    [
      new AppError("restore.stream_source_unchecked", { reason: "bucket" }),
      "restore failed: restore.stream_source_unchecked — whether the server this backup came from is still writing to its bucket could not be checked; if it is switched off for good, re-run with --confirm-old-box-gone",
    ],
  ])("explains a possibly live old server, and how to go ahead: %s", async (error, line) => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-cli-archive-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
      lockVenue: unlockedVenue,
      out: (l) => out.push(l),
      restore: async () => {
        throw error;
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([COLD_RESTORE_NOTICE, line]);
  });

  it("says the disk filled when the restore runs out of space, without the path", async () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-cli-archive-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: { WAITRON_STATE_DIR: dir, WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY },
      out: (l) => out.push(l),
      restore: async (d) => {
        throw Object.assign(new Error(`ENOSPC: no space left on device, write '${d.stagingDir}'`), {
          code: "ENOSPC",
        });
      },
    });
    expect(code).toBe(1);
    expect(out).toEqual([
      COLD_RESTORE_NOTICE,
      "restore failed: the disk filled during the restore; free some space and run it again",
    ]);
  });
});

describe("waitron-restore restore, the arguments each form accepts", () => {
  const ARTIFACT = "<artifact>";
  const RETIRED_INPUT = "<backup-name>";
  it.each([
    ["--confirm-venue with no value", [...BUCKET_FLAGS, "--confirm-venue"]],
    [
      "--confirm-venue followed by another flag",
      [...BUCKET_FLAGS, "--confirm-venue", "--confirm-old-box-gone"],
    ],
    ["--confirm-venue on the file form", [ARTIFACT, "--confirm-venue", "89890001K"]],
    ["a misspelled flag on the file form", [ARTIFACT, "--confirm-old-box-gon"]],
    ["a misspelled flag on the bucket form", [...BUCKET_FLAGS, "--confrim-venue", "X"]],
    [
      "a secret on the bucket form",
      [...BUCKET_FLAGS, "--secret-access-key", BUCKET.secretAccessKey],
    ],
    ["an artifact given with --from-bucket", [ARTIFACT, ...BUCKET_FLAGS]],
    ["an artifact after the bucket options", [...BUCKET_FLAGS, ARTIFACT]],
    ["a second artifact", [ARTIFACT, ARTIFACT]],
    ["--from-bucket given twice", [...BUCKET_FLAGS, "--from-bucket"]],
    [
      "--confirm-old-box-gone given twice",
      [ARTIFACT, "--confirm-old-box-gone", "--confirm-old-box-gone"],
    ],
    [
      "--from-archive with --archive-key",
      ["--from-archive", RETIRED_INPUT, "--archive-key", "waitron-20261001T030000Z-n-x.backup.enc"],
    ],
    ["--from-archive alone", ["--from-archive", RETIRED_INPUT]],
    ["--archive-key on the file form", [ARTIFACT, "--archive-key", "any"]],
  ])("prints the one-line usage and runs nothing for %s", async (_label, args) => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-cli-args-"));
    const artifactPath = await makeArtifact(dir);

    const argv = ["restore", ...args.map((a) => (a === ARTIFACT ? artifactPath : a))];
    const out: string[] = [];
    const restore = vi.fn(async () => {});
    const restoreStream = vi.fn<RestoreStreamFake>(async () => {});
    const code = await runRestore({
      argv,
      env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY, WAITRON_STATE_DIR: dir },
      out: (line) => out.push(line),
      restore,
      restoreStream,
    });
    expect(code).toBe(2);
    expect(out).toEqual([expect.stringMatching(/^usage: /)]);
    expect(restore).not.toHaveBeenCalled();
    expect(restoreStream).not.toHaveBeenCalled();
  });
});

describe("waitron-restore restore, when the restored database could not be put in place", () => {
  const PLACEMENT_FAILED: [AppError<"restore.placement_failed">, string][] = [
    [
      new AppError("restore.placement_failed", { kept: "previous" }),
      "restore failed: restore.placement_failed — the restored database could not be put in place; this server's previous database is unchanged",
    ],
    [
      new AppError("restore.placement_failed", {
        kept: "set_aside",
        folder: ".venue.db-replaced-Ab12Cd",
      }),
      "restore failed: restore.placement_failed — the restored database could not be put in place, and the previous database could not all be put back: what was not is in the folder .venue.db-replaced-Ab12Cd inside the venue folder; move everything in it back into the venue folder before starting the server",
    ],
  ];

  it.each(PLACEMENT_FAILED)(
    "says which database the archive path left: %s",
    async (error, line) => {
      const dir = await mkdtemp(join(tmpdir(), "restore-command-placement-"));
      try {
        const out: string[] = [];
        const code = await runRestore({
          argv: ["restore", await makeArtifact(dir)],
          env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY, WAITRON_ENV: "preproduction" },
          lockVenue: unlockedVenue,
          out: (line) => out.push(line),
          restore: async () => {
            throw error;
          },
        });
        expect({ code, out }).toEqual({ code: 1, out: [COLD_RESTORE_NOTICE, line] });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it.each(PLACEMENT_FAILED)("says which database the bucket path left: %s", async (error, line) => {
    expect(await refusedWith(error)).toEqual({ code: 1, out: [BUCKET_NOTICE, line] });
  });
});

describe("waitron-restore restore, the venue folder", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });

  it.each(["bucket", "artifact", "rejoin"] as const)(
    "keeps the existing box's files during the saved Cloud hold (%s)",
    async (form) => {
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-return-hold-"));
      try {
        const venueDir = join(stateDir, "venue");
        await mkdir(venueDir);
        const nodeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        await withNodeTransaction(suite.node, (tx) =>
          appendHandoverEventTx(tx, {
            nodeId,
            operationId: "finished-handover",
            kind: "cloud_handover_hold",
            detail: { bootId: "same-boot", untilMs: 120_000 },
          }),
        );
        await suite.db.archiveTo(join(venueDir, "venue.db"));
        await suite.node.archiveTo(join(venueDir, "node.db"));
        let ms = 119_999;
        const readBoot = () => ({ id: "same-boot", ms });
        const out: string[] = [];
        const env = {
          ...BUCKET_ENV,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_NODE_ID: nodeId,
          WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        };
        const enter = vi.fn(async () => ({ wiped: true as const, carrierNodeId: "main" }));
        const restore = () => enter().then(() => {});
        const common = { env, readBoot, out: (line: string) => out.push(line) };
        const argv = form === "bucket" ? BUCKET_ARGS : ["restore", await makeArtifact(stateDir)];
        const run = () =>
          form === "rejoin"
            ? runRejoin({ ...common, argv: ["rejoin", "--accept-loss"], rejoin: enter })
            : runRestore({ ...common, argv, restore, restoreStream: restore });
        expect(await run()).toBe(1);
        expect(out.at(-1)).toMatch(/^(rejoin|restore) failed:.*planned Cloud handover/);
        expect(enter).not.toHaveBeenCalled();
        ms = 120_000;
        expect(await run()).toBe(0);
        expect(enter).toHaveBeenCalledTimes(1);
      } finally {
        await rm(stateDir, { recursive: true, force: true });
      }
    },
  );

  it("refuses while a swap to live is unfinished, and still restores again before a first start", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-restore-swap-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    await publishRestoreFlow(
      stateDir,
      { version: 1, phase: "first-start", request: {} },
      async () => {},
    );
    const artifactPath = await makeArtifact(stateDir);
    const out: string[] = [];
    const release = vi.fn();
    const restore = vi.fn(async () => {});
    const run = () =>
      runRestore({
        argv: ["restore", artifactPath],
        env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY, WAITRON_STATE_DIR: stateDir },
        lockVenue: async () => ({ release }),
        out: (line) => out.push(line),
        restore,
      });
    expect(await run()).toBe(0);
    expect(restore).toHaveBeenCalledOnce();
    await mkdir(join(stateDir, "go-live/practice"), { recursive: true });
    const swap = {
      ...{ version: 1, to: "live", practiceNodeId: "practice", liveNodeId: "live" },
      incoming: [
        { root: "venue", path: "venue.db" },
        { root: "venue", path: "node.db" },
        { root: "state", path: "trading.env" },
      ],
    };
    // Practice's files set aside with no swap file: that was lost.
    for (const found of ["go-live/swap.json", "go-live/practice/backup.env"]) {
      release.mockClear();
      await writeFile(join(stateDir, found), JSON.stringify(swap));
      expect(await run(), found).toBe(1);
      const words = "the change between Preparation and Live has not finished on this box";
      expect(out.at(-1)).toBe(`restore failed: ${words}`);
      expect(restore).toHaveBeenCalledOnce();
      expect(release).toHaveBeenCalledOnce();
      await rm(join(stateDir, found));
    }
  });

  const IN_USE =
    "restore failed: provisioning.database_in_use — another process, usually the Waitron server, is using this venue folder; stop it first (docker compose stop app)";

  it("reports the wait before a damaged node database can be replaced", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-damaged-node-"));
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      await writeFile(join(dir, "node.db"), "damaged database");
      const out = vi.fn();
      const ready = vi.fn();
      const wait = cloudReturnPaused(dir, out).then(ready);
      expect(out).toHaveBeenCalledWith(expect.stringContaining("waiting 20 seconds"));
      await vi.advanceTimersByTimeAsync(19_999);
      expect(ready).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await wait;
      expect(ready).toHaveBeenCalledWith(false);
    } finally {
      vi.useRealTimers();
      await rm(dir, { recursive: true, force: true });
    }
  });

  function heldElsewhere(seen: string[]): (venueDir: string) => Promise<never> {
    return async (venueDir) => {
      seen.push(venueDir);
      throw new AppError("provisioning.database_in_use", { database: venueDir });
    };
  }

  it("refuses at once while another program holds the venue folder, before reading the bucket", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
    const out: string[] = [];
    const seen: string[] = [];
    const restoreStream = vi.fn(async () => {});
    const code = await runRestore({
      argv: [...BUCKET_ARGS, "--confirm-venue", VENUE.taxId],
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction", WAITRON_STATE_DIR: dir },
      out: (line) => out.push(line),
      lockVenue: heldElsewhere(seen),
      restoreStream,
    });
    expect(code).toBe(1);
    expect(out).toEqual([IN_USE]);
    expect(seen).toEqual([join(resolve(dir), "venue")]);
    expect(restoreStream).not.toHaveBeenCalled();
  });

  it("refuses an archive file at once while another program holds the venue folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "restore-command-held-artifact-"));
    const artifactPath = await makeArtifact(dir);
    const out: string[] = [];
    const restore = vi.fn(async () => {});
    const code = await runRestore({
      argv: ["restore", artifactPath],
      env: { WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY, WAITRON_STATE_DIR: dir },
      out: (line) => out.push(line),
      lockVenue: heldElsewhere([]),
      restore,
    });
    expect(code).toBe(1);
    expect(out).toEqual([IN_USE]);
    expect(restore).not.toHaveBeenCalled();
  });

  it.each(["bucket", "artifact"] as const)(
    "holds the venue folder until it exits (%s form)",
    async (form) => {
      const dir = await mkdtemp(join(tmpdir(), `restore-command-hold-${form}-`));
      const release = vi.fn();
      const lockVenue = vi.fn(async () => ({ release }));
      const heldDuringRestore = async (): Promise<void> => {
        expect(lockVenue).toHaveBeenCalledTimes(1);
        expect(release).not.toHaveBeenCalled();
      };
      let argv: string[];
      const extra: Partial<Parameters<typeof runRestore>[0]> = {};
      if (form === "bucket") {
        argv = BUCKET_ARGS;
        extra.restoreStream = heldDuringRestore;
      } else {
        argv = ["restore", await makeArtifact(dir)];
        extra.restore = heldDuringRestore;
      }
      const out: string[] = [];
      const code = await runRestore({
        argv,
        env: {
          ...(form === "bucket" ? BUCKET_ENV : {}),
          WAITRON_ENV: "preproduction",
          WAITRON_STATE_DIR: dir,
          WAITRON_BACKUP_RECOVERY_KEY: RECOVERY_KEY,
        },
        out: (line) => out.push(line),
        lockVenue,
        ...extra,
      });
      expect(code, out.join("\n")).toBe(0);
      expect(lockVenue).toHaveBeenCalledWith(join(resolve(dir), "venue"));
      expect(release).toHaveBeenCalledTimes(1);
    },
  );

  it("lets go of the venue folder when the restore fails", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
    const release = vi.fn();
    const code = await runRestore({
      argv: BUCKET_ARGS,
      env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction", WAITRON_STATE_DIR: dir },
      out: () => {},
      lockVenue: async () => ({ release }),
      restoreStream: async () => {
        throw new AppError("restore.stream_pointer_missing", {});
      },
    });
    expect(code).toBe(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("is refused by a real second process holding the folder", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cli-bucket-"));
    const stateDir = join(dir, "state");
    const venueDir = join(stateDir, "venue");
    await mkdir(venueDir, { recursive: true });
    const script = `import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[1]);
db.exec("begin immediate");
process.stdout.write("held");
setInterval(() => db, 1000);`;
    const holder = spawn(
      process.execPath,
      ["--input-type=module", "-e", script, join(venueDir, "venue.lock")],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    try {
      await new Promise<void>((done, fail) => {
        holder.stdout.on("data", (c: Buffer) => c.toString().includes("held") && done());
        holder.on("exit", (exit) => fail(new Error(`holder exited early (${exit})`)));
      });
      const out: string[] = [];
      const openStore = vi.fn();
      const code = await runRestore({
        argv: BUCKET_ARGS,
        env: { ...BUCKET_ENV, WAITRON_ENV: "preproduction", WAITRON_STATE_DIR: stateDir },
        out: (line) => out.push(line),
        openStore,
      });
      expect(code).toBe(1);
      expect(out).toEqual([IN_USE]);
      expect(openStore).not.toHaveBeenCalled();
    } finally {
      holder.kill("SIGKILL");
    }
  }, 20_000);
});
