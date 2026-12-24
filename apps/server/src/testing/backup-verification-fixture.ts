import { fixturePasswordHash } from "./known-secret-hashes.js";
import { seedModuleRecord } from "../../test/module-records.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./fresh-management-sign-in.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BackupQuery } from "@waitron/store";
import { beginOwnTotpEnrollment, startManagementSession } from "@waitron/identity";
import { afterEach, beforeEach, vi } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { establishNodeSigningKey, loadKeyRing, sealingPublicKey } from "@waitron/credentials";
import { recordSale } from "@waitron/core";
import { deployment, nodes, taxpayer, withTransaction } from "@waitron/db";
import { SERIES_BASES } from "@waitron/db/testing/series-bases.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { migrationOptionsFor } from "@waitron/migrations";
import { orderedMigrationSets, withOperationAuthority } from "@waitron/module";
import { nodeId, seriesId } from "@waitron/shared";
import { activateAllocation } from "@waitron/fiscal-verifactu/src/allocation.js";
import {
  withHourAdmission,
  type FiscalAllocation,
  type RecoveryApproval,
} from "@waitron/fiscal-verifactu/src/allocation-envelope.js";
import { encodeMinuteIdentity } from "@waitron/fiscal-verifactu/src/hour-identity.js";
import { sealAeatSecret } from "@waitron/fiscal-verifactu/src/provisioning-secret.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu/src/backend.js";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { saleInput, steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { buildManifest } from "../backup-manifest.js";
import {
  assembleArchiveEntries,
  collectStateParts,
  snapshotNodeDatabase,
} from "../archive-entries.js";
import { packArchive, type ArchiveEntry } from "../backup-archive.js";
import { encryptArtifactAsync } from "../artifact-cipher.js";
import { buildBackupVerificationTarget } from "../backup-verification-target.js";
import type { BackupVerificationRequest } from "../backup-verification-protocol.js";
import { mintSelfSignedServerCert } from "../self-signed-cert.js";
import type { BackupVerificationDeps } from "../backup-verification.js";
import { runCloudArchive } from "./cloud-archive.js";
import { mintMasterKey } from "./master-key.js";
import { remarked } from "./backup-mark.js";
import { HELD_BACKUP_FRAME, HELD_MASTER_KEY } from "./recovery-key.js";
import { sealNodeState } from "../sealed-state.js";

export const verificationNode = {
  nodeId: nodeId("20000000-0000-4000-8000-000000000002"),
};
export const verificationTime = "2026-10-20T12:00:00.000Z";
const vault = Buffer.alloc(32, 19).toString("base64");
const key = "disposable-verification-archive-key";
const tls = mintSelfSignedServerCert({
  hostnames: ["waitron.local"],
  ipAddresses: ["127.0.0.1"],
  now: new Date(verificationTime),
});
const candidate = makeAuthority().issue();
const runtime = {
  release: "authority-test",
  revision: "a".repeat(40),
  fingerprint: "b".repeat(64),
};

function ident(name: string) {
  return '"' + name.replaceAll('"', '""') + '"';
}
export function logicalDatabase(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return Object.fromEntries(
      (
        db.prepare("select name from sqlite_schema where type='table' order by name").all() as {
          name: string;
        }[]
      ).map(({ name }) => {
        const statement = db.prepare(`select * from ${ident(name)}`);
        statement.setReadBigInts(true);
        const rows = statement
          .all()
          .map((row) =>
            JSON.stringify(row, (_key, value: unknown) =>
              typeof value === "bigint"
                ? { integer: String(value) }
                : value instanceof Uint8Array
                  ? { bytes: Buffer.from(value).toString("hex") }
                  : value,
            ),
          )
          .sort();
        return [name, rows];
      }),
    );
  } finally {
    db.close();
  }
}

export function useBackupVerificationFixture(migrationsRoot: string | null = null) {
  const suite = useVenueDb({
    migrations: migrationOptionsFor(orderedMigrationSets(ALL_MODULES), migrationsRoot),
  });
  const roots: string[] = [];
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(verificationTime) }));
  afterEach(async () => {
    vi.useRealTimers();
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  });
  async function activate(hour: number) {
    const issuedAt = new Date(Date.parse(verificationTime) - (3 - hour) * 3600000).toISOString();
    const allocation: FiscalAllocation = {
      version: 1,
      allocationId: `verification-hour-${hour}`,
      taxpayerNif: "89890001K",
      softwareId: "W1",
      environment: "production",
      installationIdentity: encodeMinuteIdentity(Date.parse(issuedAt)),
      series: SERIES_BASES.map((b) => ({
        ...b,
        code: `${b.code}-${encodeMinuteIdentity(Date.parse(issuedAt))}`,
      })),
      source: "hour",
      reservationEvidence: null,
      issuedAt,
    };
    const approval: RecoveryApproval = {
      version: 1,
      eventId: `verification-event-${hour}`,
      operatorId: "fixture-administrator",
      sourceId: hour === 0 ? "first-setup:original" : "backup:original",
      targetNodeId: verificationNode.nodeId,
      oldMachineOffline: hour !== 0,
      oldMachineAbsent: hour === 0,
      noParallelRecovery: true,
      confirmedAt: issuedAt,
      incidentEvidence: `fixture-incident-${hour}`,
    };
    const binding = {
      module: "fiscal-verifactu",
      action: hour === 0 ? "setup" : "restore",
      eventId: approval.eventId,
      sourceId: approval.sourceId,
      targetNodeId: verificationNode.nodeId,
    };
    return withOperationAuthority(binding, approval.operatorId, (authority) =>
      withHourAdmission(
        { binding, authority, input: { allocation, approval } },
        { requiredBases: SERIES_BASES, priorActivation: "none" },
        (evidence) =>
          withTransaction(suite.db, (tx) =>
            activateAllocation(tx, verificationNode, allocation, approval, {
              ...binding,
              taxpayerNif: allocation.taxpayerNif,
              softwareId: allocation.softwareId,
              environment: allocation.environment,
              mode: hour === 0 ? "initial-setup" : "recovery",
              operatorId: approval.operatorId,
              incidentEvidence: approval.incidentEvidence,
              requiredBases: SERIES_BASES,
              reauthentication: { operatorId: approval.operatorId, eventId: approval.eventId },
              priorActivation: "none",
              authority: evidence.authority,
            }),
          ),
      ),
    );
  }
  async function create() {
    const root = await mkdtemp(join(tmpdir(), "a850-authority-"));
    roots.push(root);
    const stateDir = join(root, "source-state"),
      scratchRoot = join(root, "scratch");
    await mkdir(scratchRoot);
    await suite.db
      .insert(taxpayer)
      .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Fixture restaurant" });
    await seedVenueSettings(suite.db, {
      name: "Fixture venue",
      invoiceLocales: ["en"],
    });
    await seedBusinessDay(suite.db, {});
    await suite.db.insert(nodes).values({
      id: verificationNode.nodeId,
      name: "Source node",
    });
    await suite.db.insert(deployment).values({ id: 1, environment: "production" });
    const clock = {
      ...steadyClock,
      now: () => ({ ...steadyClock.now(), instant: new Date(verificationTime) }),
    };
    const backend = new VerifactuBackend({
      db: suite.db,
      clock,
      environment: "production",
      deploymentEnvironment: "production",
    });
    for (const hour of [0, 1]) {
      const activation = await activate(hour);
      for (let number = 0; number < 2; number++)
        await withTransaction(suite.db, (tx) =>
          recordSale(
            tx,
            backend,
            saleInput({
              nodeId: verificationNode.nodeId,
              seriesId: seriesId(activation.series.find((s) => s.purpose === "standard")!.id),
              clock,
              locale: "en",
              invoiceLocales: ["en"],
              lines: [
                {
                  lineNo: 1,
                  name: "Fixture meal",
                  descriptions: { en: "Fixture meal" },
                  quantity: "1",
                  unitPrice: "10.00",
                  vatRate: "10.00",
                  lineTotal: "10.00",
                },
              ],
              total: "11.00",
              settlement: {
                kind: "immediate",
                tenders: [
                  {
                    method: "cash",
                    amount: "11.00",
                    tipAmount: "0.00",
                    settledAt: new Date(verificationTime),
                  },
                ],
              },
            }),
          ),
        );
    }
    await activate(2);
    await sealAeatSecret(
      {
        db: suite.db,
        ring: loadKeyRing({ WAITRON_CREDENTIALS_KEY: vault }),
        nodeId: verificationNode.nodeId,
        now: () => new Date(verificationTime),
      },
      {
        pfxBase64: candidate.pfx.toString("base64"),
        passphrase: candidate.passphrase,
        certKind: "representante",
      },
    );
    const [person] = await seedPersons(suite.db, {
      displayName: "Fixture manager",
      email: "manager@example.test",
      passwordHash: fixturePasswordHash("fixture-only-password"),
      role: "manager",
    });
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: person!.id }),
    );
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, session.token));
    const env = { WAITRON_CREDENTIALS_KEY: vault };
    await establishNodeSigningKey(suite.db, suite.node, loadKeyRing(env), verificationNode.nodeId);
    await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
    await withTransaction(suite.db, (tx) =>
      beginOwnTotpEnrollment(tx, {
        managementSessionId: session.token,
        keyRing: loadKeyRing(env),
      }),
    );
    const files: Record<string, string> = {
      "secrets.env": `WAITRON_CREDENTIALS_KEY=${vault}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
      "trading.env": `WAITRON_NODE_ID=${verificationNode.nodeId}\nWAITRON_ENV=production\n`,
      "tls/ca.crt": tls.caCertPem,
      "tls/ca.key": tls.caKeyPem,
      "tls/server.pem": tls.serverCertPem + tls.serverKeyPem,
    };
    for (const [name, value] of Object.entries(files)) {
      await mkdir(dirname(join(stateDir, name)), { recursive: true });
      await writeFile(join(stateDir, name), value);
    }
    const fiscal = ALL_MODULES.find((m) => m.name === "fiscal-verifactu")!;
    const history = fiscal.backup!.nonDbState!.find((s) => s.kind === "preparation-history")!;
    if (history.kind !== "preparation-history") throw new Error("missing hour history source");
    const retained = history.project({
      preparations: [],
      retained: [
        {
          reference: "prepared-hours",
          complete: true,
          records: [
            {
              reference: "intent/fiscal-verifactu/retired",
              kind: "intent",
              taxpayerNif: "89890001K",
              environment: "production",
              softwareId: "W1",
              nodeId: "retired-node",
              identity: encodeMinuteIdentity(Date.parse(verificationTime) - 4 * 3600000),
              recordedAtMs: Date.parse(verificationTime) - 4 * 3600000,
            },
          ],
        },
      ],
    });
    await seedModuleRecord(stateDir, "fiscal-verifactu", {
      retained: { "hour-history": retained },
    });
    const databasePath = join(root, "source.db");
    await suite.db.archiveTo(databasePath);
    const manifest = await buildManifest({
      db: suite.db,
      node: suite.node,
      modules: ALL_MODULES,
      environment: "production",
      now: new Date(verificationTime),
    });
    const entries = assembleArchiveEntries(
      manifest,
      await readFile(databasePath),
      await collectStateParts({
        stateDir,
        venueDir: root,
        modules: ALL_MODULES,
        resolvers: {},
        snapshotNode: snapshotNodeDatabase(suite.node, join(root, "node-copy")),
      }),
      (entries) => sealNodeState(entries, sealingPublicKey(HELD_MASTER_KEY)),
    );
    const target = buildBackupVerificationTarget({
      modules: ALL_MODULES,
      migrationsRoot,
      runtime,
    });
    const request: BackupVerificationRequest = {
      protocol: "backup-data-restore/v1",
      captureId: "capture-authority",
      pointId: "capture-authority",
      venueId: "venue-test",
      sourceInstallationId: "source-installation",
      sourceNodeId: verificationNode.nodeId,
      capturedAt: verificationTime,
      archive: {
        sha256: "c".repeat(64),
        bytes: 1,
        manifestVersion: 1,
        environment: "production",
        modules: manifest.modules,
      },
      backupKey: { version: 1, reference: "key-1" },
      target,
      verifierImage: "registry.example/waitron@sha256:" + "d".repeat(64),
      attempt: {
        jobId: "job-authority",
        number: 1,
        claimId: "claim-authority",
        controllerScope: "controller-test",
        childToken: "child-authority",
        deadline: new Date(Date.parse(verificationTime) + 30000).toISOString(),
      },
    };
    const deps: BackupVerificationDeps = {
      artifactPath: join(root, "input.enc"),
      recoveryKey: { ...request.backupKey, secret: key },
      scratchRoot,
      modules: ALL_MODULES,
      migrationsRoot,
      runtime,
      signal: new AbortController().signal,
      now: () => new Date(verificationTime),
    };
    async function seal(next: readonly ArchiveEntry[] = entries) {
      const bytes = await encryptArtifactAsync(
        packArchive(remarked(next, HELD_BACKUP_FRAME.backupKey)),
        key,
      );
      await writeFile(deps.artifactPath, bytes);
      request.archive.sha256 = createHash("sha256").update(bytes).digest("hex");
      request.archive.bytes = bytes.length;
      return bytes;
    }
    /** Replaces the artifact with a Cloud capture of the venue and points the request at it. */
    async function captureToCloud(grantKey: string) {
      await runCloudArchive(
        {
          db: suite.db,
          node: suite.node,
          modules: ALL_MODULES,
          environment: "production",
          stateDir,
          sourceNodeId: request.sourceNodeId,
        },
        grantKey,
        deps.now(),
        deps.signal,
        async (grant, file, metadata) => {
          await copyFile(file, deps.artifactPath);
          request.captureId = grant.id;
          request.pointId = grant.id;
          request.venueId = grant.venueId;
          request.sourceInstallationId = grant.installationId;
          request.sourceNodeId = metadata.sourceNodeId;
          request.capturedAt = metadata.capturedAt;
          request.archive.sha256 = metadata.digest;
          request.archive.bytes = metadata.size;
          request.archive.modules = metadata.modules;
          request.backupKey.version = grant.keyVersion;
          deps.recoveryKey = { ...request.backupKey, secret: grant.recoveryKey };
        },
      );
    }
    async function corrupt(run: (db: DatabaseSync) => void) {
      const path = join(root, "extracted.db");
      await writeFile(path, entries.find((e) => e.name === "db.dump")!.bytes);
      const db = new DatabaseSync(path);
      try {
        db.exec("pragma foreign_keys=off; pragma ignore_check_constraints=on");
        const triggers = db
          .prepare("select name,sql from sqlite_schema where type='trigger'")
          .all() as { name: string; sql: string }[];
        for (const t of triggers) db.exec(`drop trigger ${ident(t.name)}`);
        run(db);
        for (const t of triggers) db.exec(t.sql);
      } finally {
        db.close();
      }
      const damaged = await readFile(path);
      await seal(entries.map((e) => (e.name === "db.dump" ? { ...e, bytes: damaged } : e)));
    }
    await seal();
    return {
      root,
      stateDir,
      databasePath,
      entries,
      request,
      deps,
      seal,
      captureToCloud,
      logical: logicalDatabase(databasePath),
      corrupt,
      db: suite.db,
      node: suite.node,
    };
  }
  return { create };
}
export type BackupVerificationFixture = Awaited<
  ReturnType<ReturnType<typeof useBackupVerificationFixture>["create"]>
>;

export async function querySnapshot(query: BackupQuery) {
  const answer: Record<string, string[]> = {};
  for await (const { name } of query.rows(
    "select name from sqlite_schema where type='table' order by name",
  )) {
    if (typeof name !== "string") throw new Error("invalid table name");
    const rows: string[] = [];
    for await (const row of query.rows(`select * from "${name.replaceAll('"', '""')}"`))
      rows.push(
        JSON.stringify(row, (_key, value: unknown) =>
          typeof value === "bigint"
            ? { integer: String(value) }
            : value instanceof Uint8Array
              ? { bytes: Buffer.from(value).toString("hex") }
              : value,
        ),
      );
    answer[name] = rows.sort();
  }
  return answer;
}
