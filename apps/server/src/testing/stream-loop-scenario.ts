// The stream loop, end to end, against whichever bucket its fixture names: box A streams its
// venue, dies, box B is rebuilt with the master key and signed allocation, sells under a fresh
// installation number and chain, streams into a generation of its own and moves the pointer, and a
// restore of B's generation holds exactly what B's database holds; given versitygw, B then adds a
// spare (`stream-loop-spare.ts`). `stream-loop.e2e.test.ts` runs it against versitygw; `aws-stream-loop.aws-rehearsal.test.ts` against Amazon S3, by opt-in only.
import { createSetupRecoveryPreparation } from "../recovery-preparation.js";
import { stageCloudRecovery } from "../cloud-recovery-v2.js";
import { runStagedRestore } from "../restore-request.js";
import { heldBackupKey } from "./backup-key.js";
import { liveState, recoveryVerificationTarget } from "./recovery-verification-target.js";
import * as verification from "../backup-verification-target.js";

import { X509Certificate, createHash } from "node:crypto";
import { readBackupSettings, writeBackupKey } from "../backup-env-writer.js";
import { readdir, stat, copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { signBytes } from "@waitron/membership";
import { VENUE_FILE } from "@waitron/store";
import type { S3TestServer } from "./s3-test-server.js";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { connect as tlsConnect } from "node:tls";
import { eq } from "drizzle-orm";
import { expect, vi } from "vitest";
import {
  loadKeyRing,
  masterKeyMatches,
  nodeSigningPublicKey,
  readNodeSigningKey,
} from "@waitron/credentials";
import {
  sales,
  saveVenueFields,
  withTransaction,
  nodeSealedState,
  nodes,
  openVenueDatabase,
  readCurrentMasterKey,
  readStandardSeriesId,
} from "@waitron/db";
import {
  createPaperAllocationPreparation,
  verifactuIdentities,
  verifactuRecords,
} from "@waitron/fiscal-verifactu";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { allocationFixture } from "@waitron/fiscal-verifactu/test/allocation-fixture.js";
import { decodeMasterKeyCode, nodeId } from "@waitron/shared";
import { createFirstSetupCoordinator, quoteIdent, type VenueRequest } from "@waitron/provisioning";
import { applyWithFirstSetup } from "./minute-first-setup.js";
import {
  createRecoveryRestoreRunner,
  readRecoveryOperationFile,
} from "../recovery-module-operation.js";
import { writeAllocationInput } from "./allocation-input.js";
import {
  newestUpload,
  SentPointers,
  StreamSupervisor,
  TICK_MS,
  abortableSleep,
  createS3ObjectStore,
  probeBucket,
  readPointer,
  restoreGeneration,
  verifyPointer,
  type BucketConfig,
  type ObjectStore,
} from "@waitron/stream";
import { bucketRestoreArgs, bucketRestoreEnv } from "../../test/bucket-restore-command.js";
import { recordFixtureSale } from "../../scripts/testing/sale.js";
import { deriveStreamKey } from "../stream-key.js";
import { startServer, type StartedServer } from "../boot.js";
import { loadBoxEnv } from "../box-env.js";
import { parseEnvFile } from "../env-file.js";
import { ALL_MODULES } from "../modules.js";
import { runRestore } from "../restore-command.js";
import { SPARE_STORE_BUCKET } from "../spare-store.js";
import {
  unsealNodeState,
  createSealedStateRefresher,
  readSealingKeyFrom,
} from "../sealed-state.js";
import type { StreamHostDeps } from "../stream-host.js";
import { exemptBucket } from "./aws-send-gate.js";
import { httpsVia } from "./boot-harness.js";
import {
  retainHttpListener,
  startWithRetainedListeners,
  type RetainedHttpListener,
} from "./retained-http-listener.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";
import { stageClock, waitUntil } from "./scenario-stages.js";
import { bootEnv, boxDirs, copyMigrations, provisionStreamBox } from "./stream-box.js";
import { STREAM_LOOP_SPARE_PHASES, runLoopSpare, type StartedFollow } from "./stream-loop-spare.js";
import { SERIES_BASES } from "@waitron/db/testing/series-bases.js";

const LOCALE = "es-ES";
const VENUE: VenueRequest = {
  country: "ES",
  taxId: "74000001P",
  legalName: "Stream Loop SL",
  name: "Main room",
  fiscalTerritory: "ES-common",
  invoiceLocales: [LOCALE],
  addressLine1: "Calle Mayor 1",
  addressLine2: null,
  postalCode: "28013",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  seriesCode: "A",
  fullSeriesCode: "FF",
  correctiveSeriesCode: "R",
  fullCorrectiveSeriesCode: "RF",
  admin: {
    displayName: "Administrator",
    firstNames: "Test",
    lastNames: "Operator",
    pinHash: fixturePinHash("1234"),
    passwordHash: fixturePasswordHash("dashPass123"),
    email: "owner@example.test",
  },
};

// `waitFor` checks each POINTER and UPLOAD wait's deadline between probes, and each restore passes
// RESTORE_MS as `restoreGeneration`'s ceiling, which it checks every five seconds.
// BOOT_MS and REBUILD_MS are budgets nothing here enforces. A caller's timeout adds this sum, which
// includes UNTIMED_MS for migrations, provisioning and closes, because Vitest's timer fails a healthy
// run that outlasts it (CLAUDE.md §4). An upload wait restores the generation once per poll, so it
// also gets one restore's worth on top.
// The sum leaves out the spare phases, which run only with `versitygwBin`; a caller that passes it
// adds STREAM_LOOP_SPARE_MS.
const POINTER_WAIT_MS = 30_000;
const UPLOAD_WAIT_MS = 30_000;
/** Sales timed with the transport up, and again with it frozen (stage 8b). */
const TIMED_SALES = 10;
const RESTORE_MS = 30_000;
const REBUILD_MS = 120_000;
const BOOT_MS = 30_000;
const UNTIMED_MS = 60_000;
const POLL_MS = 500;
export const STREAM_LOOP_SCENARIO_MS =
  2 * BOOT_MS +
  3 * POINTER_WAIT_MS +
  3 * (UPLOAD_WAIT_MS + RESTORE_MS) +
  // Stage 8b: the two-second pause, and 2 × TIMED_SALES sales at the 1,000 ms bound each at worst.
  2_000 +
  2 * TIMED_SALES * 1_000 +
  REBUILD_MS +
  RESTORE_MS +
  UNTIMED_MS;

export const STREAM_LOOP_PHASES = [
  "probe",
  "pointer-a",
  "sale-a",
  "rebuild",
  "pointer-b",
  "sale-b",
  "frozen-transport",
  "restore-compare",
  ...STREAM_LOOP_SPARE_PHASES,
] as const;
export type StreamLoopPhase = (typeof STREAM_LOOP_PHASES)[number];

export interface StreamLoopEvent {
  phase: StreamLoopPhase;
  outcome: "ok" | "failed" | "skipped";
  elapsedMs: number;
}

export interface StreamLoopFixture {
  bucket: BucketConfig;
  /** Rotate the bucket key and rebuild from the production PDF instead of a text kit. */
  useRecoveryPack?: boolean;
  /** An existing folder the scenario may fill; the caller removes it. */
  scratch: string;
  litestreamBin: string;
  /**
   * Aborting it closes whichever of the two servers is running, at once, and ends the scenario at its
   * next wait or stage.
   */
  signal?: AbortSignal;
  /** Appended to the conditional-write probe's failure message. */
  describeTransport(): string;
  /** Hangs every bucket call until `resume`; without it stage 8b's sales run unbounded. */
  freeze?: { pause(): Promise<void>; resume(): void };
  record?(event: StreamLoopEvent): void;
  /** Handed to every server's stream, so a caller can learn of each Litestream they start. */
  serverSeams?: Pick<StreamHostDeps, "spawn">;
  /** The versitygw a spare runs its store on; without it the spare's phases are skipped. */
  versitygwBin?: string;
  /** Every spare follower started in this process, which the spare's phases need. */
  spareFollowers?: () => readonly StartedFollow[];
}

/** Keys in the bucket containing `fragment`, whether the store returns them with its prefix or without. */
async function keysContaining(store: ObjectStore, fragment: string): Promise<string[]> {
  return (await store.list("")).map(({ key }) => key).filter((key) => key.includes(fragment));
}

async function streamIdInBucket(store: ObjectStore): Promise<string | undefined> {
  const stored = await store.get("current.json");
  return stored === null
    ? undefined
    : JSON.parse(new TextDecoder().decode(stored.body)).body.streamId;
}

/**
 * Every table's rows, serialised and sorted, keyed by table name. Litestream's own two tables are
 * left out: Litestream 0.5.17 adds `_litestream_seq` and `_litestream_lock` to the database it
 * streams (measured 2026-09-23), and their contents are its bookkeeping, not the venue's.
 */
function tableContents(path: string): Map<string, string[]> {
  const db = new DatabaseSync(path);
  try {
    const tables = db
      .prepare(
        `select name from sqlite_schema where type = 'table'
           and name not like 'sqlite\\_%' escape '\\' and name not like '\\_litestream\\_%' escape '\\'
         order by name`,
      )
      .all() as { name: string }[];
    const contents = new Map<string, string[]>();
    for (const { name } of tables) {
      const rows = db.prepare(`select * from ${quoteIdent(name)}`).all();
      contents.set(
        name,
        rows
          .map((row) =>
            JSON.stringify(row, (_key, value: unknown) =>
              value instanceof Uint8Array
                ? Buffer.from(value).toString("hex")
                : typeof value === "bigint"
                  ? value.toString()
                  : value,
            ),
          )
          .sort(),
      );
    }
    return contents;
  } finally {
    db.close();
  }
}

/** Names of the tables whose rows differ, or which only one side has. */
function differingTables(a: Map<string, string[]>, b: Map<string, string[]>): string[] {
  const names = new Set([...a.keys(), ...b.keys()]);
  return [...names]
    .filter((name) => JSON.stringify(a.get(name)) !== JSON.stringify(b.get(name)))
    .sort();
}

export async function runStreamLoopScenario(fixture: StreamLoopFixture): Promise<void> {
  const { bucket, scratch, litestreamBin, signal } = fixture;
  const clock = stageClock(fixture.record, signal);
  const waitFor = <T>(what: string, timeoutMs: number, probe: () => Promise<T | undefined>) =>
    waitUntil(what, timeoutMs, probe, signal, POLL_MS);
  // Each server leaves the set before it is closed, so an abort and the body never close one twice.
  const running = new Set<StartedServer>();
  const retained: RetainedHttpListener[] = [];
  const closeRunning = async (): Promise<unknown[]> => {
    const closeFailures: unknown[] = [];
    for (const server of running) {
      running.delete(server);
      try {
        await server.close();
      } catch (error) {
        closeFailures.push(error);
      }
    }
    return closeFailures;
  };
  let abortClose: Promise<unknown[]> | undefined;
  const onAbort = (): void => {
    abortClose = closeRunning();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const failures: unknown[] = [];
  try {
    clock.begin("probe");
    const migrationsRoot = await copyMigrations(scratch);

    // 1. The bucket, and the conditional write every pointer move depends on. A server that does not
    //    refuse a stale write fails HERE, with the probe's reason, before anything streams.
    const store = createS3ObjectStore(bucket);
    expect(
      await probeBucket(store),
      `The bucket failed the conditional-write probe; see testing-guide.md → "The stream loop test skips locally without its two binaries, and a skip reads as a pass". Transport: ${fixture.describeTransport()}`,
    ).toEqual({ ok: true });

    clock.begin("pointer-a");
    // 2. Box A, provisioned the way a setup boot leaves a box: secrets and TLS in the state folder,
    //    a migrated and provisioned venue, a node key and a term-0 membership document, and streaming
    //    switched on with a recovery key.
    const dirsA = await boxDirs(scratch, "box-a");
    const heldA = await retainHttpListener();
    retained.push(heldA);
    const portA = heldA.port;
    const { nodeSecret: mintedSecret, ...a } = await provisionStreamBox({
      dirs: dirsA,
      advertisedOrigin: `https://127.0.0.1:${portA}`,
      streaming: bucket,
      modulesJson: { modules: { "fiscal-none": false } },
      venue: { request: VENUE, modules: ALL_MODULES },
      ...(fixture.useRecoveryPack ? { apply: applyWithFirstSetup(dirsA.state) } : {}),
    });
    let nodeSecret = mintedSecret;
    const originalRecoveryKey = (await readBackupSettings(dirsA.state))!
      .WAITRON_BACKUP_RECOVERY_KEY!;
    let recoveryKey = originalRecoveryKey;

    // 3. A boots, opens its generation and moves the pointer only after the first full copy landed.
    const serverA = await startWithRetainedListeners([heldA], async () =>
      startServer(
        await loadBoxEnv(bootEnv(dirsA, portA, migrationsRoot, litestreamBin), dirsA.state),
        {},
        { stream: { ...fixture.serverSeams } },
      ),
    );
    running.add(serverA);
    const streamId = await waitFor("a pointer in the bucket", POINTER_WAIT_MS, () =>
      streamIdInBucket(store),
    );
    let pointerA = await waitFor(
      "the pointer to name box A's generation",
      POINTER_WAIT_MS,
      async () => {
        const read = await readPointer(store, streamId);
        return read !== null && read.pointer.body.nodeId === a.nodeId ? read : undefined;
      },
    );
    expect(verifyPointer(pointerA.pointer, a.publicKey)).toBe(true);
    expect(pointerA.pointer.body).toMatchObject({ streamId, nodeId: a.nodeId, term: 0 });
    expect(pointerA.pointer.body.generation.startsWith(`gen-0-${a.nodeId}-`)).toBe(true);

    const saleInGeneration = async (
      generation: string,
      saleId: string,
      serverSecret?: string,
    ): Promise<true | undefined> => {
      const folder = await mkdtemp(join(scratch, "probe-"));
      try {
        const out = join(folder, "venue.db");
        await restoreGeneration({
          litestreamBin,
          bucket,
          streamKey: deriveStreamKey(recoveryKey, streamId),
          streamId,
          generation,
          outPath: out,
          ceilingMs: RESTORE_MS,
        });
        const db = new DatabaseSync(out);
        try {
          if (db.prepare("select 1 as hit from sales where id = ?").get(saleId) === undefined)
            return undefined;
        } finally {
          db.close();
        }
        if (serverSecret === undefined) return true;
        const restored = await openVenueDatabase(folder, { exclusive: false });
        try {
          const current = await readCurrentMasterKey(restored.venue);
          return current !== null &&
            masterKeyMatches(decodeMasterKeyCode(serverSecret), current.checkValue)
            ? true
            : undefined;
        } finally {
          await restored.close();
        }
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    };

    clock.begin("sale-a");
    // 4. A sells, and the sale is confirmed in the bucket by RESTORING it, not by counting files.
    const fixtureSale = async (venueDir: string, args: Parameters<typeof recordFixtureSale>[1]) => {
      const store = await openVenueDatabase(venueDir, { exclusive: false });
      try {
        return await recordFixtureSale(store.venue, args);
      } finally {
        await store.close();
      }
    };
    const saleA = await fixtureSale(dirsA.venue, {
      nodeId: a.nodeId,
      seriesId: a.seriesId,
      description: "Coffee",
      baseAmount: "1.50",
      vatRate: "10.00",
    });
    await waitFor("box A's sale to reach A's generation", UPLOAD_WAIT_MS, () =>
      saleInGeneration(pointerA.pointer.body.generation, saleA.saleId),
    );

    const packPath = join(scratch, "rotated-recovery-pack.pdf");
    if (fixture.useRecoveryPack) {
      const originalGeneration = pointerA.pointer.body.generation;
      const { via, close } = httpsVia(await readFile(join(dirsA.state, "tls", "ca.crt")));
      const origin = `https://127.0.0.1:${portA}`;
      try {
        const login = await fetch(`${origin}/management-api/session`, {
          ...via,
          method: "POST",
          headers: { "content-type": "application/json", origin },
          body: JSON.stringify({ email: "owner@example.test", password: "dashPass123" }),
        });
        expect(login.status).toBe(200);
        await login.arrayBuffer();
        const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
        const headers = { "content-type": "application/json", origin, cookie };
        const proof = await fetch(`${origin}/management-api/session/me/fresh-sign-in`, {
          ...via,
          method: "POST",
          headers,
          body: JSON.stringify({ method: "password", password: "dashPass123" }),
        });
        expect(proof.status).toBe(204);
        await proof.arrayBuffer();
        const rotated = await fetch(`${origin}/api/backup/rotate`, {
          ...via,
          method: "POST",
          headers,
          body: JSON.stringify({ masterKey: nodeSecret }),
        });
        expect(rotated.status).toBe(200);
        await rotated.arrayBuffer();
        recoveryKey = (await readBackupSettings(dirsA.state))!.WAITRON_BACKUP_RECOVERY_KEY!;
        expect(recoveryKey).not.toBe(originalRecoveryKey);
        pointerA = await waitFor("the rotated generation's pointer", POINTER_WAIT_MS, async () => {
          const read = await readPointer(store, streamId);
          return read !== null && read.pointer.body.generation !== originalGeneration
            ? read
            : undefined;
        });
        await waitFor("the sale in the rotated generation", UPLOAD_WAIT_MS, () =>
          saleInGeneration(pointerA.pointer.body.generation, saleA.saleId),
        );
        const checkFolder = await mkdtemp(join(scratch, "rotation-control-"));
        try {
          const restore = (generation: string, key: string, file: string) =>
            restoreGeneration({
              litestreamBin,
              bucket,
              streamId,
              generation,
              streamKey: deriveStreamKey(key, streamId),
              outPath: join(checkFolder, file),
              ceilingMs: RESTORE_MS,
            });
          await expect(
            restore(pointerA.pointer.body.generation, originalRecoveryKey, "wrong.db"),
          ).rejects.toMatchObject({
            code: "backup.stream_request_failed",
            params: { operation: "get", status: 403 },
          });
          await restore(originalGeneration, originalRecoveryKey, "old.db");
          const old = new DatabaseSync(join(checkFolder, "old.db"));
          try {
            expect(
              old.prepare("select 1 as hit from sales where id = ?").get(saleA.saleId),
            ).toBeDefined();
          } finally {
            old.close();
          }
        } finally {
          await rm(checkFolder, { recursive: true, force: true });
        }
        const made = await fetch(`${origin}/api/backup/recovery-pack`, {
          ...via,
          method: "POST",
          headers,
          body: JSON.stringify({
            locale: "es",
            newMasterKey: true,
          }),
        });
        expect(made.status).toBe(200);
        const pdf = new Uint8Array(await made.arrayBuffer());
        const pack = await readRecoveryPackPdf(pdf);
        const confirmed = await fetch(
          `${origin}/api/backup/recovery-pack/${made.headers.get("x-waitron-recovery-pack")}/received`,
          {
            ...via,
            method: "POST",
            headers,
            body: JSON.stringify({ masterKey: made.headers.get("x-waitron-master-key") }),
          },
        );
        expect(confirmed.status).toBe(204);
        const rotatedKey = recoveryKey;
        const rotatedGeneration = pointerA.pointer.body.generation;
        recoveryKey = (await readBackupSettings(dirsA.state))!.WAITRON_BACKUP_RECOVERY_KEY!;
        expect(recoveryKey === rotatedKey).toBe(false);
        nodeSecret = pack.masterKey!;
        await writeFile(packPath, pdf);
        pointerA = await waitFor("the new master key's generation", POINTER_WAIT_MS, async () => {
          const read = await readPointer(store, streamId);
          return read !== null && read.pointer.body.generation !== rotatedGeneration
            ? read
            : undefined;
        });
        await waitFor("the PDF's master key to reach the bucket", UPLOAD_WAIT_MS, () =>
          saleInGeneration(pointerA.pointer.body.generation, saleA.saleId, nodeSecret),
        );
      } finally {
        await close();
      }
    }

    clock.begin("rebuild");
    // 5. A dies: its server stops and its whole folder is gone.
    running.delete(serverA);
    await serverA.close();
    const leafA = new X509Certificate(
      await readFile(join(dirsA.state, "tls", "server.pem"), "utf8"),
    );
    await rm(dirsA.root, { recursive: true, force: true });
    // 6. B is rebuilt from the bucket through the command line. A changed within the last ten
    //    minutes, so the owner's confirmation that it is gone is required, and given.
    const dirsB = await boxDirs(scratch, "box-b");
    const heldB = await retainHttpListener();
    retained.push(heldB);
    const portB = heldB.port;
    const recoveryFixture = allocationFixture({
      node: { nodeId: nodeId(a.nodeId) },
      taxpayerNif: "74000001P",
      identity: "P000042",
      recoveryKey: true,
      bases: SERIES_BASES,
    });
    const allocationPaths = await writeAllocationInput(scratch, recoveryFixture, "restore");
    const recoveryModules = ALL_MODULES.map((module) =>
      module.name === "fiscal-verifactu"
        ? {
            ...module,
            operations: createPaperAllocationPreparation({
              custodianPath: allocationPaths.custodianFile,
              confirmationPath: allocationPaths.confirmationFile,
              confirmedFingerprint: allocationPaths.custodianFingerprint,
            }),
          }
        : module,
    );
    const said: string[] = [];
    const { WAITRON_RECOVERY_OPERATION_FILE: operationPath } = allocationPaths;
    const code = await runRestore({
      withModuleOperations: createRecoveryRestoreRunner(
        recoveryModules,
        await readRecoveryOperationFile(operationPath),
        nodeSecret!,
      ),
      argv: [
        ...bucketRestoreArgs(bucket),
        ...(fixture.useRecoveryPack ? ["--master-key-file", packPath] : []),
        "--confirm-old-box-gone",
        "--confirm-venue",
        "74000001P",
      ],
      env: {
        ...bucketRestoreEnv(bucket, nodeSecret),
        WAITRON_MASTER_KEY: fixture.useRecoveryPack ? undefined : nodeSecret,
        WAITRON_STATE_DIR: dirsB.state,
        WAITRON_VENUE_DIR: dirsB.venue,
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
        WAITRON_LITESTREAM_BIN: litestreamBin,
      },
      out: (line) => said.push(line),
    });
    expect(code, said.join("\n")).toBe(0);
    const tradingB = parseEnvFile(await readFile(join(dirsB.state, "trading.env"), "utf8"));
    expect(tradingB.WAITRON_NODE_ID).toBe(a.nodeId);
    expect(tradingB).not.toHaveProperty("WAITRON_TILL_SERIES_ID");

    clock.begin("pointer-b");
    // 7. B's first start: a membership document one term higher, a generation of its own, and the
    //    pointer moved, signed by the same node.
    const serverB = await startWithRetainedListeners([heldB], async () =>
      startServer(
        await loadBoxEnv(bootEnv(dirsB, portB, migrationsRoot, litestreamBin), dirsB.state),
        {},
        { stream: { ...fixture.serverSeams } },
      ),
    );
    running.add(serverB);
    const pointerB = await waitFor(
      "the pointer to move to box B's generation",
      POINTER_WAIT_MS,
      async () => {
        const read = await readPointer(store, streamId);
        return read !== null && read.pointer.body.generation !== pointerA.pointer.body.generation
          ? read
          : undefined;
      },
    );
    expect(verifyPointer(pointerB.pointer, a.publicKey)).toBe(true);
    expect(pointerB.pointer.body).toMatchObject({ streamId, nodeId: a.nodeId, term: 1 });
    expect(pointerB.pointer.body.generation.startsWith(`gen-1-${a.nodeId}-`)).toBe(true);
    // The old generation is still there: moving the pointer deletes nothing inside the window.
    expect(await keysContaining(store, `${pointerA.pointer.body.generation}/`)).not.toHaveLength(0);
    // B serves a NEW leaf, signed by the authority A had, to a client that trusts only the
    // restored ca.crt. The dead box's leaf would also verify against that authority, so the served
    // certificate is compared with both files: it must be B's re-issued one, not A's.
    const caB = await readFile(join(dirsB.state, "tls", "ca.crt"), "utf8");
    const leafB = new X509Certificate(
      await readFile(join(dirsB.state, "tls", "server.pem"), "utf8"),
    );
    expect(leafB.serialNumber).not.toBe(leafA.serialNumber);
    const served = await new Promise<string>((resolve, reject) => {
      const socket = tlsConnect(
        { host: "127.0.0.1", port: portB, ca: caB, servername: "waitron.local" },
        () => {
          const serial = socket.getPeerCertificate().serialNumber;
          socket.end();
          resolve(serial);
        },
      );
      socket.once("error", reject);
    });
    expect(served.toUpperCase()).toBe(leafB.serialNumber.toUpperCase());
    const sealedB = await openVenueDatabase(dirsB.venue);
    let seriesB: string;
    try {
      seriesB = await readStandardSeriesId(sealedB.venue, a.nodeId);
      expect(seriesB).not.toBe(a.seriesId);
      const [row] = await sealedB.venue
        .select({ sealed: nodeSealedState.sealed })
        .from(nodeSealedState)
        .where(eq(nodeSealedState.nodeId, a.nodeId));
      const leafInRow = unsealNodeState(row!.sealed, decodeMasterKeyCode(nodeSecret!)).find(
        (entry) => entry.name === "secrets/tls/server.pem",
      );
      expect(new X509Certificate(Buffer.from(leafInRow!.bytes)).serialNumber).toBe(
        leafB.serialNumber,
      );
      const ringB = loadKeyRing(
        parseEnvFile(await readFile(join(dirsB.state, "secrets.env"), "utf8")),
      );
      const signingKey = await readNodeSigningKey(sealedB.node, ringB, a.nodeId);
      expect(signingKey).not.toBeNull();
      expect(nodeSigningPublicKey(signingKey!)).toBe(a.publicKey);
      const [nodeRow] = await sealedB.venue
        .select({ publicKey: nodes.publicKey })
        .from(nodes)
        .where(eq(nodes.id, a.nodeId));
      expect(nodeRow!.publicKey).toBe(a.publicKey);
      const restoredKey = await readCurrentMasterKey(sealedB.venue);
      expect(masterKeyMatches(decodeMasterKeyCode(nodeSecret!), restoredKey!.checkValue)).toBe(
        true,
      );
    } finally {
      await sealedB.close();
    }

    clock.begin("sale-b");
    // 8. B sells on the series the restore opened, and the sale reaches B's generation.
    const saleB = await fixtureSale(dirsB.venue, {
      nodeId: tradingB.WAITRON_NODE_ID!,
      seriesId: seriesB,
      description: "Water",
      baseAmount: "2.00",
      vatRate: "10.00",
    });
    await waitFor("box B's sale to reach B's generation", UPLOAD_WAIT_MS, () =>
      saleInGeneration(pointerB.pointer.body.generation, saleB.saleId),
    );

    clock.begin("frozen-transport");
    // 8b. Sales keep their normal time with the transport frozen — against the real Litestream.
    //     A frozen transport hangs every bucket call rather than refusing it. A sale that waited on
    //     the bucket would hang with it; the bound sits far below that and far above a healthy sale. Without a
    //     `freeze` the same sales run unfrozen and unbounded, so the record count below holds.
    const idsB = {
      nodeId: tradingB.WAITRON_NODE_ID!,
      seriesId: seriesB,
    };
    const timedSale = async (i: number): Promise<{ ms: number; saleId: string }> => {
      const started = performance.now();
      const sale = await fixtureSale(dirsB.venue, {
        ...idsB,
        description: `Pan ${i}`,
        baseAmount: "1.00",
        vatRate: "10.00",
      });
      return { ms: performance.now() - started, saleId: sale.saleId };
    };
    const baseline: number[] = [];
    for (let i = 0; i < TIMED_SALES; i += 1) baseline.push((await timedSale(i)).ms);
    let lastSaleId = "";
    const freeze = fixture.freeze;
    if (freeze === undefined) {
      for (let i = 0; i < TIMED_SALES; i += 1) {
        lastSaleId = (await timedSale(TIMED_SALES + i)).saleId;
      }
    } else {
      await freeze.pause();
      try {
        // Long enough for Litestream to be part-way through calls the server will not answer.
        await delay(2_000, undefined, signal ? { signal } : {});
        const stopped: number[] = [];
        for (let i = 0; i < TIMED_SALES; i += 1) {
          const sale = await timedSale(TIMED_SALES + i);
          stopped.push(sale.ms);
          lastSaleId = sale.saleId;
        }
        expect(Math.max(...stopped)).toBeLessThan(Math.max(1_000, 5 * Math.max(...baseline)));
      } finally {
        freeze.resume();
      }
    }
    await waitFor("stage 8b's sales to reach B's generation", UPLOAD_WAIT_MS, () =>
      saleInGeneration(pointerB.pointer.body.generation, lastSaleId),
    );

    clock.end(freeze === undefined ? "skipped" : "ok");
    clock.begin("restore-compare");
    // 9. B stops cleanly; a restore of its generation holds exactly what its database holds.
    running.delete(serverB);
    await serverB.close();
    const restoredB = join(await mkdtemp(join(scratch, "restored-b-")), "venue.db");
    await restoreGeneration({
      litestreamBin,
      bucket,
      streamKey: deriveStreamKey(recoveryKey, streamId),
      streamId,
      generation: pointerB.pointer.body.generation,
      outPath: restoredB,
      ceilingMs: RESTORE_MS,
    });
    const live = tableContents(join(dirsB.venue, "venue.db"));
    expect(differingTables(live, tableContents(restoredB))).toEqual([]);
    // The comparison can see a difference: one extra table in a copy is reported, by name.
    const control = join(dirname(restoredB), "control.db");
    await copyFile(restoredB, control);
    const controlDb = new DatabaseSync(control);
    try {
      controlDb.exec("create table loop_control (x)");
    } finally {
      controlDb.close();
    }
    expect(differingTables(live, tableContents(control))).toEqual(["loop_control"]);

    // 10. A's sale is on the old installation; B's is the first record of a fresh one.
    const readB = await openVenueDatabase(dirsB.venue);
    try {
      const sifs = await readB.venue
        .select({
          id: verifactuIdentities.id,
          numeroInstalacion: verifactuIdentities.numeroInstalacion,
          revocadoEn: verifactuIdentities.revocadoEn,
        })
        .from(verifactuIdentities)
        .where(eq(verifactuIdentities.nodeId, a.nodeId))
        .orderBy(verifactuIdentities.registradoEn);
      expect(sifs).toHaveLength(2);
      const [old, fresh] = sifs;
      expect(old!.revocadoEn).not.toBeNull();
      expect(fresh!.revocadoEn).toBeNull();
      expect(fresh!.numeroInstalacion).toBe("P000042");
      expect(fresh!.numeroInstalacion).not.toBe(old!.numeroInstalacion);
      const records = await readB.venue
        .select({
          saleId: verifactuRecords.saleId,
          sifId: verifactuRecords.sifId,
          primerRegistro: verifactuRecords.primerRegistro,
        })
        .from(verifactuRecords);
      expect(records).toHaveLength(2 + 2 * TIMED_SALES); // A's, B's, and stage 8b's
      expect(records).toEqual(
        expect.arrayContaining([
          { saleId: saleA.saleId, sifId: old!.id, primerRegistro: true },
          { saleId: saleB.saleId, sifId: fresh!.id, primerRegistro: true },
        ]),
      );
    } finally {
      await readB.close();
    }

    // 11. B adds a spare (`stream-loop-spare.ts`).
    const { versitygwBin } = fixture;
    if (versitygwBin === undefined) {
      for (const phase of STREAM_LOOP_SPARE_PHASES) {
        clock.begin(phase);
        clock.end("skipped");
      }
    } else {
      // B's pair stream writes to C's own store, a bucket no rehearsal plan names.
      await exemptBucket(SPARE_STORE_BUCKET, () =>
        runLoopSpare({
          scratch,
          migrationsRoot,
          litestreamBin,
          versitygwBin,
          dirsB,
          portB,
          nodeIdB: a.nodeId,
          saleIds: [saleA.saleId, saleB.saleId, lastSaleId],
          followers: fixture.spareFollowers ?? (() => []),
          ...(fixture.serverSeams === undefined ? {} : { serverSeams: fixture.serverSeams }),
          ...(signal === undefined ? {} : { signal }),
          begin: (phase) => clock.begin(phase),
        }),
      );
    }
    clock.end("ok");
  } catch (error) {
    clock.end("failed");
    failures.push(error);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (abortClose !== undefined) failures.push(...(await abortClose));
    failures.push(...(await closeRunning()));
    for (const held of retained) {
      if (held.server.listening) await held.close().catch((error: unknown) => failures.push(error));
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "stream loop failed");
}

function cloudBox(dirs: Awaited<ReturnType<typeof boxDirs>>) {
  return provisionStreamBox({
    dirs,
    advertisedOrigin: "https://127.0.0.1",
    modulesJson: { modules: { "fiscal-none": false } },
    venue: { request: VENUE, modules: ALL_MODULES },
  });
}

export async function runCloudRestart(
  folder: string,
  litestreamBin: string,
  server: S3TestServer,
  immediate: boolean | "offline",
) {
  const dirs = await boxDirs(folder, "cloud");
  const { nodeId, seriesId, streamId, publicKey } = await cloudBox(dirs);
  const ring = loadKeyRing(parseEnvFile(await readFile(join(dirs.state, "secrets.env"), "utf8")));
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = server;
  const local = { endpoint, region, bucket, prefix: "loop/", accessKeyId, secretAccessKey };
  const store = createS3ObjectStore(local);
  let denied = 0;
  let offline = false;
  let grants = 0;
  const common = {
    litestreamBin,
    streamId,
    streamKey: Buffer.alloc(32, 7).toString("base64"),
    bucket: {
      ...local,
      accessKeyId: "",
      secretAccessKey: "",
      credentials: async () => {
        if (offline) {
          denied++;
          throw new Error("Cloud unavailable");
        }
        grants++;
        // versitygw refuses synthetic session tokens. The loopback client tests the token header.
        return {
          accessKeyId,
          secretAccessKey,
          sessionToken: "",
          expiration: new Date(Date.now() + (immediate ? 240000 : 2000)),
        };
      },
    },
  };
  let generation = "";
  let saleId = "";
  const confirmed = async () => (await newestUpload(store, generation, {}))?.getTime();
  const restoredSale = async () => {
    const outPath = join(await mkdtemp(join(folder, "probe-")), "venue.db");
    await restoreGeneration({ ...common, generation, outPath, ceilingMs: RESTORE_MS });
    const copy = new DatabaseSync(outPath);
    try {
      return copy.prepare("select id from sales where id=?").get(saleId);
    } finally {
      copy.close();
    }
  };
  let original: number | undefined;
  let lastReported: string | undefined;
  const phases = immediate === "offline" ? ["first", "offline", "resume"] : ["first", "sale"];
  for (const phase of phases) {
    offline = phase === "offline";
    if (phase === "resume") {
      expect(await confirmed()).toBe(original);
      expect(await restoredSale()).toBeUndefined();
    }
    const db = await openVenueDatabase(dirs.venue);
    try {
      const key = await readNodeSigningKey(db.node, ring, nodeId);
      let elapsed = 0;
      const writer = new StreamSupervisor({
        ...common,
        cloud: true,
        nodeId,
        term: 0,
        sign: async (message) => signBytes(message, key!),
        recovery: { signerPublicKey: publicKey, keyNumber: 1, masterKeyId: "0123456789abcdef" },
        venueDbPath: join(dirs.venue, VENUE_FILE),
        configDir: join(dirs.state, "stream"),
        store,
        ...((offline || phase === "resume") && {
          monotonic: () => performance.now() + elapsed,
          sleep: (ms: number, signal: AbortSignal) =>
            abortableSleep(ms === TICK_MS ? 100 : ms, signal),
        }),
        sentPointers: new SentPointers(),
        onCommit: (listener) => db.venue.onCommit(listener),
        foldBack: () => db.venue.checkpointTruncate(),
        walBytes: async () => 0,
        walLimitBytes: 1e8,
        now: () => new Date(),
        log: console.log,
      });
      try {
        const atStart = grants;
        await writer.start();
        await vi.waitFor(() => expect(writer.status().state).toBe("streaming"), { timeout: 20000 });
        if (phase === "first") {
          generation = writer.status().generation!;
          continue;
        }
        expect(writer.status().generation).toBe(generation);
        if (phase === "resume") {
          // Repacking old transactions can advance the generation time without the sale.
          await waitUntil(
            "the offline sale in a fresh Cloud backup",
            20000,
            async () => {
              const upload = await newestUpload(store, generation, { level: 0 });
              if (upload === null || upload.getTime() <= original!) return undefined;
              return restoredSale();
            },
            undefined,
            POLL_MS,
          );
          elapsed = 10 * TICK_MS;
          await vi.waitFor(
            () =>
              expect(Date.parse(writer.status().lastConfirmedUploadAt!)).toBeGreaterThan(original!),
            { timeout: 20000 },
          );
          continue;
        }
        const level = join(folder, "s3", "data", bucket, "loop", generation, "0000");
        const files = async () => (await readdir(level)).filter((f) => f.endsWith(".ltx")).sort();
        const before = await files();
        const issued = grants;
        if (offline) {
          await vi.waitFor(() => expect(denied).toBeGreaterThan(0), { timeout: 20000 });
          // A short restart reports level zero. Restore also sees later compactions of the same sale.
          lastReported = (await newestUpload(store, generation, { level: 0 }))?.toISOString();
          expect(lastReported).toBeDefined();
          original = await confirmed();
          expect(original).toBeDefined();
          await delay(1100);
        } else {
          await delay(2100);
          expect(grants).toBeGreaterThan(atStart);
        }
        saleId = (
          await recordFixtureSale(db.venue, {
            nodeId,
            seriesId,
            description: "Coffee",
            baseAmount: "1.50",
            vatRate: "10.00",
          })
        ).saleId;
        if (offline) {
          await vi.waitFor(() => expect(writer.status().lastConfirmedUploadAt).toBe(lastReported), {
            timeout: 20000,
          });
        }
        if (immediate) continue;
        await vi.waitFor(
          async () => expect((await files()).length).toBeGreaterThan(before.length),
          { timeout: 20000 },
        );
        expect(grants).toBeGreaterThan(issued);
        const size = async (file: string) => (await stat(join(level, file))).size;
        const full = await size(before[0]!);
        for (const file of (await files()).slice(1))
          expect(await size(file)).toBeLessThan(full / 2);
      } finally {
        await writer.stop();
      }
    } finally {
      await db.close({ keepVenueWal: true });
    }
  }
  const outPath = join(folder, "restored.db");
  const before = grants;
  await restoreGeneration({ ...common, generation, outPath, ceilingMs: 30000 });
  if (!immediate) expect(grants - before).toBeGreaterThan(2);
  const copy = new DatabaseSync(outPath);
  try {
    expect(copy.prepare("pragma integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(copy.prepare("select id from sales where id=?").get(saleId)).toEqual({ id: saleId });
  } finally {
    copy.close();
  }
}

export async function runLiveReplacement(
  folder: string,
  litestreamBin: string,
  server: S3TestServer,
) {
  const a = await boxDirs(folder, "source");
  const b = await boxDirs(folder, "replacement");
  const box = await cloudBox(a);
  const { streamId, nodeSecret, publicKey } = box;
  const held = heldBackupKey(
    decodeMasterKeyCode(nodeSecret),
    2,
    new Date().toISOString().slice(0, 10),
  );
  await writeBackupKey(a.state, held);
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = server;
  const local = { endpoint, region, bucket, accessKeyId, secretAccessKey, prefix: "live/" };
  const store = createS3ObjectStore(local);
  const streamKey = deriveStreamKey(held.key, streamId);
  const now = () => new Date();
  const log = console.log;
  const publish = async (dirs: typeof a, previous?: string) => {
    const db = await openVenueDatabase(dirs.venue);
    try {
      const env = await loadBoxEnv({}, dirs.state);
      expect(env.WAITRON_BACKUP_RECOVERY_KEY).toBe(held.key);
      const key = await readNodeSigningKey(db.node, loadKeyRing(env), box.nodeId);
      if (!previous)
        await withTransaction(db.venue, (tx) =>
          saveVenueFields(tx, { cloudVenueId: streamId }, null),
        );
      else
        expect(await db.venue.select({ id: sales.id, total: sales.total }).from(sales)).toEqual([
          { id: previous, total: 700 },
        ]);
      const seriesId = await readStandardSeriesId(db.venue, box.nodeId);
      const sale = await recordFixtureSale(db.venue, {
        nodeId: box.nodeId,
        seriesId,
        description: "Coffee",
        baseAmount: previous ? "2.00" : "6.36",
        vatRate: "10.00",
      });
      if (previous) log("first sale ms", performance.now() - started);
      expect(
        await createSealedStateRefresher({
          db: db.venue,
          node: db.node,
          nodeId: box.nodeId,
          stateDir: dirs.state,
          venueDir: dirs.venue,
          modules: ALL_MODULES,
          resolvers: {},
          environment: "preproduction",
          now,
          log,
          readSealingKey: () => readSealingKeyFrom(db.venue, dirs.state, {}),
          status: { failedSince: null, errorCode: null },
        }).refresh(),
      ).toBe("sealed");
      const writer = new StreamSupervisor({
        litestreamBin,
        streamId,
        streamKey: deriveStreamKey(env.WAITRON_BACKUP_RECOVERY_KEY!, streamId),
        bucket: local,
        cloud: true,
        nodeId: box.nodeId,
        term: previous ? 1 : 0,
        sign: async (message) => signBytes(message, key!),
        recovery: { signerPublicKey: publicKey, keyNumber: 2, masterKeyId: held.masterKeyId },
        venueDbPath: join(dirs.venue, VENUE_FILE),
        configDir: join(dirs.state, "stream"),
        store,
        sentPointers: new SentPointers(),
        onCommit: (listener) => db.venue.onCommit(listener),
        foldBack: () => db.venue.checkpointTruncate(),
        walBytes: async () => 0,
        walLimitBytes: 1e9,
        now,
        log,
      });
      try {
        await writer.start();
        await vi.waitFor(() => expect(writer.status().state).toBe("streaming"), { timeout: 60000 });
      } finally {
        await writer.stop();
      }
      return sale.saleId;
    } finally {
      await db.close();
    }
  };
  const padding = new DatabaseSync(join(a.venue, VENUE_FILE));
  try {
    padding.exec(
      "create table padding(data blob); with recursive n(i) as (values(1) union all select i+1 from n where i<513) insert into padding select zeroblob(1048576) from n",
    );
  } finally {
    padding.close();
  }
  const last = await publish(a);
  const { pointer } = (await readPointer(store, streamId))!;
  const newest = (await newestUpload(store, pointer.body.generation, {}))!;
  const recoverableAt = newest.toISOString();
  const pointId = createHash("sha256")
    .update(pointer.signature)
    .update(recoverableAt)
    .digest("hex");
  const state = liveState(streamId, box.nodeId, pointId, recoverableAt);
  const { requestId } = state;
  const grants: number[] = [];
  const credentials = async () => {
    grants.push(Date.now());
    if (grants.length === 2) await delay(2100);
    const expiration = new Date(Date.now() + 2000);
    return { accessKeyId, secretAccessKey, sessionToken: "", expiration };
  };
  const roots = { stateDir: b.state, venueDir: b.venue, migrationsRoot: null };
  const service = createSetupRecoveryPreparation({
    ...roots,
    modules: ALL_MODULES,
    coordinator: createFirstSetupCoordinator(),
    stagingDir: join(b.state, "scratch/restore"),
    bucket: { litestreamBin, now, log, openStore: () => store },
    cloudRecovery: {
      preview: async () => {
        throw new Error("unexpected snapshot");
      },
      readLive: async (_id, use, purpose) => {
        const run = () =>
          use({
            environment: "copy",
            requestId,
            until: Date.now() + 600000,
            bucket: { ...local, accessKeyId: "", secretAccessKey: "", credentials },
            cloud: {
              streamId,
              sourceNodeId: box.nodeId,
              pointerSignerPublicKey: publicKey,
              sourceDigest: pointId,
              recoverableAt,
              issuedAt: newest.getTime() + 660000,
            },
          });
        return purpose ? stageCloudRecovery(b.state, state, run) : run();
      },
    },
  });
  const spy = vi
    .spyOn(verification, "currentBackupVerificationTarget")
    .mockImplementation(recoveryVerificationTarget);
  const started = performance.now();
  try {
    await service.previewLive(pointId, nodeSecret);
    expect(grants.at(-1)! - grants[0]!).toBeGreaterThan(2000);
    await service.stageLive({ pointId, masterKey: nodeSecret, oldBoxGone: true });
    expect((await stat(join(b.state, "flows/restore/venue.db"))).size).toBeGreaterThan(
      512 * 1024 * 1024,
    );
    const paths = await writeAllocationInput(
      folder,
      allocationFixture({
        node: { nodeId: nodeId(box.nodeId) },
        taxpayerNif: VENUE.taxId,
        identity: "P000042",
        recoveryKey: true,
        bases: SERIES_BASES,
      }),
      "restore",
    );
    const modules = ALL_MODULES.map((m) =>
      m.name !== "fiscal-verifactu"
        ? m
        : {
            ...m,
            operations: createPaperAllocationPreparation({
              custodianPath: paths.custodianFile,
              confirmationPath: paths.confirmationFile,
              confirmedFingerprint: paths.custodianFingerprint,
            }),
          },
    );
    await runStagedRestore({
      ...roots,
      log,
      withModuleOperations: createRecoveryRestoreRunner(
        modules,
        await readRecoveryOperationFile(paths.WAITRON_RECOVERY_OPERATION_FILE),
        nodeSecret,
      ),
    });
    const first = await publish(b, last);
    const generation = (await readPointer(store, streamId))!.pointer.body.generation;
    expect(generation).not.toBe(pointer.body.generation);
    const outPath = join(folder, "after.db");
    const source = { litestreamBin, streamKey, streamId, bucket: local };
    await restoreGeneration({ ...source, generation, outPath });
    const copy = new DatabaseSync(outPath);
    try {
      expect(copy.prepare("select id from sales where id=?").get(first)).toEqual({ id: first });
      log("recovered", last, "uploaded", first, "grants", grants.length);
    } finally {
      copy.close();
    }
  } finally {
    spy.mockRestore();
    await service.clearStaged();
  }
}
