import * as fs from "node:fs/promises";
import { copyFile, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { BACKUP_ROOM_NOTE_FILE } from "@waitron/provisioning";
import { openBackupQuery, type BackupQuery } from "@waitron/store";
import { makeMasterKey, sealingPublicKey } from "@waitron/credentials";
import { verifyBackupArtifact } from "./backup-verification-entry.js";
import { buildBackupVerificationTarget } from "./backup-verification-target.js";
import { createSealedStateRefresher, sealNodeState } from "./sealed-state.js";
import { mintMasterKey } from "./testing/master-key.js";
import { HELD_MASTER_KEY } from "./testing/recovery-key.js";
import * as placement from "./backup-data-placement.js";
import {
  logicalDatabase,
  querySnapshot,
  useBackupVerificationFixture,
  type BackupVerificationFixture,
} from "./testing/backup-verification-fixture.js";
import { runCloudArchive } from "./testing/cloud-archive.js";

async function consume(query: BackupQuery, statement: string) {
  const rows = [];
  for await (const row of query.rows(statement)) rows.push(row);
  return rows;
}
vi.mock("node:fs/promises", { spy: true });
const realFs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");

const suite = useBackupVerificationFixture();
afterEach(() => vi.restoreAllMocks());
async function verify(f: BackupVerificationFixture) {
  const original = await readFile(f.deps.artifactPath);
  const answer = await verifyBackupArtifact(f.request, f.deps);
  expect(logicalDatabase(f.databasePath)).toEqual(f.logical);
  expect(await readFile(f.deps.artifactPath)).toEqual(original);
  expect(await readdir(f.deps.scratchRoot)).toEqual([]);
  expect(answer.activation).toBe("not_attempted");
  return answer;
}

const boxKey = "synthetic-box-backup-key";
const cloudKey = "synthetic-cloud-grant-key";

async function captureWithSealedState(f: BackupVerificationFixture, grantKey: string) {
  await writeFile(join(f.stateDir, "backup.env"), `WAITRON_BACKUP_RECOVERY_KEY=${boxKey}\n`);
  const capture = {
    db: f.db,
    node: f.node,
    modules: ALL_MODULES,
    environment: "production" as const,
    stateDir: f.stateDir,
  };
  const refresher = createSealedStateRefresher({
    ...capture,
    nodeId: f.request.sourceNodeId,
    resolvers: {},
    readSealingKey: async () => sealingPublicKey(HELD_MASTER_KEY),
    now: f.deps.now,
    log: () => {},
    status: { failedSince: null, errorCode: null },
  });
  expect(await refresher.refresh()).toBe("sealed");
  await runCloudArchive(
    { ...capture, sourceNodeId: f.request.sourceNodeId },
    grantKey,
    f.deps.now(),
    f.deps.signal,
    async (grant, file, metadata) => {
      await copyFile(file, f.deps.artifactPath);
      f.request.captureId = grant.id;
      f.request.pointId = grant.id;
      f.request.venueId = grant.venueId;
      f.request.sourceInstallationId = grant.installationId;
      f.request.sourceNodeId = metadata.sourceNodeId;
      f.request.capturedAt = metadata.capturedAt;
      f.request.archive.sha256 = metadata.digest;
      f.request.archive.bytes = metadata.size;
      f.request.archive.modules = metadata.modules;
      f.request.backupKey.version = grant.keyVersion;
      f.deps.recoveryKey = { ...f.request.backupKey, secret: grant.recoveryKey };
    },
  );
}

it.each([
  ["the same box and Cloud key", boxKey],
  ["a separate box key", cloudKey],
])("verifies a Cloud archive with %s", async (_label, grantKey) => {
  const f = await suite.create();
  await captureWithSealedState(f, grantKey);
  const answer = await verify(f);
  expect(answer).toMatchObject({ status: "passed", reason: "none" });
  expect(answer.modules).toHaveLength(f.request.target.modules.length);
  expect(answer.modules.every((module) => module.status === "passed")).toBe(true);
});

it.each([
  ["older key recorded in the copy", "passed", "none"],
  ["foreign key", "invalid", "sealed_key_mismatch"],
  ["missing packet", "invalid", "archive_invalid"],
] as const)("checks a Cloud archive's sealed packet with %s", async (kind, status, reason) => {
  const f = await suite.create();
  await mintMasterKey(f.db);
  const path = join(f.root, "key-history.db");
  await f.db.archiveTo(path);
  const copy = await readFile(path);
  const entries = f.entries.flatMap((entry) => {
    if (entry.name === "db.dump") return [{ ...entry, bytes: copy }];
    if (entry.name !== "sealed.wsp") return [entry];
    if (kind === "missing packet") return [];
    if (kind !== "foreign key") return [entry];
    return [{ ...entry, bytes: sealNodeState([], sealingPublicKey(makeMasterKey())) }];
  });
  await f.seal(entries);
  expect(await verify(f)).toMatchObject({ status, reason });
});

it("verifies data without opening the sealed recovery files", async () => {
  const f = await suite.create();
  await f.seal(
    f.entries.map((entry) => {
      if (entry.name !== "sealed.wsp") return entry;
      const bytes = Buffer.from(entry.bytes);
      bytes[bytes.length - 1] ^= 1;
      return { ...entry, bytes };
    }),
  );
  expect(await verify(f)).toMatchObject({ status: "passed", reason: "none" });
});

it("leaves recovery files out of scratch placement", async () => {
  const f = await suite.create();
  let placedFiles: string[] | undefined;
  vi.spyOn(fs, "rm").mockImplementation(async (target, options) => {
    if (dirname(String(target)) === f.deps.scratchRoot) {
      const state = join(String(target), "state");
      placedFiles = [
        "secrets.env",
        "trading.env",
        "backup.env",
        "tls/ca.crt",
        "tls/ca.key",
        "tls/server.pem",
      ].filter((name) => existsSync(join(state, name)));
    }
    await realFs.rm(target, options);
  });
  expect(await verify(f)).toMatchObject({ status: "passed", reason: "none" });
  expect(placedFiles).toEqual([]);
});

it("requires the Cloud grant key to open the outer archive", async () => {
  const f = await suite.create();
  await captureWithSealedState(f, cloudKey);
  f.deps.recoveryKey.secret = boxKey;
  expect(await verify(f)).toMatchObject({
    status: "unavailable",
    reason: "decryption_unavailable",
    modules: [],
  });
});

it("accepting control preserves every captured row through every real owner", async () => {
  const f = await suite.create();
  let comparisons = 0;
  f.deps.modules = ALL_MODULES.map((m) => {
    const owner = m.backup!.verification!;
    return {
      ...m,
      backup: {
        ...m.backup,
        verification: {
          ...owner,
          async verifyRestoredData(context) {
            expect(await querySnapshot(context.before)).toEqual(f.logical);
            expect(await querySnapshot(context.after)).toEqual(f.logical);
            comparisons++;
            return owner.verifyRestoredData(context);
          },
        },
      },
    };
  });
  const result = await verify(f);
  expect(result.status).toBe("passed");
  expect(comparisons).toBe(ownersComparedFor(f));
  expect(f.logical.verifactu_records).toHaveLength(4);
  expect(f.logical.verifactu_identities).toHaveLength(3);
  expect(
    f.logical.verifactu_identities.filter(
      (row) => (JSON.parse(row) as { event_key: string | null }).event_key !== null,
    ),
  ).toHaveLength(3);
  expect(f.logical.verifactu_certificates).toHaveLength(1);
  expect(f.logical.sale_lines).toHaveLength(4);
  expect(f.entries.find((e) => e.name.endsWith("hour-history.json"))).toBeDefined();
});

it("placement deletes the note in its scratch state folder, never the box's own", async () => {
  const f = await suite.create();
  const boxNote = join(f.stateDir, BACKUP_ROOM_NOTE_FILE);
  await writeFile(boxNote, "{}");
  const place = placement.placeBackupDatabase;
  let scratchNoteLeft: boolean | undefined;
  vi.spyOn(placement, "placeBackupDatabase").mockImplementation(async (...args) => {
    expect(args[1].stateDir.startsWith(f.deps.scratchRoot)).toBe(true);
    const scratchNote = join(args[1].stateDir, BACKUP_ROOM_NOTE_FILE);
    await writeFile(scratchNote, "{}");
    await place(...args);
    scratchNoteLeft = existsSync(scratchNote);
  });
  expect((await verify(f)).status).toBe("passed");
  expect(scratchNoteLeft).toBe(false);
  expect(await readFile(boxNote, "utf8")).toBe("{}");
});
it("complete coverage refuses a shipped owner without semantics", async () => {
  const f = await suite.create();
  f.deps.modules = ALL_MODULES.map((m) =>
    m.name === "staffing" ? { ...m, backup: { ...m.backup, verification: undefined } } : m,
  );
  expect(await verify(f)).toMatchObject({
    status: "unsupported",
    reason: "semantics_missing",
    modules: [],
  });
});
it("strict compatibility refuses an unclaimed captured table", async () => {
  const f = await suite.create();
  await f.corrupt((db) => db.exec("create table unclaimed_verification_state (value text)"));
  expect(await verify(f)).toMatchObject({
    status: "unsupported",
    reason: "target_incompatible",
    modules: [],
  });
});
it.each(["traversal", "duplicate", "unclaimed"])("archive ownership refuses %s", async (kind) => {
  const f = await suite.create();
  const entry = f.entries.find((e) => e.name === "secrets/trading.env")!;
  await f.seal([
    ...f.entries,
    {
      ...entry,
      name:
        kind === "traversal"
          ? "secrets/../../escape"
          : kind === "duplicate"
            ? entry.name
            : "secrets/unclaimed-value",
    },
  ]);
  const answer = await verify(f);
  expect(answer.status).toBe(kind === "unclaimed" ? "unsupported" : "invalid");
  expect(answer.modules).toEqual([]);
});
it("refuses an empty readable trading identity", async () => {
  const f = await suite.create();
  await f.seal(
    f.entries.map((entry) =>
      entry.name === "secrets/trading.env" ? { ...entry, bytes: Buffer.alloc(0) } : entry,
    ),
  );
  expect(await verify(f)).toMatchObject({
    status: "unavailable",
    reason: "secret_unavailable",
    modules: [],
  });
});
it("full fiscal walk refuses an old damaged record beside an empty current registration", async () => {
  const f = await suite.create();
  await f.corrupt((db) =>
    db.prepare("update verifactu_records set huella=? where secuencia=1").run("0".repeat(64)),
  );
  const answer = await verify(f);
  expect(answer.status).toBe("invalid");
  expect(answer.modules.find((m) => m.name === "fiscal-verifactu")?.checks).toContainEqual({
    code: "chain",
    status: "invalid",
  });
});
it("immutable equality refuses a changed migrated invoice line", async () => {
  const f = await suite.create();
  const place = placement.placeBackupDatabase;
  vi.spyOn(placement, "placeBackupDatabase").mockImplementation(async (...args) => {
    await place(...args);
    const db = new DatabaseSync(join(args[1].venueDir, "venue.db"));
    try {
      const triggers = db
        .prepare(
          "select name,sql from sqlite_schema where type='trigger' and tbl_name='sale_lines'",
        )
        .all() as { name: string; sql: string }[];
      for (const t of triggers) db.exec(`drop trigger "${t.name.replaceAll('"', '""')}"`);
      db.exec("update sale_lines set name='Changed migrated meal'");
      for (const t of triggers) db.exec(t.sql);
    } finally {
      db.close();
    }
  });
  const answer = await verify(f);
  expect(answer.status).toBe("invalid");
  expect(answer.modules.find((m) => m.name === "core")?.status).toBe("invalid");
});
it("fiscal data verification refuses a missing certificate credential row", async () => {
  const f = await suite.create();
  await f.corrupt((db) => db.exec("delete from venue_credentials where purpose='fiscal.aeat'"));
  expect(await verify(f)).toMatchObject({
    status: "unavailable",
    reason: "secret_unavailable",
    modules: [],
  });
});
it.each(["attach", "pragma"])(
  "read-only authorizer refuses %s with all rows preserved",
  async (kind) => {
    const f = await suite.create();
    const handle = await openBackupQuery(f.databasePath);
    try {
      const statement =
        kind === "attach" ? "attach database ':memory:' as private_copy" : "pragma query_only";
      await expect(consume(handle.query, statement)).rejects.toThrow(/not authorized/i);
    } finally {
      await handle.close();
    }
    expect(logicalDatabase(f.databasePath)).toEqual(f.logical);
  },
);
it("complete read-only barrier refuses UPDATE inside a genuine owner callback", async () => {
  const f = await suite.create();
  let denied = false;
  f.deps.modules = ALL_MODULES.map((m) => {
    if (m.name !== "core") return m;
    const owner = m.backup!.verification!;
    return {
      ...m,
      backup: {
        ...m.backup,
        verification: {
          ...owner,
          async verifyRestoredData(context) {
            const expected = await querySnapshot(context.after);
            try {
              await consume(
                context.after,
                "update invoice_series set retired_at='2026-11-01T00:00:00.000Z' where retired_at is null",
              );
            } catch {
              denied = true;
            }
            expect(denied).toBe(true);
            expect(await querySnapshot(context.before)).toEqual(expected);
            return owner.verifyRestoredData(context);
          },
        },
      },
    };
  });
  f.request.target = buildBackupVerificationTarget(f.deps);
  const answer = await verify(f);
  expect(denied).toBe(true);
  expect(answer.status).toBe("unavailable");
});

/** Every module whose tables are in a set the archive has migrated: its own set's, or its host's
 * (`tablesIn`), since a set's check runs its host's and each hosted module's comparison. */
function ownersComparedFor(f: BackupVerificationFixture): number {
  const migrated = new Set(
    f.request.target.modules
      .filter((m) => f.request.archive.modules[m.name]! > 0)
      .map((m) => m.name),
  );
  return f.deps.modules.filter((m) =>
    migrated.has(m.migrations === undefined ? m.tablesIn! : m.name),
  ).length;
}
