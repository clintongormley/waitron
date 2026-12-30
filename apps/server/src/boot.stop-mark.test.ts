import * as replacement from "./cloud-replacement.js";
import * as secrets from "./box-secrets.js";
import { startupSources, verifiedCloudReplacement } from "./cloud-startup.js";
import { TEST_PRODUCER } from "./testing/test-producer.js";
import * as cloudClient from "./cloud-client.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { chromium } from "playwright";
import { loadKeyRing, writePairLinkTx } from "@waitron/credentials";
import {
  enqueueMail,
  saveCloudVenueId,
  readNodeMembership,
  incidents,
  outgoingMail,
  persons,
  readMail,
  withNodeTransaction,
  withTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { buildNextMembershipDocument, endorseKey, generateNodeKeyPair } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { pointerKey, signPointer } from "@waitron/stream";
import { SwitchableStore } from "@waitron/stream/testing/switchable-store.js";
import { box } from "@waitron/node-db";
import { eq, sql } from "drizzle-orm";
import * as fs from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, truncate, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { mintMtlsMaterial } from "@waitron/server-kit/testing/mtls.js";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import type { Hono } from "hono";
import { expect, it, onTestFinished, vi, type MockInstance } from "vitest";
import * as shutdownDuties from "./admin-shutdown-duties.js";
import { writeArchiveSettings } from "./archive-settings.js";
import { BackupSupervisor } from "./backup-supervisor.js";
import * as atomic from "./fs-atomic.js";
import { startServer as bootServer } from "./boot.js";
import {
  SHUTDOWN_PAUSED_EMAIL_WORDS,
  SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS,
} from "./i18n/box-emails.js";
import { boxHostnameFor } from "./box-name.js";
import * as boxEmail from "./box-alert-email.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import * as stopAlert from "./stop-alert.js";
import { readPreviousStop } from "./stop-mark.js";
import { readStreamSettings, writeStreamSettings } from "./stream-host.js";
import { httpsVia, startFakeSmtp } from "./testing/boot-harness.js";
import {
  copyMigrationsRoot,
  tradingBootEnv,
  TRADING_BOOT_KEY_ENV,
} from "./testing/boot-trading-fixture.js";
import { fakeMdnsSocket } from "./testing/fake-mdns-socket.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { holdRecoveryKey } from "./testing/recovery-key.js";
import {
  ephemeralServerFixture,
  untilBoxAnswers,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import {
  retainHttpListener,
  startWithRetainedListeners,
} from "./testing/retained-http-listener.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, createReadStream: vi.fn(fs.createReadStream) };
});

const { startServer, startConfiguredServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const heartbeatAt = "2026-10-22T09:31:00.000Z";

it.each([
  ["drains the scheduled backup and writes only the restart mark if stopped mid-check", "restart"],
  ["checks the saved backup before pausing for an unconfirmed direct bucket", "streaming"],
  [
    "refuses checked shutdown with both a joined spare and direct bucket settings",
    "paired-streaming",
  ],
  ["refuses checked shutdown when saved backups are disabled", "disabled"],
  ["refuses checked shutdown without a destination or backup key", "no-key"],
  ["records and emails a failed final backup while sales stay paused", "failed"],
  ["emails one stalled upload alert across Keep waiting and a later failure", "stalled"],
  ["multi-destination shutdown offers a saved folder and bucket", "multiple"],
  ["skips appliance power-off after a stop signal during the hold write", "stop-during-hold"],
] as const)("%s", async (_description, scenario) => {
  const { cfg } = await setupVenue(suite.db);
  const checksPowerOff = scenario === "multiple" || scenario === "stop-during-hold";
  const writeDurable = atomic.writeFileDurable;
  const writeMark = checksPowerOff ? vi.spyOn(atomic, "writeFileDurable") : null;
  const { token } = await openManagementSession(suite.db, "admin");
  const { token: staleToken } = await openManagementSession(suite.db, "admin");
  let pairedShutdown: MockInstance<typeof shutdownDuties.adminShutdownDuties> | undefined;
  if (scenario === "paired-streaming") {
    const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
    const spareNodeId = "00000000-0000-4000-8000-000000000034";
    const spare = generateNodeKeyPair();
    await establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring }, cfg.nodeId);
    const key = await readNodeIdentityKey(suite.node, ring, cfg.nodeId);
    await writeNodeMembership(
      suite.db,
      buildNextMembershipDocument({
        heldDocument: null,
        nodes: [
          { nodeId: cfg.nodeId, contactUrl: "https://main.example", standing: "serving-primary" },
          {
            nodeId: spareNodeId,
            contactUrl: "https://spare.example",
            standing: "serving-secondary",
          },
        ],
        signerNodeId: cfg.nodeId,
        signerPrivateKey: key,
        endorsements: [endorseKey(spareNodeId, spare.publicKey, cfg.nodeId, key)],
      }),
    );
    await withNodeTransaction(suite.node, (tx) =>
      writePairLinkTx(tx, ring, cfg.nodeId, {
        role: "streams",
        state: "streaming",
        peerNodeId: spareNodeId,
        peerPublicKey: spare.publicKey,
        storeUrl: "https://spare.example:7443",
        venueId: "00000000-0000-4000-8000-000000000035",
        accessKeyId: "pair-access",
        secretAccessKey: "pair-secret",
      }),
    );
    const buildShutdown = shutdownDuties.adminShutdownDuties;
    pairedShutdown = vi
      .spyOn(shutdownDuties, "adminShutdownDuties")
      .mockImplementationOnce((deps) =>
        buildShutdown({
          ...deps,
          readSpare: async () => ({
            peerNodeId: spareNodeId,
            state: "following",
            generation: `gen-0-${cfg.nodeId}-20261022T093100Z`,
            appliedTXID: "0000000000000001",
            uploadedTXID: "0000000000000001",
            lagMs: 0,
            lastAppliedAt: heartbeatAt,
            clockAt: heartbeatAt,
          }),
        }),
      );
    onTestFinished(() => pairedShutdown?.mockRestore());
  }
  let releaseScheduled!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseScheduled = resolve;
  });
  let enterScheduled!: () => void;
  const scheduled = new Promise<void>((resolve) => {
    enterScheduled = resolve;
  });
  const scheduledBackup = vi
    .spyOn(BackupSupervisor.prototype, "pass")
    .mockImplementation(async (_now, signal) => {
      signal.throwIfAborted();
      signal.addEventListener("abort", releaseScheduled, { once: true });
      try {
        enterScheduled();
        await held;
        return { nextDueAt: null };
      } finally {
        signal.removeEventListener("abort", releaseScheduled);
      }
    });
  let failedChecks = 0;
  let reachedCheck!: () => void;
  const checking = new Promise<void>((resolve) => {
    reachedCheck = resolve;
  });
  let finishCheck!: () => void;
  const checkFinished = new Promise<void>((resolve) => {
    finishCheck = resolve;
  });
  const checkedBackup = vi
    .spyOn(BackupSupervisor.prototype, "runForShutdown")
    .mockImplementation(async (signal, _migrations, onUploadTimeout, onFailedDestination) => {
      signal.throwIfAborted();
      if (scenario === "stalled") {
        reachedCheck();
        await onUploadTimeout?.(signal);
        throw new AppError("backup.destination_timed_out", { timeoutMs: 1_000 });
      }
      if (scenario === "failed") {
        reachedCheck();
        if (++failedChecks === 1) {
          onFailedDestination?.(join(stateDir, "copies"));
          throw new AppError("backup.archive_invalid", { reason: "read_back_mismatch" });
        }
        throw new AppError("backup.destination_timed_out", { timeoutMs: 1_000 });
      }
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
        reachedCheck();
        if (checksPowerOff || scenario === "streaming") void checkFinished.then(resolve);
      });
    });
  const smtp = scenario === "failed" || scenario === "stalled" ? await startFakeSmtp() : null;
  const incident =
    scenario === "stalled" ? "start.shutdown_upload_stalled" : "start.shutdown_paused";
  const pauseParams = scenario === "stalled" ? {} : { errorCode: "backup.archive_invalid" };
  const ordinaryMailDue = new Date(Date.now() + 30_000);
  if (smtp) vi.useFakeTimers({ toFake: ["Date"] });
  const socket = new TLSSocket(new Socket());
  let app!: Hono;
  let started!: Awaited<ReturnType<typeof startServer>>;
  let stateDir!: string;
  const markAtPowerOff = vi.fn(async () => {
    expect((await stat(join(stateDir, "admin-shutdown.json"))).isFile()).toBe(true);
    return { available: false, reason: "refused", refusal: "host_failed" } as const;
  });
  try {
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-restart-during-shutdown-",
        start: async (env) => {
          stateDir = env.WAITRON_STATE_DIR;
          const dir = join(stateDir, "copies");
          await mkdir(dir);
          if (scenario !== "no-key") await holdRecoveryKey(stateDir);
          const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
          await withTransaction(suite.db, async (tx) => {
            await setFreshManagementSignIn(tx, token);
            if (scenario !== "no-key")
              await writeArchiveSettings(
                tx,
                ring,
                {
                  enabled: scenario !== "disabled",
                  destinations: [
                    { kind: "local-fs", id: "folder", dir },
                    ...(scenario === "multiple"
                      ? [
                          {
                            kind: "s3" as const,
                            id: "bucket",
                            bucket: {
                              endpoint: "https://127.0.0.1:1",
                              region: "eu-west-1",
                              bucket: "copies",
                              prefix: "",
                              accessKeyId: "test",
                              secretAccessKey: "test-secret",
                            },
                          },
                        ]
                      : []),
                  ],
                  schedule: { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 30 } },
                  retention: { count: 7, days: 30 },
                  destinationTimeoutMs: 15 * 60 * 1000,
                },
                null,
              );
            if (smtp) {
              await saveSmtpForTest(tx, ring, {
                url: `smtp://127.0.0.1:${smtp.port}`,
                from: "notices@example.test",
              });
              const [owner] = await tx
                .select({ id: persons.id })
                .from(persons)
                .where(eq(persons.email, "owner@example.test"));
              await enqueueMail(tx, {
                kind: "security_change",
                dedupeKey: "ordinary-during-shutdown",
                personId: owner!.id,
                params: { change: "password_changed" },
                nextAttemptAt: ordinaryMailDue,
                notAfter: new Date(ordinaryMailDue.getTime() + 60_000),
              });
            }
            if (scenario === "streaming" || scenario === "paired-streaming")
              await writeStreamSettings(
                tx,
                ring,
                {
                  region: "eu-west-1",
                  bucket: "copies",
                  prefix: "",
                  accessKeyId: "test",
                  secretAccessKey: "test-secret",
                },
                null,
              );
          });
          started = await startServer(env, env, {
            boxHost: {
              ...synchronisedBoxHost(),
              ...(checksPowerOff ? { powerOff: markAtPowerOff } : {}),
            },
            ...(scenario === "paired-streaming"
              ? {
                  peerCheck: async () => ({
                    result: "proceed" as const,
                    successorNodeId: null,
                    hasCountedPeer: true as const,
                  }),
                }
              : {}),
            stream: { store: new SwitchableStore(() => new Date()) },
            observeApp: (observed) => {
              app = observed;
            },
          });
          return started;
        },
        httpPort,
      },
      async (base) => {
        if (scenario !== "disabled" && scenario !== "no-key") await scheduled;
        if (scenario === "paired-streaming") expect(pairedShutdown).toHaveBeenCalledOnce();
        const begin = (session: string) =>
          app.request(
            "https://box.example/api/box/shutdown",
            {
              method: "POST",
              headers: { cookie: `waitron_management_session=${session}` },
            },
            { incoming: { socket } },
          );
        const refused = await begin(staleToken);
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({
          error: { code: "management_session.proof_required" },
        });
        const health = () =>
          app.request("/api/box/health", {
            headers: { cookie: `waitron_management_session=${token}` },
          });
        if (scenario === "multiple") {
          const view = await health();
          expect(view.status).toBe(200);
          expect(await view.json()).toMatchObject({ shutdown: { available: true, phase: "idle" } });
        }
        const response = await begin(token);
        if (scenario === "disabled" || scenario === "no-key" || scenario === "paired-streaming") {
          releaseScheduled();
          expect(response.status).toBe(409);
          expect(await response.json()).toMatchObject({
            error: { code: "box.shutdown_unavailable" },
          });
          const view = await app.request("/api/box/health", {
            headers: { cookie: `waitron_management_session=${token}` },
          });
          expect(await view.json()).toMatchObject({
            shutdown: { available: false, phase: "idle" },
          });
          return;
        }
        expect(await response.json()).toEqual({ phase: "checking" });
        expect(response.status).toBe(202);
        const view = await app.request("/api/box/status", {
          headers: { cookie: `waitron_management_session=${token}` },
        });
        const enteredCheckEarly = checkedBackup.mock.calls.length !== 0;
        if (smtp) vi.setSystemTime(ordinaryMailDue.getTime() + 1_000);
        releaseScheduled();
        expect(view.status).toBe(200);
        expect(enteredCheckEarly).toBe(false);
        await checking;
        if (scenario === "streaming") {
          finishCheck();
          await untilBoxAnswers(async () => {
            expect(await (await health()).json()).toMatchObject({
              shutdown: {
                directBucket: true,
                phase: "paused",
                errorCode: "box.shutdown_bucket_unchecked",
              },
            });
          });
          await expect(stat(join(stateDir, "admin-shutdown.json"))).rejects.toHaveProperty(
            "code",
            "ENOENT",
          );
          return;
        }
        if (writeMark !== null) {
          const mark = join(stateDir, "admin-shutdown.json");
          const wroteMark = () => writeMark.mock.calls.some(([file]) => file === mark);
          expect(wroteMark()).toBe(false);
          if (scenario === "stop-during-hold") {
            const holdSaved = new Promise<void>((resolve, reject) => {
              writeMark.mockImplementation(async (...args) => {
                if (args[0] !== mark) return writeDurable(...args);
                const saving = started.markRestart!().then(() => writeDurable(...args));
                void saving.then(resolve, reject);
                return saving;
              });
            });
            finishCheck();
            await vi.waitFor(() => holdSaved, { timeout: 10_000 });
            await untilBoxAnswers(async () =>
              expect((await (await health()).json()).shutdown.phase).toBe("ready"),
            );
            await started.close();
            expect((await stat(mark)).isFile()).toBe(true);
            expect((await stat(join(stateDir, "stop-mark.json"))).isFile()).toBe(true);
            expect(markAtPowerOff).not.toHaveBeenCalled();
            return;
          }
          finishCheck();
          await untilBoxAnswers(async () => {
            expect(await (await health()).json()).toMatchObject({
              shutdown: { phase: "ready", powerOff: "unconfirmed" },
            });
          });
          expect(wroteMark()).toBe(true);
          expect(markAtPowerOff).toHaveBeenCalledOnce();
          await expect(markAtPowerOff.mock.results[0]?.value).resolves.toHaveProperty(
            "refusal",
            "host_failed",
          );
          expect(await (await fetch(`${base}/api/node`)).json()).toMatchObject({
            acceptingSales: false,
          });
          await started.markRestart!();
          await started.close();
          expect((await stat(mark)).isFile()).toBe(true);
          await expect(stat(join(stateDir, "stop-mark.json"))).rejects.toHaveProperty(
            "code",
            "ENOENT",
          );
          return;
        }
        if (smtp) {
          if (scenario === "stalled")
            expect(await (await health()).json()).toMatchObject({ shutdown: { phase: "stalled" } });
          else
            await untilBoxAnswers(async () =>
              expect((await (await health()).json()).shutdown).toMatchObject({
                phase: "paused",
                errorCode: "backup.archive_invalid",
                failedDestination: join(stateDir, "copies"),
              }),
            );
          const rows = () =>
            suite.db
              .select({ params: incidents.params })
              .from(incidents)
              .where(eq(incidents.code, incident));
          await vi.waitFor(async () => {
            expect(await rows()).toEqual([{ params: pauseParams }]);
          });
          const shutdownNotices = () =>
            suite.db
              .select({ id: outgoingMail.id })
              .from(outgoingMail)
              .innerJoin(incidents, eq(outgoingMail.subjectId, incidents.id))
              .where(eq(incidents.code, incident))
              .orderBy(outgoingMail.seq);
          await vi.waitFor(async () => expect(await shutdownNotices()).not.toHaveLength(0));
          const firstNotices = await shutdownNotices();
          await vi.waitFor(() => expect(smtp.messages).toHaveLength(firstNotices.length), {
            timeout: 10_000,
          });
          const message = smtp.messages
            .find((mail) => mail.includes("To: owner@example.test"))!
            .replace(/=\r?\n/g, "");
          expect(message).toContain("To: owner@example.test");
          const words =
            scenario === "stalled"
              ? SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS
              : SHUTDOWN_PAUSED_EMAIL_WORDS;
          expect(message).toContain(words.es.text.split(" ").slice(-5).join(" "));
          expect((await readMail(suite.db, "ordinary-during-shutdown"))?.status).toBe("pending");
          const retry = await app.request(
            "https://box.example/api/box/shutdown",
            {
              method: "PATCH",
              headers: {
                cookie: `waitron_management_session=${token}`,
                "content-type": "application/json",
              },
              body: JSON.stringify({ decision: scenario === "stalled" ? "keep-waiting" : "retry" }),
            },
            { incoming: { socket } },
          );
          expect(retry.status).toBe(202);
          await untilBoxAnswers(async () => {
            const health = await app.request("/api/box/health", {
              headers: { cookie: `waitron_management_session=${token}` },
            });
            const body = await health.json();
            expect(body).toMatchObject({
              shutdown: { phase: "paused", errorCode: "backup.destination_timed_out" },
            });
            expect(body.shutdown).not.toHaveProperty("failedDestination");
          });
          expect(await rows()).toEqual([{ params: pauseParams }]);
          if (scenario === "stalled")
            expect(
              await suite.db
                .select()
                .from(incidents)
                .where(eq(incidents.code, "start.shutdown_paused")),
            ).toEqual([]);
          expect(await shutdownNotices()).toEqual(firstNotices);
          expect(smtp.messages).toHaveLength(firstNotices.length);
          const trading = await fetch(`${base}/api/node`);
          expect(await trading.json()).toMatchObject({ acceptingSales: false });
          await expect(stat(join(stateDir, "admin-shutdown.json"))).rejects.toHaveProperty(
            "code",
            "ENOENT",
          );
          return;
        }
        await started.markRestart!();
        await started.close();
        expect(await readFile(join(stateDir, "stop-mark.json"), "utf8")).toBe(
          '{"version":1,"mark":"restart"}',
        );
        await expect(stat(join(stateDir, "admin-shutdown.json"))).rejects.toHaveProperty(
          "code",
          "ENOENT",
        );
      },
    );
  } finally {
    writeMark?.mockRestore();
    scheduledBackup.mockRestore();
    checkedBackup.mockRestore();
    socket.destroy();
    if (smtp) vi.useRealTimers();
    await smtp?.close();
  }
});

async function configureStartupBucket() {
  const { cfg } = await setupVenue(suite.db);
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const identity = { ownerDb: suite.db, node: suite.node, ring };
  await establishNodeIdentity(identity, cfg.nodeId);
  await seedTermZeroMembership({ ...identity, db: suite.db }, cfg.nodeId, "https://old.example");
  await withTransaction(suite.db, (tx) =>
    writeStreamSettings(
      tx,
      ring,
      {
        region: "eu-west-1",
        bucket: "copies",
        prefix: "",
        accessKeyId: "test",
        secretAccessKey: "test-secret",
      },
      null,
    ),
  );
  const key = await readNodeIdentityKey(suite.node, ring, cfg.nodeId);
  const { streamId } = (await readStreamSettings(suite.db, ring))!;
  return { cfg, key, streamId, ring };
}

it("holds the next start only after a complete shutdown download and confirmation on HTTPS", async () => {
  const { cfg } = await setupVenue(suite.db);
  const { token } = await openManagementSession(suite.db, "admin");
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-shutdown-download-"));
  const { caPem, serverCertPem, serverKeyPem } = mintMtlsMaterial();
  const agent = httpsVia(caPem);
  const name = "checked-backup.backup.enc";
  const bytes = 16 * 1024 * 1024;
  const path = join(scratch, name);
  const mark = join(scratch, "admin-shutdown.json");
  const migrations = join(scratch, "migrations");
  const pem = join(scratch, "server.pem");
  const env = {
    ...tradingBootEnv(suite.db, scratch, cfg.nodeId, migrations),
    WAITRON_HTTP_HOST: "127.0.0.1",
    WAITRON_TLS_CERT_FILE: pem,
    WAITRON_TLS_KEY_FILE: pem,
  };
  const headers = { cookie: `waitron_management_session=${token}` };
  const capture = vi.spyOn(BackupSupervisor.prototype, "runForShutdownDownload");
  const readers = vi.mocked(fs.createReadStream);
  readers.mockClear();
  capture.mockResolvedValue({ name, path, bytes, remove: () => rm(path, { force: true }) });
  const start = async () => {
    const held = await retainHttpListener();
    const server = await startWithRetainedListeners([held], () =>
      startConfiguredServer({ ...env, WAITRON_HTTP_PORT: String(held.port) }, env, {
        boxHost: synchronisedBoxHost(),
      }),
    );
    return { server, origin: `https://127.0.0.1:${held.port}` };
  };
  let box: Awaited<ReturnType<typeof start>> | undefined;
  try {
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, token));
    await copyMigrationsRoot(migrations);
    await holdRecoveryKey(scratch);
    await writeFile(pem, serverCertPem + serverKeyPem);
    await writeFile(path, "Checked archive");
    await truncate(path, bytes);
    box = await start();
    const { origin } = box;
    const target = `${origin}/api/box/shutdown`;
    const download = `${target}/download/${name}`;
    const confirm = () =>
      fetch(target, {
        ...agent.via,
        method: "PATCH",
        headers: { ...headers, origin, "content-type": "application/json" },
        body: JSON.stringify({ decision: "backup-saved", name }),
      });
    const view = async () =>
      (await fetch(`${origin}/api/box/health`, { ...agent.via, headers })).json();
    const started = await fetch(target, {
      ...agent.via,
      method: "POST",
      headers: { ...headers, origin },
    });
    expect(started.status).toBe(202);
    expect(await started.json()).toEqual({ phase: "checking" });
    await untilBoxAnswers(async () =>
      expect(await view()).toMatchObject({
        shutdown: { phase: "download", delivered: false },
      }),
    );
    await new Promise<void>((resolve, reject) => {
      const request = httpsRequest(download, { headers, ca: caPem, agent: false }, (response) => {
        response.once("data", () => {
          request.destroy();
          resolve();
        });
      });
      request.once("error", reject);
      request.end();
    });
    const interruptedReader = readers.mock.calls.findIndex(([source]) => source === path);
    expect(interruptedReader).toBeGreaterThanOrEqual(0);
    await vi.waitFor(() =>
      expect(readers.mock.results[interruptedReader]?.value.closed).toBe(true),
    );
    expect(await view()).toMatchObject({ shutdown: { phase: "download", delivered: false } });
    const incomplete = await confirm();
    expect(incomplete.status).toBe(409);
    expect(await incomplete.json()).toMatchObject({ error: { code: "box.shutdown_in_progress" } });
    await expect(stat(mark)).rejects.toHaveProperty("code", "ENOENT");
    await untilBoxAnswers(async () => {
      const response = await fetch(download, { ...agent.via, headers });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toBe(`attachment; filename="${name}"`);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect((await response.arrayBuffer()).byteLength).toBe(bytes);
    });
    await untilBoxAnswers(async () =>
      expect(await view()).toMatchObject({
        shutdown: { phase: "download", delivered: true },
      }),
    );
    const saved = await confirm();
    expect(saved.status).toBe(202);
    await saved.json();
    await untilBoxAnswers(async () =>
      expect(await view()).toMatchObject({ shutdown: { phase: "ready" } }),
    );
    expect(await readFile(mark, "utf8")).toBe('{"version":1}');
    await expect(stat(path)).rejects.toHaveProperty("code", "ENOENT");
    await box.server.close();
    box = await start();
    const held = await fetch(`${box.origin}/api/node`, agent.via);
    expect(await held.json()).toMatchObject({ acceptingSales: false });
  } finally {
    await box?.server.close();
    await agent.close();
    capture.mockRestore();
    await rm(scratch, { recursive: true, force: true });
  }
}, 60_000);

it.each([false, true])("keeps the shutdown hold across starts (paired: %s)", async (paired) => {
  const { cfg } = await setupVenue(suite.db);
  const confirmedBySpare = vi.fn(async () => ({
    result: "proceed" as const,
    successorNodeId: null,
    hasCountedPeer: true as const,
  }));
  if (paired) {
    const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
    await establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring }, cfg.nodeId);
    await writeNodeMembership(
      suite.db,
      buildNextMembershipDocument({
        heldDocument: null,
        nodes: [
          { nodeId: cfg.nodeId, contactUrl: "https://main.example", standing: "serving-primary" },
          {
            nodeId: "00000000-0000-4000-8000-000000000034",
            contactUrl: "https://spare.example",
            standing: "serving-secondary",
          },
        ],
        signerNodeId: cfg.nodeId,
        signerPrivateKey: await readNodeIdentityKey(suite.node, ring, cfg.nodeId),
      }),
    );
  }
  let started: Awaited<ReturnType<typeof startServer>>;
  let mark: string;
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: cfg.nodeId,
      scratchPrefix: "waitron-boot-shutdown-hold-",
      start: async (env) => {
        mark = join(env.WAITRON_STATE_DIR!, "admin-shutdown.json");
        await writeFile(mark, '{"version":1}');
        const seams = {
          boxHost: synchronisedBoxHost(),
          waitingStart: { secure: () => true },
          previousStop: { restart: false, heartbeatAt },
          ...(paired ? { peerCheck: confirmedBySpare } : {}),
        };
        const first = await startServer(env, env, seams);
        try {
          expect(first.health.takesNoSales).toBe(true);
        } finally {
          await first.close();
        }
        started = await startServer(env, env, seams);
        return started;
      },
      httpPort,
    },
    async (base) => {
      if (paired) expect(confirmedBySpare).toHaveBeenCalledTimes(2);
      const status = await fetch(`${base}/api/node`);
      expect(await status.json()).toMatchObject({ acceptingSales: false });
      const page = await fetch(base, { headers: { "Accept-Language": "en" } });
      expect(await page.text()).toContain("This box is stopped");
      const submit = (decision: string, password = "dashPass123") =>
        fetch(`${base}/carry-on`, {
          method: "POST",
          body: new URLSearchParams({
            email: "owner@example.test",
            password,
            decision,
          }),
        });
      const missing = await submit("keep", "");
      expect(missing.status).toBe(400);
      const refusedPage = await missing.text();
      expect(refusedPage).toMatch(/id="carry-on-password"[^>]*autofocus aria-invalid="true">/);
      expect(refusedPage).not.toContain('id="carry-on-message"');
      const browser = await chromium.launch({ headless: true });
      try {
        const tab = await browser.newPage();
        await tab.setContent(refusedPage);
        const keepButton = tab.locator('button[name="decision"][value="keep"]');
        const carryButton = tab.locator('button[name="decision"][value="carry"]');
        expect(await keepButton.isDisabled()).toBe(true);
        expect(await carryButton.isDisabled()).toBe(true);
        await tab.locator("#carry-on-password").fill("dashPass123");
        expect(await keepButton.isEnabled()).toBe(true);
        expect(await carryButton.isEnabled()).toBe(true);
      } finally {
        await browser.close();
      }
      const keep = await submit("keep");
      expect(keep.status).toBe(200);
      const keptPage = await keep.text();
      expect(keptPage).toContain("This box is stopped");
      expect(keptPage).toContain('<p role="status">This box will stay stopped.</p>');
      expect(await readFile(mark, "utf8")).toBe('{"version":1}');
      const carry = await submit("carry");
      expect(carry.status).toBe(200);
      await carry.text();
      await started.fullyStarted;
      await expect(stat(mark)).rejects.toHaveProperty("code", "ENOENT");
      const trading = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
      expect(await trading.json()).toMatchObject({ acceptingSales: true });
      expect(
        await suite.db
          .select({ code: incidents.code })
          .from(incidents)
          .where(eq(incidents.code, "start.unplanned_stop")),
      ).toEqual([]);
    },
  );
});

it("serves a non-trading bucket waiting page after an unexpected stop", async () => {
  const { cfg } = await configureStartupBucket();
  const bucket = new SwitchableStore(() => new Date());
  bucket.down = true;
  let started: Awaited<ReturnType<typeof startServer>>;
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: cfg.nodeId,
      scratchPrefix: "waitron-boot-bucket-wait-",
      start: async (env) => {
        started = await startServer(env, env, {
          previousStop: { restart: false, heartbeatAt: null },
          boxHost: synchronisedBoxHost(),
          stream: { store: bucket },
          waitingStart: { intervalMs: 100 },
        });
        return started;
      },
      httpPort,
    },
    async (base) => {
      const probe = await fetch(`${base}/api/node`);
      expect(await probe.json()).toMatchObject({
        standing: "serving-primary",
        acceptingSales: false,
        waitingFor: "bucket",
      });
      const page = await fetch(base, { headers: { "Accept-Language": "en" } });
      const html = await page.text();
      expect(html).toContain("Checking the main box");
      expect(html).toContain("This box is checking whether it is still the main box");
      expect((await fetch(`${base}/carry-on`, { method: "POST" })).status).toBe(404);
      const sale = await fetch(`${base}/api/working-orders/order-1/payments`, { method: "POST" });
      expect(sale.status).toBe(404);
      await sale.text();

      bucket.down = false;
      await started.fullyStarted;
      await untilBoxAnswers(async () => {
        const trading = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
        const body: unknown = await trading.json();
        expect(body).toMatchObject({ acceptingSales: true });
        expect(body).not.toHaveProperty("waitingFor");
      });
    },
  );
});

it("waits and emails managers when the bucket is silent and the chart's spare never joined", async () => {
  const { cfg, key, ring } = await configureStartupBucket();
  const chart = buildNextMembershipDocument({
    heldDocument: null,
    minTerm: 1,
    nodes: [
      { nodeId: cfg.nodeId, contactUrl: "https://old.example", standing: "serving-primary" },
      {
        nodeId: "00000000-0000-4000-8000-000000000034",
        contactUrl: "https://joining.example",
        standing: "serving-secondary",
      },
    ],
    signerNodeId: cfg.nodeId,
    signerPrivateKey: key,
    endorsements: [],
  });
  await writeNodeMembership(suite.db, chart);
  await stopAlert.recordUnconfirmedStart(suite.db, new Date(heartbeatAt));
  const bucket = new SwitchableStore(() => new Date());
  bucket.down = true;
  const smtp = await startFakeSmtp();
  const job = boxEmail.boxAlertMailJob;
  const schedule = vi.spyOn(boxEmail, "boxAlertMailJob").mockImplementationOnce((...args) => ({
    ...job(...args),
    firstPassAfterMs: 0,
  }));
  let started: Awaited<ReturnType<typeof startServer>>;
  try {
    await withTransaction(suite.db, (tx) =>
      saveSmtpForTest(tx, ring, {
        url: `smtp://127.0.0.1:${smtp.port}`,
        from: "notices@example.test",
      }),
    );
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-boot-bucket-timeout-",
        start: async (env) => {
          started = await startServer(env, env, {
            previousStop: { restart: false, heartbeatAt: null },
            boxHost: synchronisedBoxHost(),
            stream: { store: bucket },
            waitingStart: { intervalMs: 20, bucketWaitMs: 1_000 },
          });
          return started;
        },
        httpPort,
      },
      async (base) => {
        const probe = await fetch(`${base}/api/node`);
        expect(await probe.json()).toMatchObject({ acceptingSales: false });
        await started.fullyStarted;
        await untilBoxAnswers(async () => {
          const trading = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
          expect(await trading.json()).toMatchObject({ acceptingSales: true });
        });
        const rows = await suite.db
          .select({ handledAt: incidents.acknowledgedAt, severity: incidents.severity })
          .from(incidents)
          .where(eq(incidents.code, "start.selling_unconfirmed"));
        expect(rows).toEqual(
          expect.arrayContaining([
            { handledAt: expect.anything(), severity: "warning" },
            { handledAt: null, severity: "warning" },
          ]),
        );
        expect(rows).toHaveLength(2);
        await vi.waitFor(() => expect(smtp.messages).toHaveLength(1), { timeout: 8_000 });
        const message = smtp.messages[0]!.replace(/=\r?\n/g, "");
        expect(message).toContain("To: owner@example.test");
        expect(message).toContain("Al arrancar, el servidor no pudo confirmar");
        expect(message).toContain("tras esperar un minuto");
      },
    );
  } finally {
    schedule.mockRestore();
    await smtp.close();
  }
}, 45_000);

it.each(["waiting", "trading"] as const)(
  "chooses the next startup check when restarted while %s",
  async (phase) => {
    const { cfg } = await configureStartupBucket();
    const bucket = new SwitchableStore(() => new Date());
    bucket.down = phase === "waiting";
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-boot-bucket-restart-",
        start: async (env) => {
          const seams = {
            boxHost: synchronisedBoxHost(),
            stream: { store: bucket },
          };
          const first = await startServer(env, env, {
            ...seams,
            previousStop: { restart: false, heartbeatAt: null },
          });
          try {
            expect(first.fullyStarted !== undefined).toBe(phase === "waiting");
            await first.markRestart?.();
          } finally {
            await first.close();
          }
          const previousStop = await readPreviousStop(
            { stateDir: env.WAITRON_STATE_DIR!, venueDir: env.WAITRON_VENUE_DIR! },
            () => {},
          );
          expect(previousStop.restart).toBe(phase === "trading");
          bucket.down = true;
          return startServer(env, env, { ...seams, previousStop });
        },
        httpPort,
      },
      async (base) => {
        const probe = await fetch(`${base}/api/node`);
        expect(await probe.json()).toMatchObject({ acceptingSales: phase === "trading" });
        expect(
          await suite.db
            .select({ id: incidents.id })
            .from(incidents)
            .where(eq(incidents.code, "start.selling_unconfirmed")),
        ).toEqual([]);
      },
    );
  },
);

it.each(["peer answered", "deadline spent in the first ask"] as const)(
  "starts trading without opening a waiting listener when %s",
  async (reason) => {
    const { cfg } = await configureStartupBucket();
    const bucket = new SwitchableStore(() => new Date());
    bucket.hang = reason === "deadline spent in the first ask";
    bucket.down = reason === "peer answered";
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-boot-bucket-direct-",
        start: async (env) => {
          const server = await bootServer(env, env, {
            previousStop: { restart: false, heartbeatAt: null },
            boxHost: synchronisedBoxHost(),
            stream: { store: bucket },
            ...(reason === "peer answered"
              ? {
                  peerCheck: async () => ({
                    result: "proceed" as const,
                    successorNodeId: null,
                    hasCountedPeer: true as const,
                  }),
                }
              : { waitingStart: { bucketWaitMs: 50 } }),
          });
          try {
            expect(server.fullyStarted).toBeUndefined();
            await untilBoxAnswers(async () => {
              expect((await fetch(`http://127.0.0.1:${httpPort()}/health`)).status).toBe(200);
            });
          } catch (error) {
            await server.close();
            throw error;
          }
          return server;
        },
        httpPort,
      },
      async (base) => {
        const probe = await fetch(`${base}/api/node`);
        expect(await probe.json()).toMatchObject({ acceptingSales: true });
        const alerts = await suite.db
          .select({ id: incidents.id })
          .from(incidents)
          .where(eq(incidents.code, "start.selling_unconfirmed"));
        expect(alerts).toHaveLength(reason === "peer answered" ? 0 : 1);
      },
    );
  },
);

async function markPendingRestore(dir: string) {
  await mkdir(join(dir, "flows/restore"), { recursive: true });
  await writeFile(
    join(dir, "flows/restore/record.json"),
    JSON.stringify({
      version: 1,
      phase: "first-start",
      firstStart: { source: "archive" },
    }),
  );
}

it.each(["own signature", "foreign signature", "pending restore"])(
  "checks a newer backup pointer at startup without node.db (%s)",
  async (scenario) => {
    const { cfg, key, streamId } = await configureStartupBucket();
    const bucket = new SwitchableStore(() => new Date());
    const pointer = signPointer(
      {
        streamId,
        nodeId: cfg.nodeId,
        term: 1,
        generation: `gen-1-${cfg.nodeId}-20261022T093100Z`,
        writtenAt: heartbeatAt,
      },
      scenario === "foreign signature" ? generateNodeKeyPair().privateKey : key,
    );
    await bucket.put(pointerKey(), new TextEncoder().encode(JSON.stringify(pointer)));
    let marker = "";
    let started: Awaited<ReturnType<typeof startServer>>;
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-lost-settings-",
        httpPort,
        start: async (env) => {
          const dir = env.WAITRON_STATE_DIR!;
          marker = join(dir, "replaced.json");
          if (scenario === "pending restore") await markPendingRestore(dir);
          await suite.db.run(sql`vacuum into ${join(dir, "venue.db")}`);
          const vars = { ...env, WAITRON_VENUE_DIR: dir };
          started = await startServer(vars, vars, {
            previousStop: { restart: false, heartbeatAt },
            boxHost: synchronisedBoxHost(),
            stream: { store: bucket },
            waitingStart: { bucketWaitMs: 1000 },
          });
          return started;
        },
      },
      async () => {
        await started.fullyStarted;
        await untilBoxAnswers(async () => {
          expect(
            await (await fetch(`http://127.0.0.1:${httpPort()}/api/node`)).json(),
          ).toMatchObject({ acceptingSales: scenario !== "own signature" });
        });
        if (scenario === "own signature")
          expect(JSON.parse(await readFile(marker, "utf8"))).toMatchObject({
            nodeId: cfg.nodeId,
            term: 1,
          });
      },
    );
  },
);

it("keeps a verified replacement stopped while retrying its local marker", async () => {
  const { cfg, key, streamId } = await configureStartupBucket();
  const bucket = new SwitchableStore(() => new Date());
  const pointer = signPointer(
    {
      streamId,
      nodeId: cfg.nodeId,
      term: 1,
      generation: `gen-1-${cfg.nodeId}-20261022T093100Z`,
      writtenAt: heartbeatAt,
    },
    key,
  );
  await bucket.put(pointerKey(), new TextEncoder().encode(JSON.stringify(pointer)));
  const write = atomic.writeFileDurable;
  let markerFile: string | undefined;
  let rejectFirst = true;
  const saved = vi.spyOn(atomic, "writeFileDurable").mockImplementation(async (...args) => {
    if (args[0].endsWith("/replaced.json") && rejectFirst) {
      rejectFirst = false;
      bucket.down = true;
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    }
    return write(...args);
  });
  try {
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-boot-bucket-replacement-",
        start: (env) => {
          markerFile = join(env.WAITRON_STATE_DIR!, "replaced.json");
          return startServer(env, env, {
            previousStop: { restart: false, heartbeatAt },
            boxHost: synchronisedBoxHost(),
            stream: { store: bucket },
          });
        },
        httpPort,
      },
      async (base) => {
        const probe = await fetch(`${base}/api/node`);
        expect(await probe.json()).toMatchObject({ acceptingSales: false });
        const page = await fetch(base, { headers: { "Accept-Language": "en" } });
        expect(await page.text()).toContain("Leave this box switched off");
        expect(rejectFirst).toBe(false);
        await vi.waitFor(async () => {
          expect(JSON.parse(await readFile(markerFile!, "utf8"))).toMatchObject({
            streamId,
            term: 1,
          });
        });
      },
    );
  } finally {
    saved.mockRestore();
  }
});

it.each([
  { restart: false, heartbeatAt },
  { restart: true, heartbeatAt },
  { restart: false, heartbeatAt: null },
])("records only the unexpected primary stop (%j)", async (previousStop) => {
  const venue = await setupVenue(suite.db);
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-boot-stop-",
      start: (env) => startServer(env, env, { previousStop, boxHost: synchronisedBoxHost() }),
      httpPort,
    },
    async () => {
      const rows = await suite.db
        .select({ params: incidents.params, severity: incidents.severity })
        .from(incidents)
        .where(eq(incidents.code, "start.unplanned_stop"));
      expect(rows).toEqual(
        previousStop.restart || previousStop.heartbeatAt === null
          ? []
          : [
              {
                severity: "warning",
                params: { lastRunningAt: heartbeatAt, lastRunningOffsetMinutes: 120 },
              },
            ],
      );
    },
  );
});

it.each([false, true])(
  "only the signal handler's restart operation writes a mark (signal %s)",
  async (signal) => {
    const venue = await setupVenue(suite.db);
    let markFile: string;
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: venue.cfg.nodeId,
        scratchPrefix: "waitron-boot-mark-",
        start: async (env) => {
          markFile = join(env.WAITRON_STATE_DIR!, "stop-mark.json");
          const server = await startServer(env, env, { boxHost: synchronisedBoxHost() });
          return {
            ...server,
            close: async () => {
              try {
                if (signal) {
                  await server.markRestart?.();
                  expect(await readFile(markFile, "utf8")).toBe('{"version":1,"mark":"restart"}');
                }
              } finally {
                await server.close();
              }
              if (!signal) await expect(stat(markFile)).rejects.toMatchObject({ code: "ENOENT" });
            },
          };
        },
        httpPort,
      },
      async () => {},
    );
  },
);

it.each([false, true])(
  "stops admissions before saving the replacement and stays stopped after an offline restart (lost settings %s)",
  checkRunningReplacement,
  45_000,
);

async function checkRunningReplacement(lost: boolean) {
  const { cfg, key, streamId } = await configureStartupBucket();
  if (lost) await suite.node.delete(box).where(eq(box.nodeId, cfg.nodeId));
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const bucket = new SwitchableStore(() => new Date());
  const restart = vi.fn();
  let releaseFirst!: () => void;
  let releaseSecond!: () => void;
  const first = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const second = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  const write = atomic.writeFileDurable;
  let attempts = 0;
  const saved = vi.spyOn(atomic, "writeFileDurable").mockImplementation(async (...args) => {
    if (args[0].endsWith("/replaced.json")) {
      attempts++;
      if (attempts === 1) {
        await first;
        throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
      }
      await second;
    }
    await write(...args);
  });
  let env: Record<string, string>;
  let mdns: ReturnType<typeof fakeMdnsSocket>;
  const boot = (vars: Record<string, string>) => {
    mdns = fakeMdnsSocket();
    return startServer(
      { ...vars, WAITRON_HTTP_HOST: "0.0.0.0", WAITRON_BOX_ADDRESSES: "192.0.2.10" },
      vars,
      {
        boxHost: synchronisedBoxHost(),
        stream: { store: bucket, mainCheckIntervalMs: 5 },
        mdnsSocket: () => mdns.socket,
        restart,
      },
    );
  };
  const answers = () => {
    mdns.clear();
    mdns.query(boxHostnameFor(cfg.nodeId));
    mdns.query("waitron.local");
    return mdns.answered();
  };
  const probe = async (origin: string) =>
    (await fetch(`${origin}/api/node`)).json() as Promise<{ acceptingSales: boolean }>;
  const smtp = await startFakeSmtp();
  const record = vi
    .spyOn(stopAlert, "recordReplacement")
    .mockRejectedValueOnce(new AppError("storage.disk_full", {}));
  try {
    await withTransaction(suite.db, (tx) =>
      saveSmtpForTest(tx, ring, {
        url: `smtp://127.0.0.1:${smtp.port}`,
        from: "notices@example.test",
      }),
    );
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "waitron-boot-replaced-",
        start: (vars) => {
          env = vars;
          return boot(vars);
        },
        httpPort,
      },
      async (base) => {
        try {
          expect(await probe(base)).toMatchObject({ acceptingSales: true });
          expect(answers()).toEqual([boxHostnameFor(cfg.nodeId), "waitron.local"]);
          const pointer = signPointer(
            {
              streamId,
              nodeId: cfg.nodeId,
              term: 1,
              generation: `gen-1-${cfg.nodeId}-20261022T093100Z`,
              writtenAt: heartbeatAt,
            },
            key,
          );
          await bucket.put(pointerKey(), new TextEncoder().encode(JSON.stringify(pointer)));
          await vi.waitFor(() => expect(attempts).toBe(1), { timeout: 2_000 });
          expect(await probe(base)).toMatchObject({ acceptingSales: false });
          const refused = await fetch(`${base}/api/attendance/commands`, { method: "POST" });
          expect(refused.status).toBe(503);
          expect(await refused.json()).toMatchObject({ error: { code: "handover.stepping_down" } });
          expect(answers()).toEqual([]);
          bucket.down = true;
          releaseFirst();
          await vi.waitFor(() => expect(attempts).toBe(2), { timeout: 2_000 });
          expect(await probe(base)).toMatchObject({ acceptingSales: false });
          expect(restart).not.toHaveBeenCalled();
          releaseSecond();
          await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
          const markFile = join(env.WAITRON_STATE_DIR!, "replaced.json");
          expect(JSON.parse(await readFile(markFile, "utf8"))).toMatchObject({
            streamId,
            nodeId: cfg.nodeId,
            term: 1,
          });

          const now = new Date();
          await stopAlert.recordUnexpectedStop(suite.db, heartbeatAt, now);
          const oldClaim = await withTransaction(suite.db, async (tx) => {
            const [owner] = await tx
              .select({ id: persons.id })
              .from(persons)
              .where(eq(persons.email, "owner@example.test"));
            const { id } = await enqueueMail(tx, {
              kind: "box_alert",
              dedupeKey: "old-alert",
              personId: owner!.id,
              params: { code: "storage.space_low" },
              now,
              notAfter: new Date(now.getTime() + 60_000),
            });
            await tx
              .update(outgoingMail)
              .set({
                status: "sending",
                claimToken: "old-claim",
                claimedAt: now.toISOString(),
                recipient: "owner@example.test",
              })
              .where(eq(outgoingMail.id, id));
            return id;
          });
          const held = await boot(env);
          try {
            const offline = `http://127.0.0.1:${httpPort()}`;
            expect(await probe(offline)).toMatchObject({ acceptingSales: false });
            expect(answers()).toEqual([]);
            const response = await fetch(offline, { headers: { "Accept-Language": "en" } });
            const page = await response.text();
            expect(page).toContain("Leave this box switched off");
            expect(page).toContain('href="/help/en/backup-recovery#replaced-box"');
            expect((await fetch(`${offline}/carry-on`, { method: "POST" })).status).toBe(404);
            await vi.waitFor(() => expect(smtp.messages).toHaveLength(1), { timeout: 10_000 });
            expect(record).toHaveBeenCalledTimes(2);
            expect(smtp.messages[0]).toContain("To: owner@example.test");
            const rows = await suite.db
              .select({ code: incidents.code })
              .from(incidents)
              .where(eq(incidents.code, "start.replaced"));
            expect(rows).toEqual([{ code: "start.replaced" }]);
            const mail = await suite.db
              .select({
                id: outgoingMail.id,
                status: outgoingMail.status,
                params: outgoingMail.params,
              })
              .from(outgoingMail);
            expect(mail).toEqual(
              expect.arrayContaining([
                expect.objectContaining({ id: oldClaim, status: "unknown" }),
                expect.objectContaining({ params: { code: "start.replaced", wording: null } }),
              ]),
            );
            expect(mail).toHaveLength(2);
          } finally {
            await held.close();
          }
        } finally {
          releaseFirst();
          releaseSecond();
        }
      },
    );
  } finally {
    saved.mockRestore();
    record.mockRestore();
    await smtp.close();
  }
}

async function liveBox() {
  const {
    cfg: { nodeId },
  } = await setupVenue(suite.db);
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const peer = { db: suite.db, node: suite.node, ring, nodeId };
  await establishNodeIdentity({ ...peer, ownerDb: suite.db }, nodeId);
  await seedTermZeroMembership(peer, nodeId, "https://old.example");
  const held = (await readNodeMembership(suite.db))!;
  const key = await readNodeIdentityKey(suite.node, ring, nodeId);
  const next = buildNextMembershipDocument({
    heldDocument: held,
    nodes: held.body.nodes,
    signerNodeId: nodeId,
    signerPrivateKey: key,
    endorsements: [],
  });
  return { peer, held, next };
}

const encodeList = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

it.each([
  ["startup", false],
  ["running", false],
  ["safe mode", false],
  ["pending restore", false],
  ["startup", true],
  ["running", true],
  ["pending restore", true],
] as const)(
  "checks a solo Live box’s own newer Cloud list only after restore (%s, lost settings %s)",
  async (mode, lost) => {
    const { peer, next, held } = await liveBox();
    const running = mode === "running" || mode === "safe mode";
    if (lost) await suite.node.delete(box).where(eq(box.nodeId, peer.nodeId));
    const client = vi.spyOn(replacement, "createCloudReplacement");
    onTestFinished(() => client.mockRestore());
    for (const [name, value] of Object.entries(TEST_PRODUCER)) vi.stubEnv(name, value);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const cloud = await installationFixture(undefined, {
      environment: "production",
      startupRenewal: true,
    });
    onTestFinished(() => cloud.close());
    await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, cloud.venueId));
    const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(cloud.options.origin);
    onTestFinished(() => origin.mockRestore());
    const restart = vi.fn();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = atomic.writeFileDurable;
    let attempts = 0;
    if (running) {
      const spy = vi.spyOn(atomic, "writeFileDurable").mockImplementation(async (...args) => {
        if (args[0].endsWith("/replaced.json") && ++attempts === 1) {
          await blocked;
          throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
        }
        return write(...args);
      });
      onTestFinished(() => spy.mockRestore());
    }
    cloud.replaceByLiveBox(encodeList(next));
    let marker = "";
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: peer.nodeId,
        scratchPrefix: "waitron-cloud-stop-",
        httpPort,
        start: async (env) => {
          const dir = cloud.stateDir;
          if (mode === "safe mode")
            await writeFile(join(dir, "safe-mode.json"), JSON.stringify({ nodeId: peer.nodeId }));
          if (mode === "pending restore") {
            const certificate = vi.spyOn(secrets, "reissueBoxLeaf");
            if (lost) certificate.mockResolvedValue(undefined);
            else certificate.mockRejectedValue(new Error("disk full"));
            onTestFinished(() => certificate.mockRestore());
            await markPendingRestore(dir);
          }
          marker = join(dir, "replaced.json");
          await mkdir(join(dir, "cloud"), { recursive: true });
          const vars = {
            ...env,
            WAITRON_STATE_DIR: dir,
            WAITRON_ENV: "production",
            WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
            WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
            WAITRON_CLOUD_ORIGIN: cloud.options.origin,
          };
          return startServer(vars, vars, {
            restart,
            previousStop: { restart: running, heartbeatAt },
            waitingStart: { bucketWaitMs: 1000 },
            boxHost: synchronisedBoxHost(),
          });
        },
      },
      async (base) => {
        if (mode === "safe mode") expect.soft(client).not.toHaveBeenCalled();
        else if (mode !== "startup")
          expect(await client.mock.calls[0]![0].readMembership!()).toEqual(running ? held : null);
        if (mode === "pending restore") {
          await vi.waitFor(
            async () => {
              const saved = JSON.parse(
                await readFile(join(cloud.stateDir, "cloud/connection.json"), "utf8"),
              );
              expect(saved.lifecycle?.revoked).toBe(true);
            },
            { timeout: 5000 },
          );
          await expect(stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
          expect(restart).not.toHaveBeenCalled();
          expect(await (await fetch(base + "/api/node")).json()).toMatchObject({
            acceptingSales: true,
          });
          return;
        }
        if (running) {
          try {
            await vi.waitFor(() => expect(attempts).toBe(1), { timeout: 3000 });
            const payment = await fetch(base + "/api/working-orders/order-1/payments", {
              method: "POST",
              body: JSON.stringify({ amount: 350 }),
            });
            if (mode === "safe mode") {
              expect(cloud.requests.map((request) => request[2])).toEqual(["renew"]);
              expect(
                JSON.parse(await readFile(join(cloud.stateDir, "cloud/connection.json"), "utf8"))
                  .lifecycle?.pending,
              ).toBeUndefined();
            }
            expect(payment.status).toBe(503);
            expect(await payment.json()).toMatchObject({
              error: { code: "handover.stepping_down" },
            });
          } finally {
            release();
          }
          await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1), { timeout: 5000 });
          expect(attempts).toBe(2);
        } else
          expect(await (await fetch(base + "/api/node")).json()).toMatchObject({
            acceptingSales: false,
          });
        expect(JSON.parse(await readFile(marker, "utf8"))).toMatchObject({
          nodeId: peer.nodeId,
          term: next.body.term,
        });
        expect(await readNodeMembership(suite.db)).toEqual(held);
      },
    );
  },
);

it("requires a newer list signed by this solo Live box without installing it", async () => {
  const { peer, next, held } = await liveBox();
  const check = (list: unknown) => verifiedCloudReplacement(peer, encodeList(list));
  expect(await check(next)).toEqual({ nodeId: peer.nodeId, term: 1 });
  expect(await check(held)).toBeUndefined();
  expect(await check({ ...next, body: { ...next.body, term: 3 } })).toBeUndefined();
  expect(await check({ ...next, signerNodeId: "other" })).toBeUndefined();
  const foreign = generateNodeKeyPair();
  const other = buildNextMembershipDocument({
    heldDocument: held,
    nodes: held.body.nodes,
    signerNodeId: peer.nodeId,
    signerPrivateKey: foreign.privateKey,
    endorsements: [],
  });
  expect(await check(other)).toBeUndefined();
  expect(await check(null)).toBeUndefined();
  await writeNodeMembership(peer.db, next);
  expect(await check(held)).toBeUndefined();
  expect(await check(next)).toBeUndefined();
});

it("a solo Live box waits for both sources but a verified replacement beats silence", async () => {
  const {
    cfg: { nodeId },
    key,
    ring,
    streamId,
  } = await configureStartupBucket();
  const cloud = await installationFixture(undefined, {
    environment: "production",
    startupRenewal: true,
  });
  onTestFinished(() => cloud.close());
  const store = new SwitchableStore(() => new Date());
  const peer = {
    db: suite.db,
    node: suite.node,
    nodeId,
    ring,
    store,
    config: { environment: "production" as const, stateDir: cloud.stateDir },
  };
  const read = startupSources(peer, cloud.options.origin, cloud.options);
  const ask = () => read(AbortSignal.timeout(3000));
  cloud.offline();
  expect(await ask()).toBe("silent");
  cloud.online();
  expect(await ask()).toBe("clear");
  const held = (await readNodeMembership(suite.db))!;
  const next = buildNextMembershipDocument({
    heldDocument: held,
    nodes: held.body.nodes,
    signerNodeId: nodeId,
    signerPrivateKey: key,
    endorsements: [],
  });
  cloud.replaceByLiveBox(encodeList(next));
  store.hang = true;
  const deadline = AbortSignal.timeout(3000);
  expect(await read(deadline)).toEqual({ nodeId, term: 1 });
  expect(deadline.aborted).toBe(false);
  store.hang = false;
  const pointer = signPointer(
    {
      streamId,
      nodeId,
      term: 2,
      generation: `gen-2-${nodeId}-20261022T093100Z`,
      writtenAt: heartbeatAt,
    },
    key,
  );
  await store.put(pointerKey(), new TextEncoder().encode(JSON.stringify(pointer)));
  const spare = buildNextMembershipDocument({
    heldDocument: null,
    nodes: [
      ...held.body.nodes,
      { nodeId: "other", standing: "serving-secondary", contactUrl: "https://other.example" },
    ],
    signerNodeId: nodeId,
    signerPrivateKey: key,
    endorsements: [],
  });
  await writeNodeMembership(peer.db, spare);
  expect(await verifiedCloudReplacement(peer, encodeList(next))).toBeUndefined();
  const before = cloud.requests.length;
  await ask();
  expect(cloud.requests).toHaveLength(before);
  await writeNodeMembership(peer.db, next);
  cloud.offline();
  expect(await ask()).toEqual({ nodeId, term: 2, streamId });
  await writeNodeMembership(peer.db, held);
  cloud.online();
  expect([
    { nodeId, term: 1 },
    { nodeId, term: 2, streamId },
  ]).toContainEqual(await ask());
});
