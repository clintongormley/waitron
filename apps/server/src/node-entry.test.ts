import { endSafeMode, heldParts } from "./safe-mode.js";
import { clearBeforeCount } from "./restore-file-placement.js";
import { runBreakGlassReset } from "./break-glass-command.js";
import { DatabaseSync } from "node:sqlite";
import { createFirstSetupStore, createFirstSetupCoordinator } from "@waitron/provisioning";
import { firstFiscalFixture } from "../test/first-fiscal.js";
import { reconcileFirstSetupBeforeMode } from "./first-fiscal-mode.js";
import { loadConfig } from "./config.js";
import * as firstSetupEntry from "./first-setup-entry.js";
import { Socket } from "node:net";
import type { ShutdownTarget } from "./run-server.js";
import { TLSSocket } from "node:tls";
import { hashPassword } from "@waitron/identity";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import {
  chmod,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { generateKeyPairSync } from "node:crypto";
import { get as httpsGet } from "node:https";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { attachmentPath } from "./restore-flow.js";
import { sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AppError, decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { authorityKey, makeMasterKey } from "@waitron/credentials";
import { lockVenueDatabase, openVenueDatabase, type VenueHolder } from "@waitron/db";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { bootReader } from "./boot-reader.js";
import {
  FRESH,
  afterFailure,
  levelFor,
  readRecoveryState,
  refusedWhileRunning,
  writeRecoveryState,
  type RecoveryState,
} from "./recovery-state.js";
import { recoveryApp } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { reportAndPage, reportAndPageOf } from "./testing/start-failure-report.js";
import {
  MASKED_NOTES,
  PLANTED_SECRETS,
  VISIBLE_NODE_ID,
  plantSecrets,
  plantedSpellings,
  writeSecretLog,
} from "./testing/planted-secrets.js";
import { loadBoxEnv } from "./box-env.js";
import { ensureBoxSecrets, tightenTlsDir } from "./box-secrets.js";
import {
  assertNotAhead,
  recoveryTlsFiles,
  runEntry,
  serveRecovery,
  serveStartClockWaiting,
} from "./node-entry.js";
import { type EntryDeps } from "./node-entry-deps.js";
import type { StagedRestoreDeps } from "./restore-request.js";
import { checkCopyIntegrity } from "./handover-integrity.js";
import * as cloudRecovery from "./cloud-recovery.js";

vi.mock("./boot-reader.js", { spy: true });
vi.mock("./handover-integrity.js", { spy: true });
vi.mock("./cloud-recovery.js", { spy: true });

type StartServer = (env: NodeJS.ProcessEnv) => Promise<{ close: () => Promise<void> }>;

function deps(over: Partial<Parameters<typeof runEntry>[0]> = {}) {
  return {
    args: [] as readonly string[],
    baseEnv: {},
    stateDir: "/state",
    venueDir: "/venue",
    // Stubbed: the real default opens the venue directory, and these suites name one that does
    // not exist.
    assertNotAhead: vi.fn(() => Promise.resolve()),
    assertReplacementPresent: vi.fn(() => Promise.resolve()),
    lockVenue: vi.fn(() => Promise.resolve({ release: () => {} })),
    loadBoxEnv: vi.fn((base: NodeJS.ProcessEnv) => Promise.resolve({ ...base })),
    readRecoveryState: vi.fn(() => Promise.resolve(FRESH)),
    writeRecoveryState: vi.fn(() => Promise.resolve()),
    // A plain call: the real lock opens a file in a state directory these suites do not create.
    withRecoveryLock: <T>(_stateDir: string, body: () => Promise<T>) => body(),
    startServer: vi.fn<StartServer>(() => Promise.resolve({ close: () => Promise.resolve() })),
    serveRecovery: vi.fn(() => Promise.resolve()),
    serveStartClockWaiting: vi.fn(() => Promise.resolve({ close: () => Promise.resolve() })),
    installShutdownHandlers: vi.fn(),
    scheduleStayedUp: vi.fn(),
    log: vi.fn(),
    logDir: SHARED_LOG_DIR,
    ...over,
  };
}

/** Where cases that never read the log file let the entry write it. */
const SHARED_LOG_DIR = mkdtempSync(join(tmpdir(), "wt-entry-log-"));

/** The recovery page's log file, one parsed line each. */
async function logEvents(logDir: string): Promise<Record<string, unknown>[]> {
  const text = await readFile(join(logDir, "waitron.log"), "utf8");
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** A state volume holding one `recovery.json`, so consecutive starts see each other's writes. */
function recoveryVolume(initial: RecoveryState) {
  let stored = initial;
  return {
    current: () => stored,
    deps: {
      readRecoveryState: vi.fn(() => Promise.resolve(stored)),
      writeRecoveryState: vi.fn((_stateDir: string, next: RecoveryState) => {
        stored = next;
        return Promise.resolve();
      }),
    },
  };
}

describe("runEntry", () => {
  it.each([
    { text: null, restart: false },
    { text: '{"version":1,"mark":"restart"}', restart: true },
    { text: '{"version":1,"mark":"shutdown"}', restart: false },
  ])(
    "hands the previous stop to boot before cleanup replaces the holder (%j)",
    async ({ text, restart }) => {
      const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-stop-"));
      onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
      const venueDir = join(stateDir, "venue");
      await mkdir(venueDir);
      const previous: VenueHolder = {
        kind: "server",
        pid: 123,
        host: "old-box",
        lockedAt: "2026-10-20T14:00:00.000Z",
        heartbeatAt: "2026-10-22T09:31:00.000Z",
      };
      await writeFile(join(venueDir, "venue.holder.json"), JSON.stringify(previous));
      const markFile = join(stateDir, "stop-mark.json");
      if (text !== null) await writeFile(markFile, text);

      const startServer = vi.fn<NonNullable<EntryDeps["startServer"]>>(async () => ({
        close: async () => {},
      }));
      await runEntry(deps({ stateDir, venueDir, startServer, lockVenue: lockVenueDatabase }));

      expect(startServer.mock.calls.map((call) => call.slice(2))).toEqual([
        [{ previousStop: { restart, heartbeatAt: previous.heartbeatAt } }],
      ]);
      await expect(lstat(markFile)).rejects.toMatchObject({ code: "ENOENT" });
    },
  );

  it("warns once about unknown process variable names without including their values", async () => {
    const log = vi.fn<EntryDeps["log"]>();
    await runEntry(deps({ baseEnv: { WAITRON_NOT_A_THING: "synthetic-private-value" }, log }));
    expect(log.mock.calls.filter(([, code]) => code === "config.unknown_variables")).toEqual([
      ["warn", "config.unknown_variables", { unknown: ["WAITRON_NOT_A_THING"] }],
    ]);
  });

  it("reports misplaced settings and keeps stray lines private", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-env-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    await writeFile(join(stateDir, "backup.env"), "WAITRON_ENV=production\n");
    const strayKey = Buffer.alloc(32, 7).toString("base64");
    await writeFile(join(stateDir, "secrets.env"), `${strayKey}\n`);
    const log = vi.fn<EntryDeps["log"]>();
    await runEntry(deps({ loadBoxEnv, stateDir, log }));
    expect(log.mock.calls.filter(([, code]) => code === "config.unknown_variables")).toEqual([
      [
        "warn",
        "config.unknown_variables",
        {
          unknown: [],
          ignoredInBoxFiles: { "backup.env": ["WAITRON_ENV"] },
        },
      ],
    ]);
  });

  it("accepts the deployed app and development slot settings without a warning", async () => {
    const [dockerfile, compose] = await Promise.all([
      readFile(new URL("../../../deploy/Dockerfile", import.meta.url), "utf8"),
      readFile(new URL("../../../deploy/compose.yml", import.meta.url), "utf8"),
    ]);
    const runtimeEnv = dockerfile.split(/^ENV /m).at(-1)!;
    const appEnvironment = compose.split("    environment:\n")[1]!.split("    volumes:\n")[0]!;
    const names = [...(runtimeEnv + appEnvironment).matchAll(/^\s*(WAITRON_[A-Z0-9_]+)[=:]/gm)].map(
      (match) => match[1]!,
    );
    expect(names).toContain("WAITRON_PRODUCER_NAME");
    expect(names).toContain("WAITRON_INSTALLATION_ORIGIN");
    for (const baseEnv of [
      Object.fromEntries(names.map((name) => [name, ""])),
      {
        WAITRON_SETUP_PORT: "9111",
        WAITRON_TILL_VITE_PORT: "5194",
        WAITRON_DASHBOARD_VITE_PORT: "5195",
        WAITRON_SETUP_VITE_PORT: "5196",
        WAITRON_HTTP_PORT: "8081",
        WAITRON_MANAGEMENT_ORIGIN: "http://localhost:5195",
      },
    ]) {
      const log = vi.fn<EntryDeps["log"]>();
      await runEntry(deps({ baseEnv, loadBoxEnv, log }));
      expect(log.mock.calls.filter(([, code]) => code === "config.unknown_variables")).toEqual([]);
    }
  });

  it("marks a completed managed restore and reports that snapshot after boot", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-entry-cloud-"));
    const origin = "https://cloud.example.test";
    const requestId = "1ea4560a-77ac-4c4b-8abc-06d09fe8c60e";
    const pointId = "252998c0-69eb-4bbc-a0f9-a8ba6451db42";
    const key = generateKeyPairSync("ed25519");
    await mkdir(join(stateDir, "cloud"));
    const path = join(stateDir, "cloud/recovery.json");
    const actions: string[] = [];
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        origin,
        environment: "preproduction",
        requestId,
        pointId,
        phase: "staged",
        code: "12345678",
        privateKey: key.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
        publicKey: key.publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
      }),
      { mode: 0o600 },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const action = new URL(url).pathname.split("/").at(-1)!;
        actions.push(action);
        if (action === "info")
          return Response.json({
            point: {
              id: pointId,
              venueId: "374cac38-cc58-46d5-8d3b-8443fc4343a4",
              capturedAt: "2026-09-24T10:00:00.000Z",
              kind: "snapshot",
              verification: "verified",
              deleting: false,
              deletedAt: null,
              objectKey: `snapshots/${pointId}`,
              digest: "a".repeat(64),
              size: 7,
              modules: { core: 1 },
            },
          });
        if (action === "restored") return Response.json({ status: "restored" });
        throw new Error(`unexpected Cloud action: ${action}`);
      }),
    );
    try {
      await runEntry(
        deps({
          stateDir,
          baseEnv: { WAITRON_CLOUD_ORIGIN: origin },
          startServer: async () => {
            actions.push("startServer");
            return { close: async () => {} };
          },
          runStagedRestore: vi.fn(async ({ onManagedCloudRestored }) => {
            await onManagedCloudRestored?.({ requestId, pointId }, "preproduction");
            return true;
          }),
        }),
      );
      await vi.waitFor(async () => {
        expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ phase: "reported" });
      });
      expect(actions).toEqual(["startServer", "info", "restored"]);
    } finally {
      vi.unstubAllGlobals();
      await rm(stateDir, { recursive: true, force: true });
    }
  });
  it.each([undefined, "", "dev", "preproduction"])(
    "uses the verified Live copy only when WAITRON_ENV is unset (%s)",
    async (setting) => {
      const runStagedRestore = vi.fn<
        NonNullable<Parameters<typeof runEntry>[0]["runStagedRestore"]>
      >(async ({ readEnvironment }) => {
        expect(await readEnvironment!("production")).toBe(setting ? "preproduction" : "production");
        return true;
      });
      await runEntry(
        deps({ loadBoxEnv: async (base) => ({ ...base, WAITRON_ENV: setting }), runStagedRestore }),
      );
      expect(runStagedRestore).toHaveBeenCalledOnce();
    },
  );
  it("uses the box's loaded production environment to place and mark a managed restore", async () => {
    const binding = { requestId: "request", pointId: "point" };
    const markRestored = vi.fn(async () => {});
    const { createCloudRecoveryClient } =
      await vi.importActual<typeof cloudRecovery>("./cloud-recovery.js");
    const client = vi
      .spyOn(cloudRecovery, "createCloudRecoveryClient")
      .mockImplementation((options) => ({
        ...createCloudRecoveryClient(options),
        markRestored,
      }));
    const origin = "https://cloud.example.test";
    try {
      await runEntry(
        deps({
          baseEnv: { WAITRON_CLOUD_ORIGIN: origin },
          loadBoxEnv: vi.fn(async (base) => ({ ...base, WAITRON_ENV: "production" })),
          runStagedRestore: async ({ readEnvironment, onManagedCloudRestored }) => {
            const environment = await readEnvironment!();
            expect(environment).toBe("production");
            await onManagedCloudRestored?.(binding, environment);
            return true;
          },
        }),
      );
      expect(client).toHaveBeenCalledWith({
        stateDir: "/state",
        origin,
        environment: "production",
        snapshotProtocol: 2,
      });
      expect(markRestored).toHaveBeenCalledExactlyOnceWith(binding);
    } finally {
      client.mockRestore();
    }
  });
  it.each(["preproduction", "production"] as const)(
    "keeps a %s server started if the Cloud restore report fails",
    async (environment) => {
      const d = deps({
        baseEnv: { WAITRON_CLOUD_ORIGIN: "https://cloud.example.test" },
        loadBoxEnv: vi.fn(async (base) => ({ ...base, WAITRON_ENV: environment })),
      });
      const report = vi
        .spyOn(cloudRecovery, "reportSavedCloudRestore")
        .mockClear()
        .mockRejectedValue(new Error("Cloud offline"));
      try {
        await runEntry(d);
        expect(report).toHaveBeenCalledWith({
          stateDir: d.stateDir,
          origin: "https://cloud.example.test",
          environment,
        });
        expect(d.startServer).toHaveBeenCalledBefore(report);
        expect(d.installShutdownHandlers).toHaveBeenCalledOnce();
      } finally {
        report.mockRestore();
      }
    },
  );
  it("keeps the server stopped when the staged restore fails", async () => {
    const failure = new Error("restore bookkeeping failed");
    const d = deps({
      runStagedRestore: async () => {
        throw failure;
      },
    });
    await expect(runEntry(d)).rejects.toBe(failure);
    expect(d.startServer).not.toHaveBeenCalled();
    expect(d.loadBoxEnv).not.toHaveBeenCalled();
  });

  it("refuses ANY argument before it reads or writes the counter or opens the venue folder", async () => {
    const reportFailure = vi.fn();
    const d = deps({
      args: ["/app/bin-restore.js", "--passphrase", "SENTINEL_SECRET"],
      reportFailure,
      runStagedRestore: vi.fn(() => Promise.resolve(false)),
    });
    await expect(runEntry(d)).rejects.toMatchObject({ code: "server.entry_arguments_refused" });
    expect(d.readRecoveryState).not.toHaveBeenCalled();
    expect(d.writeRecoveryState).not.toHaveBeenCalled();
    expect(d.runStagedRestore).not.toHaveBeenCalled();
    expect(d.assertNotAhead).not.toHaveBeenCalled();
    expect(d.loadBoxEnv).not.toHaveBeenCalled();
    expect(d.startServer).not.toHaveBeenCalled();
    expect(d.serveRecovery).not.toHaveBeenCalled();
    const printed = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(printed).toContain("server.entry_arguments_refused");
    expect(printed).toContain("/app/bin-restore.js");
    expect(printed).toContain("and 2 more arguments, not shown");
    expect(printed).not.toContain("--passphrase");
    expect(printed).not.toContain("SENTINEL_SECRET");
    expect(printed).toContain("docker compose run --rm --entrypoint node app /app/");
  });

  it("names the count of arguments after the first in the singular, and omits it when there are none", async () => {
    for (const [args, expected] of [
      [["sh"], "was given: sh\n"],
      [["sh", "-c"], "was given: sh and 1 more argument, not shown\n"],
    ] as const) {
      const reportFailure = vi.fn();
      await expect(runEntry(deps({ args: [...args], reportFailure }))).rejects.toMatchObject({
        code: "server.entry_arguments_refused",
      });
      expect(String(reportFailure.mock.calls[0]?.[0])).toContain(expected);
    }
  });

  it("refuses an argument at the recovery level too, rather than serving the page", async () => {
    const d = deps({
      args: ["sh"],
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
    });
    await expect(runEntry(d)).rejects.toMatchObject({ code: "server.entry_arguments_refused" });
    expect(d.serveRecovery).not.toHaveBeenCalled();
  });

  it("leaves the counter as it was when a LIVE process holds the venue folder, however often", async () => {
    // Already one real failure on the books, so a refusal that counted would reach the recovery
    // level on the second attempt, and one that reset to FRESH would lose the real failure.
    const before: RecoveryState = {
      failures: 1,
      level: "normal",
      lastErrorCode: "migrations.set_missing",
      lastFailureAt: "2026-09-20T10:00:00.000Z",
      clears: 0,
    };
    const volume = recoveryVolume(before);
    const inUse = () =>
      Promise.reject(new AppError("provisioning.database_in_use", { database: "/venue" }));
    const at = new Date("2026-09-24T12:00:00.000Z");
    const live: VenueHolder = {
      kind: "server",
      pid: 7,
      host: "box",
      lockedAt: "2026-09-24T11:00:00.000Z",
      heartbeatAt: "2026-09-24T11:59:55.000Z",
    };
    for (const refusing of [
      { runStagedRestore: vi.fn(inUse) },
      { assertNotAhead: vi.fn(inUse) },
      { startServer: vi.fn(inUse) },
    ]) {
      const d = deps({ ...volume.deps, ...refusing, readVenueHolder: () => live, now: () => at });
      await expect(runEntry(d)).rejects.toMatchObject({ code: "provisioning.database_in_use" });
      expect(volume.current()).toEqual(before);
    }

    const startServer = vi.fn<StartServer>(() =>
      Promise.resolve({ close: () => Promise.resolve() }),
    );
    const d = deps({ ...volume.deps, startServer });
    await runEntry(d);
    expect(startServer).toHaveBeenCalled();
    expect(d.serveRecovery).not.toHaveBeenCalled();
  });

  it("still counts a boot that fails for any other reason, with its code", async () => {
    const volume = recoveryVolume({ ...FRESH, failures: 1, lastErrorCode: "unknown" });
    await expect(
      runEntry(
        deps({
          ...volume.deps,
          startServer: vi.fn(() =>
            Promise.reject(
              new AppError("migrations.set_missing", { name: "core", folder: "/app/drizzle" }),
            ),
          ),
        }),
      ),
    ).rejects.toMatchObject({ code: "migrations.set_missing" });
    expect(volume.current()).toMatchObject({
      failures: 2,
      lastErrorCode: "migrations.set_missing",
    });
  });

  it("runs a staged restore over the VENUE DIRECTORY, before loading box identity", async () => {
    const order: string[] = [];
    await runEntry(
      deps({
        runStagedRestore: vi.fn(async (request) => {
          order.push("restore");
          expect(request.venueDir).toBe("/venue");
          return true;
        }),
        loadBoxEnv: vi.fn(async (base) => {
          order.push("identity");
          return { ...base };
        }),
      }),
    );
    expect(order).toEqual(["restore", "identity"]);
  });

  it("starts the server with no database URL of its own in the environment", async () => {
    // The mock is held here, not read back off `deps()`: the spread with the `Partial` override
    // widens every field to a union, and a union has no `.mock`.
    const startServer = vi.fn<StartServer>(() =>
      Promise.resolve({ close: () => Promise.resolve() }),
    );
    await runEntry(deps({ baseEnv: {}, startServer }));
    expect(startServer).toHaveBeenCalled();
  });

  it("hands the server the environment loadBoxEnv returned, with nothing added or removed", async () => {
    const startServer = vi.fn<StartServer>(() =>
      Promise.resolve({ close: () => Promise.resolve() }),
    );
    await runEntry(
      deps({
        loadBoxEnv: vi.fn(() => Promise.resolve({ WAITRON_HTTP_PORT: "8080" })),
        startServer,
      }),
    );
    expect(startServer.mock.calls[0]![0]).toEqual({ WAITRON_HTTP_PORT: "8080" });
  });

  it("counts a start that cannot read the reset request", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-reset-request-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    const venueDir = join(stateDir, "venue");
    await mkdir(venueDir);
    await mkdir(join(stateDir, "reset-request.json"));
    const volume = recoveryVolume(FRESH);
    const d = deps({ ...volume.deps, stateDir, venueDir, freeSpaceFloor: 0, spareBytes: 0 });

    await expect(runEntry(d)).rejects.toMatchObject({ code: "EISDIR" });
    expect(volume.current().failures).toBe(1);
  });

  it("increments the counter and rethrows when the boot throws", async () => {
    const d = deps({ startServer: vi.fn(() => Promise.reject(new Error("boom"))) });
    await expect(runEntry(d)).rejects.toThrow();
    expect(d.writeRecoveryState).toHaveBeenCalledWith(
      "/state",
      expect.objectContaining({ failures: 1 }),
    );
  });

  it("serves the recovery page and never starts the server at the recovery level", async () => {
    const d = deps({
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
    });
    await runEntry(d);
    expect(d.serveRecovery).toHaveBeenCalled();
    expect(d.startServer).not.toHaveBeenCalled();
  });

  it("passes a landing config to serveRecovery so recovery serves the trust page too", async () => {
    const serveRecovery = vi.fn<
      (app: Hono, opts: { landing?: Record<string, unknown> }) => Promise<void>
    >(() => Promise.resolve());
    const d = deps({
      baseEnv: { WAITRON_HTTP_LANDING_PORT: "80", WAITRON_HTTP_HOST: "0.0.0.0" },
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
      serveRecovery,
    });
    await runEntry(d);
    const opts = serveRecovery.mock.calls[0]![1];
    expect(opts.landing).toMatchObject({
      landingPort: 80,
      httpHost: "0.0.0.0",
      stateDir: "/state",
      httpPort: 8080,
      tls: undefined,
    });
  });

  it("serves the recovery page on the configured WAITRON_HTTP_HOST", async () => {
    const serveRecovery = vi.fn<(app: Hono, opts: { httpHost?: string }) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const d = deps({
      baseEnv: { WAITRON_HTTP_HOST: "0.0.0.0" },
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
      serveRecovery,
    });
    await runEntry(d);
    expect(serveRecovery.mock.calls[0]![1].httpHost).toBe("0.0.0.0");
  });

  it("builds the landing config without throwing on a malformed WAITRON_BOX_ADDRESSES", async () => {
    // Recovery never runs `loadConfig`, so a broken box-addresses knob (which `loadConfig` rejects)
    // must not crash the one path that serves the page — it falls back to enumerating interfaces.
    const serveRecovery = vi.fn<
      (app: Hono, opts: { landing?: { boxAddresses?: unknown } }) => Promise<void>
    >(() => Promise.resolve());
    const d = deps({
      baseEnv: { WAITRON_BOX_ADDRESSES: "not-an-ip" },
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
      serveRecovery,
    });
    await expect(runEntry(d)).resolves.toBeUndefined();
    expect(serveRecovery.mock.calls[0]![1].landing?.boxAddresses).toBeUndefined();
  });

  it("decides BEFORE touching the venue database — the page is served even when it cannot be read", async () => {
    const d = deps({
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
      assertNotAhead: vi.fn(() => Promise.reject(new Error("ENOENT"))),
      runStagedRestore: vi.fn(() => Promise.reject(new Error("must not be called"))),
    });
    await runEntry(d);
    expect(d.serveRecovery).toHaveBeenCalled();
    expect(d.assertNotAhead).not.toHaveBeenCalled();
    expect(d.runStagedRestore).not.toHaveBeenCalled();
  });

  it("increments the counter BEFORE the server starts, so a HANGING boot still escalates", async () => {
    const order: string[] = [];
    const d = deps({
      writeRecoveryState: vi.fn(() => {
        order.push("counter");
        return Promise.resolve();
      }),
      // Never resolves and never rejects — the boot that hangs. A catch-only counter loses this case.
      startServer: vi.fn(() => {
        order.push("start");
        return new Promise<{ close: () => Promise<void> }>(() => {});
      }),
    });
    void runEntry(d);
    await vi.waitFor(() => expect(order).toEqual(["counter", "start"]));
  });

  it("counts a boot that fails BEFORE the server — the escalation the recovery page depends on", async () => {
    for (const failing of [
      { runStagedRestore: vi.fn(() => Promise.reject(new Error("EACCES"))) },
      {
        assertNotAhead: vi.fn(() =>
          Promise.reject(
            new AppError("provisioning.database_ahead", { set: "core", unknownMigrations: ["ff"] }),
          ),
        ),
      },
      { loadBoxEnv: vi.fn(() => Promise.reject(new Error("EACCES"))) },
    ]) {
      const d = deps(failing);
      await expect(runEntry(d)).rejects.toThrow();
      expect(d.writeRecoveryState).toHaveBeenCalledWith(
        "/state",
        expect.objectContaining({ failures: 1 }),
      );
    }
  });

  it("escalates to the recovery level on the third failed boot, whatever failed", async () => {
    const d = deps({
      readRecoveryState: vi.fn(() => Promise.resolve({ ...FRESH, failures: 2 })),
      assertNotAhead: vi.fn(() => Promise.reject(new Error("ENOENT"))),
    });
    await expect(runEntry(d)).rejects.toThrow();
    expect(d.writeRecoveryState).toHaveBeenCalledWith(
      "/state",
      expect.objectContaining({ failures: 3, level: "recovery" }),
    );
  });

  it("reports a state-volume write failure without replacing the boot's own error", async () => {
    const log = vi.fn();
    const d = deps({
      startServer: vi.fn(() =>
        Promise.reject(
          new AppError("migrations.set_missing", { name: "core", folder: "/app/drizzle" }),
        ),
      ),
      // The pre-boot write succeeds; the one recording the classification does not.
      writeRecoveryState: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error("EROFS")),
      log,
    });
    await expect(runEntry(d)).rejects.toMatchObject({ code: "migrations.set_missing" });
    expect(log).toHaveBeenCalledWith(
      "warn",
      "recovery.state_write_failed",
      expect.objectContaining({ errorCode: "unknown" }),
    );
  });

  it("counts a boot that HANGS in the staged restore, which no failure handler can see", async () => {
    // The catch already records every boot step that throws, so only a hang shows that the counter
    // is written before the first step.
    const d = deps({ runStagedRestore: vi.fn(() => new Promise<never>(() => {})) });
    void runEntry(d);
    await vi.waitFor(() =>
      expect(d.writeRecoveryState).toHaveBeenCalledWith(
        "/state",
        expect.objectContaining({ failures: 1 }),
      ),
    );
  });

  it("does NOT clear the counter merely because the server started", async () => {
    const d = deps({ readRecoveryState: vi.fn(() => Promise.resolve({ ...FRESH, failures: 2 })) });
    await runEntry(d);
    // Only the stayed-up callback may clear it.
    expect(d.writeRecoveryState).not.toHaveBeenCalledWith(
      "/state",
      expect.objectContaining({ failures: 0 }),
    );
    expect(d.scheduleStayedUp).toHaveBeenCalled();
  });

  it.each([true, false])("keeps a trial on a requested stop (fully started: %s)", async (ready) => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-choice-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    const file = join(stateDir, "safe-mode.json");
    await writeFile(
      file,
      JSON.stringify({ nodeId: "box", off: ["payments", "bookings"], next: ["bookings"] }),
    );
    let finish!: () => void;
    const fullyStarted = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let target: ShutdownTarget | undefined;
    const d = deps({
      stateDir,
      baseEnv: { WAITRON_NODE_ID: "box" },
      readRecoveryState,
      writeRecoveryState,
      startServer: async () => ({ close: async () => {}, fullyStarted }),
      installShutdownHandlers: (server) => {
        target = server;
      },
    });
    const boot = runEntry(d);
    await vi.waitFor(() => expect(target).toBeDefined());
    if (ready) {
      finish();
      await boot;
    } else await target!.beforeRestart!();
    await target!.close();
    finish();
    await boot;
    await runEntry(d);
    expect(await heldParts(stateDir, "box")).toEqual({ off: ["bookings"] });
  });

  it("keeps serving if marking a successful trial fails", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-choice-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    const file = join(stateDir, "safe-mode.json");
    await writeFile(file, JSON.stringify({ nodeId: "box", off: ["bookings"], next: [] }));
    const log = vi.fn();
    const scheduleStayedUp = vi.fn<(ms: number, done: () => void) => void>();
    let starting = "";
    let counted: unknown;
    const d = deps({
      stateDir,
      baseEnv: { WAITRON_NODE_ID: "box" },
      readRecoveryState,
      writeRecoveryState,
      log,
      scheduleStayedUp,
      startServer: async () => {
        counted = await readRecoveryState(stateDir);
        starting = await readFile(file, "utf8");
        await rm(file);
        await mkdir(file);
        return { close: async () => {} };
      },
    });
    await runEntry(d);
    expect(log).toHaveBeenCalledWith("warn", "recovery.state_write_failed", expect.anything());
    expect(d.scheduleStayedUp).toHaveBeenCalledOnce();
    expect(await readRecoveryState(stateDir)).toEqual(counted);
    await rm(file, { recursive: true });
    await writeFile(file, starting);
    scheduleStayedUp.mock.calls[0]![1]();
    await vi.waitFor(() => expect(existsSync(file)).toBe(false));
  });

  it("opens recovery when readers are requested after a filing stop", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-choice-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    await writeFile(join(stateDir, "safe-mode.json"), JSON.stringify({ nodeId: "box" }));
    await writeRecoveryState(
      stateDir,
      refusedWhileRunning(FRESH, "append_only.triggers_changed", new Date(), {
        missing: ["sales"],
        altered: [],
      }),
    );
    await endSafeMode(stateDir, ["payments"]);
    const d = deps({
      stateDir,
      baseEnv: { WAITRON_NODE_ID: "box" },
      readRecoveryState,
      writeRecoveryState,
    });
    await runEntry(d);
    expect(d.serveRecovery).toHaveBeenCalledOnce();
    expect(d.startServer).not.toHaveBeenCalled();
  });

  it("keeps the selected readers pending while the venue folder is busy", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-choice-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    const file = join(stateDir, "safe-mode.json");
    await writeFile(file, JSON.stringify({ nodeId: "box" }));
    await endSafeMode(stateDir, ["payments"]);
    const busy = new AppError("provisioning.database_in_use", { database: "/venue" });
    const d = deps({
      stateDir,
      baseEnv: { WAITRON_NODE_ID: "box" },
      readRecoveryState,
      writeRecoveryState,
      lockVenue: async () => {
        throw busy;
      },
    });
    await expect(runEntry(d)).rejects.toBe(busy);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      nodeId: "box",
      off: ["payments", "bookings", "orders", "cloud"],
      next: ["bookings", "orders", "cloud"],
    });
  });

  it.each(["failed", "early stop", "restart", "stayed up", "refused"])(
    "tries the new safe mode choice once (%s)",
    async (outcome) => {
      const stateDir = await mkdtemp(join(tmpdir(), "wt-choice-"));
      onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
      const nodeId = "box";
      const file = join(stateDir, "safe-mode.json");
      const off = outcome === "failed" ? ["payments", "bookings", "orders", "cloud"] : ["bookings"];
      await writeFile(file, JSON.stringify(outcome === "failed" ? { nodeId } : { nodeId, off }));
      await endSafeMode(stateDir, off);
      const safe = async () => (await heldParts(stateDir, nodeId)).off.length > 0;
      const scheduleStayedUp = vi.fn<(ms: number, done: () => void) => void>();
      let restart: (() => Promise<void>) | undefined;
      const startServer = vi.fn<StartServer>(async () => ({ close: async () => {} }));
      const d = deps({
        startServer,
        stateDir,
        baseEnv: { WAITRON_NODE_ID: nodeId },
        readRecoveryState,
        writeRecoveryState,
        scheduleStayedUp,
        installShutdownHandlers: (server) => {
          restart = server.beforeRestart;
        },
      });
      const failure = new Error("bookings");
      if (outcome === "failed") {
        startServer.mockRejectedValueOnce(failure);
        await expect(runEntry(d)).rejects.toBe(failure);
      } else await runEntry(d);
      expect(await safe()).toBe(false);
      if (outcome === "restart" || outcome === "stayed up") {
        if (outcome === "restart") await restart!();
        else scheduleStayedUp.mock.calls[0]![1]();
        await vi.waitFor(() => expect(existsSync(file)).toBe(false));
        await runEntry(d);
        expect(await safe()).toBe(false);
        return;
      }
      if (outcome === "refused") {
        await writeRecoveryState(
          stateDir,
          refusedWhileRunning(
            await readRecoveryState(stateDir),
            "append_only.triggers_changed",
            new Date(),
            { missing: ["sales"], altered: [] },
          ),
        );
      } else {
        startServer.mockRejectedValueOnce(failure);
        await expect(runEntry(d)).rejects.toBe(failure);
        expect(await safe()).toBe(true);
        expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
          nodeId,
          off,
          failed: off,
          stopped: outcome === "early stop",
        });
        expect((await readRecoveryState(stateDir)).triedSafeMode).toBe(
          outcome === "failed" ? true : undefined,
        );
      }
      await runEntry(d);
      expect(d.serveRecovery).toHaveBeenCalledOnce();
      expect(startServer).toHaveBeenCalledTimes(outcome === "refused" ? 1 : 2);
    },
  );

  it("clears the counter only from the stayed-up callback", async () => {
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    const d = deps({
      readRecoveryState: vi.fn(() => Promise.resolve({ ...FRESH, failures: 2 })),
      scheduleStayedUp,
    });
    await runEntry(d);
    const [ms, onStayedUp] = scheduleStayedUp.mock.calls[0]!;
    expect(ms).toBe(120_000);
    onStayedUp();
    await vi.waitFor(() =>
      expect(d.writeRecoveryState).toHaveBeenCalledWith(
        "/state",
        expect.objectContaining({ failures: 0 }),
      ),
    );
  });

  it("leaves a refusal the running server wrote alone when the stayed-up callback fires", async () => {
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    const volume = recoveryVolume(FRESH);
    const d = deps({ ...volume.deps, scheduleStayedUp });
    await runEntry(d);
    const refused = refusedWhileRunning(
      volume.current(),
      "append_only.triggers_changed",
      new Date("2026-10-11T10:00:00Z"),
      { missing: ["sales_append_only_delete"], altered: [] },
    );
    await volume.deps.writeRecoveryState("/state", refused);
    const writes = volume.deps.writeRecoveryState.mock.calls.length;
    scheduleStayedUp.mock.calls[0]![1]();
    await vi.waitFor(() =>
      expect(volume.deps.writeRecoveryState.mock.calls.length).toBeGreaterThan(writes),
    );
    expect(volume.current()).toStrictEqual(refused);
  });

  describe("a start that ends before it has stayed up", () => {
    type Handed = { close(): Promise<void>; beforeRestart?: () => Promise<void> };

    /** One start that never reaches the stayed-up callback, ended the way `end` says. */
    async function shortStart(
      volume: ReturnType<typeof recoveryVolume>,
      end: (handed: Handed) => Promise<void>,
      over: Partial<Parameters<typeof runEntry>[0]> = {},
    ) {
      let handed: Handed | undefined;
      const d = deps({
        ...volume.deps,
        installShutdownHandlers: (server: Handed) => void (handed = server),
        ...over,
      });
      await runEntry(d);
      if (handed !== undefined) await end(handed);
      return d;
    }

    // What `installShutdownHandlers` does for a restart `restartProcess` asked for, and for a
    // signal from outside (`run-server.signals.test.ts`).
    const askedRestart = async (handed: Handed) => {
      await handed.beforeRestart?.();
      await handed.close();
    };
    const outsideStop = (handed: Handed) => handed.close();

    it("takes its own attempt back off the count when the server asked for the restart, so three in a row still start", async () => {
      const volume = recoveryVolume(FRESH);
      const counts: number[] = [];
      for (let start = 1; start <= 3; start += 1) {
        await shortStart(volume, askedRestart);
        counts.push(volume.current().failures);
      }
      // Failing case, an asked-for restart that still counts: counts 1, 2, 3 and level `recovery`.
      expect({ counts, level: volume.current().level }).toEqual({
        counts: [0, 0, 0],
        level: "normal",
      });
      const fourth = await shortStart(volume, async () => {});
      expect(fourth.startServer).toHaveBeenCalled();
      expect(fourth.serveRecovery).not.toHaveBeenCalled();
    });

    it("still counts a start stopped from outside before it stayed up, three of them reaching the page", async () => {
      const volume = recoveryVolume(FRESH);
      for (let start = 1; start <= 3; start += 1) {
        await shortStart(volume, outsideStop);
        expect(volume.current().failures).toBe(start);
      }
      expect(volume.current().level).toBe("recovery");
      const fourth = await shortStart(volume, async () => {});
      expect(fourth.startServer).not.toHaveBeenCalled();
      expect(fourth.serveRecovery).toHaveBeenCalled();
    });

    it("keeps another start's failure counted meanwhile when it takes its own attempt back", async () => {
      const volume = recoveryVolume({ ...FRESH, failures: 1, lastErrorCode: "unknown" });
      await shortStart(volume, async (handed) => {
        await volume.deps.writeRecoveryState("/state", {
          ...volume.current(),
          failures: volume.current().failures + 1,
          lastErrorCode: "migrations.set_missing",
        });
        await askedRestart(handed);
      });
      expect(volume.current()).toMatchObject({
        failures: 2,
        lastErrorCode: "migrations.set_missing",
      });
    });

    it("logs a failed take-back and still lets the restart go ahead", async () => {
      const volume = recoveryVolume(FRESH);
      const log = vi.fn();
      const close = vi.fn(() => Promise.resolve());
      await shortStart(
        volume,
        async (handed) => {
          volume.deps.writeRecoveryState.mockRejectedValueOnce(new Error("EROFS"));
          await expect(handed.beforeRestart?.()).resolves.toBeUndefined();
          await handed.close();
        },
        {
          log,
          startServer: vi.fn<StartServer>(() => Promise.resolve({ close })),
        },
      );
      expect(log).toHaveBeenCalledWith(
        "warn",
        "recovery.state_write_failed",
        expect.objectContaining({ errorCode: "unknown" }),
      );
      expect(close).toHaveBeenCalledTimes(1);
      expect(volume.current().failures).toBe(1);
    });
  });

  it("serves the page at once for a start that reads a refusal, with that refusal's wording", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-refused-"));
    await writeRecoveryState(
      stateDir,
      refusedWhileRunning(
        { ...FRESH, failures: 1 },
        "append_only.triggers_changed",
        new Date("2026-10-11T10:00:00Z"),
        { missing: ["sales_append_only_delete"], altered: [] },
      ),
    );
    const serveRecovery = vi.fn<(app: Hono) => Promise<void>>(() => Promise.resolve());
    const d = deps({ stateDir, readRecoveryState, serveRecovery });
    await runEntry(d);
    expect(d.startServer).not.toHaveBeenCalled();
    const { page, report } = await reportAndPage(serveRecovery.mock.calls[0]![0]);
    expect(page.body).toContain(
      "<h1>Waitron stopped to protect this restaurant&#39;s invoices</h1>",
    );
    expect(report).toContain("\nMissing triggers: sales_append_only_delete\n");
  });

  it("passes the server's OWN migrations root, never the bundle-relative null", async () => {
    let restoreRoot: string | null | undefined;
    let aheadRoot: string | undefined;
    const d = deps({
      runStagedRestore: vi.fn((request) => {
        restoreRoot = request.migrationsRoot;
        return Promise.resolve(true);
      }),
      assertNotAhead: vi.fn((_venueDir: string, migrationsRoot: string) => {
        aheadRoot = migrationsRoot;
        return Promise.resolve();
      }),
    });
    await runEntry(d);
    // `null` is what fails a real container's first boot with `migrations.set_missing`.
    expect(restoreRoot).toBe(aheadRoot);
    expect(aheadRoot).not.toBeUndefined();
    expect(isAbsolute(aheadRoot!)).toBe(true);
    expect(basename(aheadRoot!)).toBe("drizzle");
  });

  it("serves the page on WAITRON_HTTP_PORT, falling back when it is unset", async () => {
    const ports: number[] = [];
    const recovering = (env: NodeJS.ProcessEnv) =>
      deps({
        baseEnv: env,
        readRecoveryState: vi.fn(() =>
          Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
        ),
        serveRecovery: (_app: Hono, opts: { port: number }) => {
          ports.push(opts.port);
          return Promise.resolve(undefined);
        },
      });
    await runEntry(recovering({ WAITRON_HTTP_PORT: "443" }));
    await runEntry(recovering({}));
    expect(ports).toEqual([443, 8080]);
  });

  it("refuses an out-of-range WAITRON_HTTP_PORT instead of handing listen a raw RangeError", async () => {
    const ports: number[] = [];
    const d = deps({
      baseEnv: { WAITRON_HTTP_PORT: "999999" },
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
      serveRecovery: (_app: Hono, opts: { port: number }) => {
        ports.push(opts.port);
        return Promise.resolve(undefined);
      },
    });
    await runEntry(d);
    expect(ports).toEqual([8080]);
  });

  it("a failing state-volume write neither throws nor kills a healthy server", async () => {
    const log = vi.fn();
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    const d = deps({
      readRecoveryState: vi.fn(() => Promise.resolve({ ...FRESH, failures: 2 })),
      // The pre-boot write succeeds; the stayed-up clear, two minutes later, does not.
      writeRecoveryState: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error("EROFS")),
      scheduleStayedUp,
      log,
    });
    await runEntry(d);
    const [, onStayedUp] = scheduleStayedUp.mock.calls[0]!;
    // Left floating, this rejection is an unhandled rejection — which by Node's default takes down a
    // server that has been up and trading for two minutes.
    expect(() => onStayedUp()).not.toThrow();
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith(
        "warn",
        "recovery.state_write_failed",
        expect.objectContaining({ errorCode: "unknown" }),
      ),
    );
  });

  it("the retry survives a failing state-volume write and still exits", async () => {
    let served: Hono | undefined;
    const exit = vi.fn();
    const d = deps({
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
      writeRecoveryState: vi.fn(() => Promise.reject(new Error("EROFS"))),
      serveRecovery: (app: Hono) => {
        served = app;
        return Promise.resolve(undefined);
      },
      exit,
    });
    await runEntry(d);
    await served!.request("/recovery-api/retry", { method: "POST" });
    // A reset that failed leaves the box in recovery after the restart — the page comes back and the
    // operator can press the button again, which is a better outcome than a crash mid-response.
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  });

  it.each(["button", "timer"] as const)(
    "returns after one failed start only after a press (%s)",
    async (source) => {
      const stateDir = await mkdtemp(join(tmpdir(), "wt-retry-"));
      onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
      await writeRecoveryState(stateDir, { ...FRESH, failures: 3, level: "recovery" });
      let page: ReturnType<typeof recoveryApp>;
      const exit = vi.fn();
      const d = deps({
        stateDir,
        readRecoveryState,
        writeRecoveryState,
        exit,
        serveRecovery: async (app) => {
          page = app as ReturnType<typeof recoveryApp>;
        },
        startServer: async () => {
          throw new Error("failed start");
        },
      });
      await runEntry(d);
      async function fiveMinuteRetry() {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const stop = page!.startRetry();
        try {
          await vi.advanceTimersByTimeAsync(300_000);
        } finally {
          stop();
          vi.useRealTimers();
        }
      }
      if (source === "button") {
        await page!.request("/recovery-api/retry", { method: "POST" });
      } else {
        await fiveMinuteRetry();
      }
      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
      await expect(runEntry(d)).rejects.toThrow("failed start");
      expect(await readRecoveryState(stateDir)).toMatchObject({
        failures: 1,
        level: source === "button" ? "recovery" : "normal",
      });
      if (source === "button") {
        await runEntry(d);
        expect(await (await page!.request("/?box-language=en-GB")).text()).toContain(
          "Waitron tried again and did not start.",
        );
        exit.mockClear();
        await fiveMinuteRetry();
        await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
        await expect(runEntry(d)).rejects.toThrow("failed start");
        expect(await readRecoveryState(stateDir)).toMatchObject({
          failures: 1,
          level: "recovery",
          triedAgain: true,
        });
      }
    },
  );

  it("starts normally after a power cut within two minutes of a successful Try again", async () => {
    const volume = recoveryVolume({ ...FRESH, triedAgain: true });
    const d = deps(volume.deps);
    await runEntry(d);
    expect(d.startServer).toHaveBeenCalledTimes(1);
    expect(volume.current().failures).toBe(1);
    await runEntry(d);
    expect(d.startServer).toHaveBeenCalledTimes(2);
    expect(volume.current()).toMatchObject({ failures: 2, level: "normal" });
  });

  it("the recovery page's retry clears the counter and exits, leaving the restart to Docker", async () => {
    let served: Hono | undefined;
    const exit = vi.fn();
    const d = deps({
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 4, level: levelFor(4) }),
      ),
      serveRecovery: (app: Hono) => {
        served = app;
        return Promise.resolve(undefined);
      },
      exit,
    });
    await runEntry(d);
    const res = await served!.request("/recovery-api/retry", { method: "POST" });
    expect(res.status).toBe(200);
    // `await`ed through `waitFor`: with no Node response to hang the exit on (`app.request()` has
    // none), the route fires `onRetry` without awaiting it.
    await vi.waitFor(() => {
      expect(d.writeRecoveryState).toHaveBeenCalledWith("/state", {
        ...FRESH,
        clears: 1,
        triedAgain: true,
      });
      expect(exit).toHaveBeenCalledWith(0);
    });
  });

  describe("a start that answers while it waits for its peers", () => {
    function waitingStart() {
      let finish: () => void = () => {};
      let fail: (error: unknown) => void = () => {};
      const fullyStarted = new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      return { server: { close: () => Promise.resolve(), fullyStarted }, finish, fail };
    }

    it("is counted as stayed up only once the rest of its start has finished", async () => {
      const started = waitingStart();
      const d = deps({ startServer: vi.fn(() => Promise.resolve(started.server)) });
      const entry = runEntry(d);
      await vi.waitFor(() => expect(d.installShutdownHandlers).toHaveBeenCalled());
      await new Promise((done) => setTimeout(done, 20));
      expect(d.scheduleStayedUp).not.toHaveBeenCalled();
      started.finish();
      await entry;
      expect(d.scheduleStayedUp).toHaveBeenCalledTimes(1);
    });

    it("a failure after the wait records its code, reports it and rejects, never counted as stayed up", async () => {
      const started = waitingStart();
      const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(
        () => Promise.resolve(),
      );
      const reportFailure = vi.fn();
      const d = deps({
        writeRecoveryState,
        reportFailure,
        startServer: vi.fn(() => Promise.resolve(started.server)),
      });
      const entry = runEntry(d);
      await vi.waitFor(() => expect(d.installShutdownHandlers).toHaveBeenCalled());
      started.fail(
        new Error("Failed to run the query 'select legal_name from taxpayer'", {
          cause: Object.assign(new Error("no such column: legal_name"), {
            errcode: 1,
            code: "ERR_SQLITE_ERROR",
          }),
        }),
      );
      await expect(entry).rejects.toThrow("Failed to run the query");
      expect(writeRecoveryState.mock.calls.at(-1)![1].lastErrorCode).toBe(
        "provisioning.schema_mismatch",
      );
      expect(reportFailure).toHaveBeenCalledWith(
        expect.stringContaining("Failed to run the query"),
      );
      expect(d.scheduleStayedUp).not.toHaveBeenCalled();
    });
  });

  it("persists the classified code, not `unknown`, for a raw driver failure", async () => {
    // Typed, not a bare `vi.fn(() => …)`: an untyped mock's `mock.calls` entries are a zero-length
    // tuple, so `[1]` is a typecheck error rather than the state we want to read.
    const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await expect(
      runEntry(
        deps({
          writeRecoveryState,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(
              new Error("Failed to run the query 'select legal_name from taxpayer'", {
                cause: Object.assign(new Error("no such column: legal_name"), {
                  errcode: 1,
                  code: "ERR_SQLITE_ERROR",
                }),
              }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    // The second write is the failure path's; the first is the pre-boot counter.
    const persisted = writeRecoveryState.mock.calls.at(-1)![1];
    expect(persisted.lastErrorCode).toBe("provisioning.schema_mismatch");
  });

  it("writes the scrubbed error to the installer's channel, with URL credentials masked", async () => {
    const reportFailure = vi.fn();
    await expect(
      runEntry(
        deps({
          reportFailure,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(
              new Error("connect failed: https://waitron:hunter2@bucket.example:9000/waitron"),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    // The message must arrive, minus the secret.
    expect(reported).toContain("https://waitron:***@bucket.example:9000/waitron");
    expect(reported).not.toContain("hunter2");
  });

  it("walks the cause chain so a wrapped driver error's real reason reaches the installer", async () => {
    const reportFailure = vi.fn();
    await expect(
      runEntry(
        deps({
          reportFailure,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(
              new Error("Failed to run the query 'select absent_column from t'", {
                cause: Object.assign(new Error("no such column: absent_column"), {
                  code: "ERR_SQLITE_ERROR",
                  errcode: 1,
                  errstr: "SQL logic error",
                }),
              }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("no such column: absent_column");
    // The outer wrapper still travels: the query text is diagnostic too.
    expect(reported).toContain("Failed to run the query 'select absent_column from t'");
  });

  // An `AppError`'s params are the diagnosis: `migrations.incomplete`'s counts say how far a
  // partly-applied set got, and `database_ahead`'s hashes name the migrations the image lacks.
  it("carries an AppError's params to the installer, scrubbed like everything else", async () => {
    const reportFailure = vi.fn();
    await expect(
      runEntry(
        deps({
          reportFailure,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(
              new AppError("migrations.incomplete", { set: "core", applied: 10, expected: 15 }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("core");
    expect(reported).toContain("10");
    expect(reported).toContain("15");
  });

  it("masks a person's details in an AppError's params", async () => {
    const reportFailure = vi.fn();
    await expect(
      runEntry(
        deps({
          reportFailure,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(
              new AppError("person.email_taken", { email: "marta.soler@example.test" }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain('params: {"email":"m***r@e***e.test"}');
    expect(reported).not.toContain("marta.soler@example.test");
  });

  // Without the fallback the JSON throw would replace the boot's own error. `as never` because the
  // registry's typed params cannot express a cycle.
  it("still reports a failure whose params will not serialise", async () => {
    const cyclic: Record<string, unknown> = { set: "core" };
    cyclic.self = cyclic;
    const reportFailure = vi.fn();
    await expect(
      runEntry(
        deps({
          reportFailure,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(new AppError("migrations.incomplete", cyclic as never)),
          ),
        }),
      ),
    ).rejects.toThrow();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("migrations.incomplete");
    expect(reported).toContain("params: (not serialisable)");
  });

  it("reports a non-Error throw rather than printing nothing", async () => {
    const reportFailure = vi.fn();
    await expect(
      runEntry(
        deps({
          reportFailure,
          startServer: vi.fn<StartServer>(() => Promise.reject("boot gave up")),
        }),
      ),
    ).rejects.toBeTruthy();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("non-error thrown: boot gave up");
  });

  it("reports an Error that carries no stack with a placeholder in its place", async () => {
    const reportFailure = vi.fn();
    const stackless = new Error("boot failed without a stack");
    stackless.stack = undefined;
    await expect(
      runEntry(
        deps({ reportFailure, startServer: vi.fn<StartServer>(() => Promise.reject(stackless)) }),
      ),
    ).rejects.toBe(stackless);
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("Error: boot failed without a stack\n(no stack)");
  });

  it.each(["70000", "-1", "not-a-port"])(
    "falls back to the default landing port when WAITRON_HTTP_LANDING_PORT is %s",
    async (raw) => {
      const serveRecovery = vi.fn<
        (app: Hono, opts: { landing?: { landingPort?: number } }) => Promise<void>
      >(() => Promise.resolve());
      await runEntry(
        deps({
          baseEnv: { WAITRON_HTTP_LANDING_PORT: raw },
          readRecoveryState: vi.fn(() =>
            Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
          ),
          serveRecovery,
        }),
      );
      expect(serveRecovery.mock.calls[0]![1].landing?.landingPort).toBe(80);
    },
  );

  it("stops walking a self-referential cause rather than spinning", async () => {
    const reportFailure = vi.fn();
    const looped: Error & { cause?: unknown } = new Error("loops on itself");
    looped.cause = looped;
    await expect(
      runEntry(
        deps({ reportFailure, startServer: vi.fn<StartServer>(() => Promise.reject(looped)) }),
      ),
    ).rejects.toThrow();
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("loops on itself");
  });

  // Owner decision 2026-09-26: the failed start's own detail, params included, can be read.
  it("puts the params in the report through the log file, and the curated line on the page", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    const reportFailure = vi.fn();
    const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await expect(
      runEntry(
        deps({
          logDir,
          reportFailure,
          writeRecoveryState,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(
              new AppError("provisioning.database_ahead", {
                set: "core",
                unknownMigrations: ["deadbeefhash"],
              }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();

    const persisted = writeRecoveryState.mock.calls.at(-1)![1];
    const { page, report } = await reportAndPageOf(persisted, logDir);
    expect(report).toContain("provisioning.database_ahead");
    expect(page.body).toContain("<h1>This version of Waitron does not work on this box</h1>");
    expect(report).toContain('params: {"set":"core","unknownMigrations"');
    // The control: with no log file, only the recorded code and its curated line remain.
    const { both: withoutLog } = await reportAndPageOf(persisted, "/nonexistent");
    expect(withoutLog).not.toContain("deadbeefhash");

    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("deadbeefhash");
  });

  // boot.restore.test.ts uses the real boot. Follow its refusal through persistence to the page.
  it("shows a start refused with restore.membership_invalid its own line on the page", async () => {
    const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await expect(
      runEntry(
        deps({
          writeRecoveryState,
          startServer: vi.fn<StartServer>(() =>
            Promise.reject(new AppError("restore.membership_invalid", { reason: "malformed" })),
          ),
        }),
      ),
    ).rejects.toMatchObject({ code: "restore.membership_invalid" });

    const persisted = writeRecoveryState.mock.calls.at(-1)![1];
    const body = await (
      await recoveryApp({
        knownSecrets: NO_SECRETS,
        state: persisted,
        logDir: "/nonexistent",
        onRetry: vi.fn(),
      }).request("/")
    ).text();
    expect(body).toContain("This box&#39;s settings are damaged or missing.");
  });

  // The message is injected as a real boot failure and followed to both channels: a test rendering
  // a page the message never reached would pass against an implementation that leaks everywhere.
  it("masks a password in a leaked URL on the page and in the installer's channel", async () => {
    const message = "connect failed: https://waitron:hunter2@bucket.example:9000/waitron";
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    const reportFailure = vi.fn();
    const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await expect(
      runEntry(
        deps({
          logDir,
          reportFailure,
          writeRecoveryState,
          startServer: vi.fn<StartServer>(() => Promise.reject(new Error(message))),
        }),
      ),
    ).rejects.toThrow();

    // The PROBE: the state the page will render, with the log the entry wrote, rendered.
    const persisted = writeRecoveryState.mock.calls.at(-1)![1];
    const { report, both } = await reportAndPageOf(persisted, logDir);
    expect(both).not.toContain("hunter2");
    // Present, masked: without this the line above would pass against a report with no detail.
    expect(report).toContain("https://waitron:***@bucket.example:9000/waitron");

    // The CONTROL, in the other direction: the same failure DOES reach the installer, scrubbed.
    // Without it, a report that held nothing at all would pass the assertions above.
    const reported = reportFailure.mock.calls.map((call) => String(call[0])).join("\n");
    expect(reported).toContain("https://waitron:***@bucket.example:9000/waitron");
    expect(reported).not.toContain("hunter2");
  });

  it("serves the page and its report with every secret in its environment and state folder masked, in the tail and the failed start's detail", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-state-"));
    onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
    const baseEnv = {
      ...(await plantSecrets(stateDir)),
      // Operator TLS: a `secrets.env` beside no TLS folder would serve connection repair instead.
      WAITRON_TLS_CERT_FILE: "/operator/cert.pem",
    };
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    await writeSecretLog(logDir);
    const { adminPassword, backupRecoveryKey, masterKey, credentialsKey } = PLANTED_SECRETS;
    const failure = new Error(`start failed: admin ${adminPassword} end`, {
      cause: new Error(`backup ${backupRecoveryKey} master ${masterKey} end`, {
        cause: new AppError("provisioning.database_in_use", {
          database: `ring ${credentialsKey} end`,
        }),
      }),
    });
    const volume = recoveryVolume({ ...FRESH, failures: 2, level: levelFor(2) });
    const start = (over: Partial<Parameters<typeof runEntry>[0]>) =>
      runEntry(deps({ baseEnv, stateDir, logDir, spareBytes: 0, ...volume.deps, ...over }));
    await expect(
      start({ startServer: vi.fn<StartServer>(() => Promise.reject(failure)) }),
    ).rejects.toBe(failure);
    expect(volume.current().level).toBe("recovery");

    let served: Hono | undefined;
    await start({
      serveRecovery: (app: Hono) => {
        served = app;
        return Promise.resolve(undefined);
      },
    });
    const { report: body, both } = await reportAndPage(served!);

    for (const spelling of plantedSpellings()) expect(both).not.toContain(spelling);
    // The control, in the other direction: each line IS in the report, masked.
    for (const words of MASKED_NOTES) expect(body).toContain(words);
    expect(body).toContain("Why the last start failed");
    expect(body).toContain("start failed: admin *** end");
    expect(body).toContain("backup *** master *** end");
    expect(body).toContain("ring *** end");
    expect(body).toContain(`node ${VISIBLE_NODE_ID} end`);
  });

  it("records the start, then the failure's code and full detail, in the file the page reads", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    const failure = new Error("Failed to run the query 'ALTER TABLE `devices` DROP COLUMN `x`;'", {
      cause: new Error("no such column: new.has_cash_drawer"),
    });
    await expect(
      runEntry(deps({ logDir, startServer: vi.fn<StartServer>(() => Promise.reject(failure)) })),
    ).rejects.toBe(failure);

    const events = await logEvents(logDir);
    expect(events.map((line) => line.event)).toEqual(["server.boot_started", "server.boot_failed"]);
    const failed = events[1]!;
    expect(failed.level).toBe("error");
    expect(failed.errorCode).toBe("unknown");
    expect(String(failed.detail)).toContain("Error: Failed to run the query 'ALTER TABLE");
    expect(String(failed.detail)).toContain(
      "caused by: Error: no such column: new.has_cash_drawer",
    );
    // The stack: its first frame is this file.
    expect(String(failed.detail)).toMatch(/\n\s+at .*node-entry\.test\.ts/);
  });

  it("records the start in the state folder's logs when no log folder is given", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-state-"));
    await runEntry(deps({ stateDir, logDir: undefined }));
    expect((await logEvents(join(stateDir, "logs"))).map((line) => line.event)).toEqual([
      "server.boot_started",
    ]);
  });

  // A copy started beside a running server writes into that server's file: a rotation by the entry
  // would be a second process rotating it, with no lock between the two (`log-file.ts`).
  it("appends its lines to a log file past the server's size limit without rotating it", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    const earlier = `${JSON.stringify({ event: "earlier", pad: "x".repeat(10_000_000) })}\n`;
    await writeFile(join(logDir, "waitron.log"), earlier);
    const failure = new Error("probe");
    await expect(
      runEntry(deps({ logDir, startServer: vi.fn<StartServer>(() => Promise.reject(failure)) })),
    ).rejects.toBe(failure);

    expect((await logEvents(logDir)).map((line) => line.event)).toEqual([
      "earlier",
      "server.boot_started",
      "server.boot_failed",
    ]);
    expect(existsSync(join(logDir, "waitron.log.1"))).toBe(false);
  });

  it("records only that it started when the start succeeds", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    await runEntry(deps({ logDir }));
    expect((await logEvents(logDir)).map((line) => line.event)).toEqual(["server.boot_started"]);
  });

  // A log folder under a regular file cannot be created: the write fails, and the failure path
  // must end exactly as it would have with a working one.
  it("fails the start with its own error and code when the log file cannot be written", async () => {
    const blocker = join(await mkdtemp(join(tmpdir(), "wt-entry-log-")), "a-file");
    await writeFile(blocker, "x");
    const failure = new AppError("server.config_missing", { variable: "WAITRON_PROBE" });
    const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const log = vi.fn();
    await expect(
      runEntry(
        deps({
          logDir: join(blocker, "logs"),
          log,
          writeRecoveryState,
          startServer: vi.fn<StartServer>(() => Promise.reject(failure)),
        }),
      ),
    ).rejects.toBe(failure);
    expect(writeRecoveryState.mock.calls.at(-1)![1].lastErrorCode).toBe("server.config_missing");
    // The first write fails and switches the sink off; the loss is reported once.
    expect(log.mock.calls.filter((call) => call[1] === "log.file_unavailable")).toEqual([
      ["warn", "log.file_unavailable"],
    ]);
  });

  // Through the real migrator: a migration naming a table the venue does not have.
  it("shows a refused migration's own line on the page and the engine's reason in the report", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    const venueDir = await mkdtemp(join(tmpdir(), "wt-venue-"));
    const folder = await mkdtemp(join(tmpdir(), "wt-broken-set-"));
    await mkdir(join(folder, "meta"));
    await writeFile(
      join(folder, "0000_broken.sql"),
      "ALTER TABLE `devices` DROP COLUMN `has_cash_drawer`;",
    );
    await writeFile(
      join(folder, "meta", "_journal.json"),
      JSON.stringify({
        version: "7",
        dialect: "sqlite",
        entries: [{ idx: 0, version: "6", when: 1, tag: "0000_broken", breakpoints: true }],
      }),
    );
    const writeRecoveryState = vi.fn<(stateDir: string, next: RecoveryState) => Promise<void>>(() =>
      Promise.resolve(),
    );
    await expect(
      runEntry(
        deps({
          logDir,
          writeRecoveryState,
          startServer: vi.fn<StartServer>(async () => {
            await applyMigrations(venueDir, [
              { migrationsFolder: folder, migrationsTable: "__drizzle_migrations_broken" },
            ]);
            return { close: () => Promise.resolve() };
          }),
        }),
      ),
    ).rejects.toMatchObject({ code: "migrations.apply_failed" });

    const persisted = writeRecoveryState.mock.calls.at(-1)![1];
    expect(persisted.lastErrorCode).toBe("migrations.apply_failed");
    const { page, report } = await reportAndPageOf(persisted, logDir);
    expect(page.body).toContain("The restaurant&#39;s data is still on this box.");
    expect(report).toContain("no such table: devices");
  });

  it("refuses to start the server when the database is ahead of this image", async () => {
    const startServer = vi.fn<StartServer>(() =>
      Promise.resolve({ close: () => Promise.resolve() }),
    );
    const assertAhead = vi.fn(() =>
      Promise.reject(
        new AppError("provisioning.database_ahead", { set: "core", unknownMigrations: ["ff"] }),
      ),
    );
    await expect(
      runEntry(deps({ assertNotAhead: assertAhead, startServer })),
    ).rejects.toMatchObject({ code: "provisioning.database_ahead" });
    expect(startServer).not.toHaveBeenCalled();
  });

  it("cleans obsolete secrets after staged recovery under the venue hold, before boot", async () => {
    const order: string[] = [];
    await runEntry(
      deps({
        runStagedRestore: async () => {
          order.push("restore");
          return false;
        },
        lockVenue: async () => {
          order.push("lock");
          return {
            release: () => {
              order.push("release");
            },
          };
        },
        clearRestoreSecretFiles: async () => {
          order.push("cleanup");
        },
        startServer: async () => {
          order.push("boot");
          return { close: async () => {} };
        },
      }),
    );
    expect(order).toEqual(["restore", "lock", "cleanup", "boot", "release"]);
  });

  it("checks the replacement, then checks the VENUE DIRECTORY for an ahead database, before the server starts", async () => {
    const order: string[] = [];
    await runEntry(
      deps({
        runStagedRestore: vi.fn(() => {
          order.push("runStagedRestore");
          return Promise.resolve(false);
        }),
        assertReplacementPresent: vi.fn((venueDir: string) => {
          order.push(`assertReplacementPresent:${venueDir}`);
          return Promise.resolve();
        }),
        assertNotAhead: vi.fn((venueDir: string) => {
          order.push(`assertNotAhead:${venueDir}`);
          return Promise.resolve();
        }),
        startServer: vi.fn<StartServer>(() => {
          order.push("startServer");
          return Promise.resolve({ close: () => Promise.resolve() });
        }),
      }),
    );
    // A restore replaces the venue files, so the check has to see what the restore left; and it has
    // to be BEFORE `startServer`, which migrates and then queries the schema. The clearing comes
    // before the check, whose open creates a missing `venue.db`.
    expect(order).toEqual([
      "runStagedRestore",
      "assertReplacementPresent:/venue",
      "assertNotAhead:/venue",
      "startServer",
    ]);
  });

  it("runs a staged reset after a staged restore and before the folder is held for the start", async () => {
    const order: string[] = [];
    await runEntry(
      deps({
        runStagedRestore: vi.fn(() => {
          order.push("runStagedRestore");
          return Promise.resolve(false);
        }),
        runStagedReset: vi.fn(({ stateDir, venueDir }) => {
          order.push(`runStagedReset:${stateDir}:${venueDir}`);
          return Promise.resolve(false);
        }),
        lockVenue: vi.fn(() => {
          order.push("lockVenue");
          return Promise.resolve({ release: () => {} });
        }),
        assertNotAhead: vi.fn(() => {
          order.push("assertNotAhead");
          return Promise.resolve();
        }),
        startServer: vi.fn<StartServer>(() => {
          order.push("startServer");
          return Promise.resolve({ close: () => Promise.resolve() });
        }),
      }),
    );
    expect(order).toEqual([
      "runStagedRestore",
      "runStagedReset:/state:/venue",
      "lockVenue",
      "assertNotAhead",
      "startServer",
    ]);
  });

  it("defaults the ahead check to the real one, not to a no-op", async () => {
    const startServer = vi.fn<StartServer>(() =>
      Promise.resolve({ close: () => Promise.resolve() }),
    );
    const venueDir = await mkdtemp(join(tmpdir(), "wt-ahead-"));
    onTestFinished(() => rm(venueDir, { recursive: true, force: true }));
    await writeFile(join(venueDir, "venue.db"), Buffer.alloc(512, 1));
    await expect(
      runEntry(deps({ assertNotAhead: undefined, venueDir, startServer })),
    ).rejects.toThrow(/not a database/);
    expect(startServer).not.toHaveBeenCalled();
  });
});

/**
 * A venue directory with every migration set applied, beside a migrations root laid out as
 * `<root>/<set name>`. Not `useVenueDb`, which exposes only the handle; the wrapper under test
 * takes the directory. Every set is migrated because a set with no journal table takes a different
 * path.
 */
async function migratedVenue(): Promise<{ venueDir: string; migrationsRoot: string }> {
  const sets = manifestSets();
  const options = migrationOptionsFor(sets, null);
  const migrationsRoot = await mkdtemp(join(tmpdir(), "wt-migrations-"));
  for (const [index, set] of sets.entries()) {
    await symlink(options[index]!.migrationsFolder, join(migrationsRoot, set.name), "dir");
  }
  const venueDir = await mkdtemp(join(tmpdir(), "wt-venue-"));
  await applyMigrations(venueDir, options);
  return { venueDir, migrationsRoot };
}

/**
 * The same root with one set carrying a migration the venue database has never applied: an ordinary
 * upgrade, which is what the entrypoint's check meets on every release that ships one. The set's
 * symlink is replaced by a real copy, so the extra file lands in the copy and never in the source
 * tree.
 */
async function shipOneMigrationMoreThanTheDatabaseHas(
  migrationsRoot: string,
  set: { name: string },
): Promise<void> {
  const folder = join(migrationsRoot, set.name);
  const source = await readlink(folder);
  await rm(folder);
  await cp(source, folder, { recursive: true });
  await writeFile(join(folder, "9999_future.sql"), "create table future_table (id integer);\n");
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
    entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
  };
  journal.entries.push({
    idx: journal.entries.length,
    version: "6",
    when: Date.now(),
    tag: "9999_future",
    breakpoints: true,
  });
  await writeFile(journalPath, JSON.stringify(journal));
}

/** Edits a migrated venue database and closes it again, so the wrapper opens it for itself. */
async function onVenue(venueDir: string, statement: SQL): Promise<void> {
  const store = await openVenueDatabase(venueDir);
  try {
    await store.venue.execute(statement);
  } finally {
    await store.close();
  }
}

describe("a start that finds a failure saved by an earlier one", () => {
  type Build = [version: string | null, machineStart?: string];
  const AHEAD = "provisioning.database_ahead";
  const at = new Date("2026-12-29T10:00:00Z");
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.mocked(bootReader).mockReset();
  });

  function running([version, id]: Build) {
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version });
    vi.mocked(bootReader).mockReturnValue({
      readBoot: () => ({ ms: 0, id: id ?? null }),
      elapsed: () => 0,
    });
  }

  /** What `failures` starts of `before` left behind, on a box now running `now`. */
  function saved(before: Build, now: Build, code = AHEAD, failures = 3) {
    running(before);
    let state = FRESH;
    for (let count = 0; count < failures; count += 1) state = afterFailure(state, code, at);
    running(now);
    return recoveryVolume(state);
  }

  /** One start; a page it serves runs its five-minute timer. */
  async function start(over: Partial<EntryDeps>, shows: string) {
    const serveRecovery = vi.fn(async (app: Hono) => {
      (app as ReturnType<typeof recoveryApp>).startRetry();
    });
    const exit = vi.fn();
    const started = deps({ serveRecovery, exit, ...over });
    await runEntry(started);
    expect(started.startServer).toHaveBeenCalledTimes(shows === "server" ? 1 : 0);
    expect(serveRecovery).toHaveBeenCalledTimes(shows === "page" ? 1 : 0);
    return exit;
  }

  // `then`: the server starts, or the page shows and restarts the box so often in five minutes.
  it.each<[string, Build, Build, then: "server" | 0 | 1, code?: string, writable?: boolean]>([
    ["a different version starts at once", ["1.2.2"], ["1.2.3"], "server"],
    ["a version starts at once after a build without a number", [null], ["1.2.3"], "server"],
    ["a build without a number starts at once after a version", ["1.2.2"], [null], "server"],
    ["a different version", ["1.2.2"], ["1.2.3"], "server", "migrations.apply_failed"],
    ["a different version", ["1.2.2"], ["1.2.3"], "server", "migrations.incomplete"],
    ["the same version still shows it", ["1.2.2", "a"], ["1.2.2", "a"], 0],
    ["another build without a number still shows it", [null, "a"], [null, "b"], 1],
    ["an unknown machine start before tries nothing", ["1.2.2"], ["1.2.2", "b"], 0],
    ["an unknown machine start now tries nothing", ["1.2.2", "a"], ["1.2.2"], 0],
    ["an unwritten state keeps it, new version", ["1.2.2"], ["1.2.3"], 1, AHEAD, false],
    ["an unwritten state keeps it, new start", ["1.2.2", "a"], ["1.2.2", "b"], 0, AHEAD, false],
  ])("on a box that shows the page, %s (%j, %j, %s, %s)", async (...row) => {
    const [, before, now, then, code, writable = true] = row;
    const { deps: volume, current } = saved(before, now, code);
    const readOnly = Object.assign(new Error("read-only"), { code: "EROFS" });
    if (!writable) volume.writeRecoveryState.mockRejectedValue(readOnly);
    const server = then === "server";
    const exit = await start(volume, server ? "server" : "page");
    expect(current()).toMatchObject(server ? { failures: 1, clears: 1 } : { failures: 3 });
    expect(volume.writeRecoveryState).toHaveBeenCalledTimes(server ? 2 : writable ? 0 : 1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(exit).toHaveBeenCalledTimes(server ? 0 : then);
  });

  it.each<[string, number, Build, left: number, next: string]>([
    ["a different version gets three tries of its own", 2, ["1.2.3", "a"], 1, "server"],
    ["a machine restart below three adds no page", 1, ["1.2.2", "b"], 2, "server"],
    ["a machine restart at the page gives one try", 3, ["1.2.2", "b"], 1, "page"],
  ])("when the start fails again, %s", async (...row) => {
    const [, failures, now, left, next] = row;
    const volume = saved(["1.2.2", "a"], now, AHEAD, failures);
    const error = new AppError("migrations.set_missing", { name: "x", folder: "y" });
    const startServer = vi.fn(() => Promise.reject(error));
    await expect(runEntry(deps({ ...volume.deps, startServer }))).rejects.toBe(error);
    expect(startServer).toHaveBeenCalledOnce();
    const level = next === "page" ? "recovery" : "normal";
    expect(volume.current()).toMatchObject({ failures: left, level, version: now[0] });
    await start(volume.deps, next);
  });

  it.each([0, 1])(
    "a box that stopped itself over altered invoice protections shows the page on a new version and never starts by itself (%i failures)",
    async (failures) => {
      const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-refused-"));
      onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
      const old: Build = ["1.2.2", "a"];
      const counted = saved(old, old, "server.boot_incomplete", failures).current();
      const triggers = { missing: [], altered: ["verifactu_records_no_update"] };
      const refused = refusedWhileRunning(counted, "append_only.triggers_changed", at, triggers);
      await writeRecoveryState(stateDir, refused);
      const volume = recoveryVolume(await readRecoveryState(stateDir)).deps;
      running(["1.2.3", "b"]);
      const exit = await start(volume, "page");
      for (const wait of [300_000, 18_000_000]) {
        await vi.advanceTimersByTimeAsync(wait);
        expect(exit).not.toHaveBeenCalled();
        expect(volume.writeRecoveryState).not.toHaveBeenCalled();
      }
    },
  );
});

describe("every change to recovery.json happens inside the recovery lock", () => {
  /** A volume whose read and write record whether the lock was held at the time. */
  function lockedVolume(initial: RecoveryState) {
    let stored = initial;
    let held = 0;
    const outside: string[] = [];
    return {
      current: () => stored,
      outside,
      deps: {
        withRecoveryLock: async <T>(stateDir: string, body: () => Promise<T>) => {
          expect(stateDir).toBe("/state");
          held += 1;
          try {
            return await body();
          } finally {
            held -= 1;
          }
        },
        readRecoveryState: vi.fn(() => Promise.resolve(stored)),
        writeRecoveryState: vi.fn((_stateDir: string, next: RecoveryState) => {
          if (held === 0) outside.push(`write ${next.failures} ${next.lastErrorCode}`);
          stored = next;
          return Promise.resolve();
        }),
      },
    };
  }

  const inUse = () =>
    Promise.reject(new AppError("provisioning.database_in_use", { database: "/venue" }));
  const at = new Date("2026-09-24T12:00:00.000Z");
  const holder = (heartbeatAt: string): VenueHolder => ({
    kind: "server",
    pid: 7,
    host: "box",
    lockedAt: "2026-09-24T11:00:00.000Z",
    heartbeatAt,
  });

  it("the count before the boot, and the classified failure after it", async () => {
    const volume = lockedVolume(FRESH);
    await expect(
      runEntry(
        deps({
          ...volume.deps,
          startServer: vi.fn(() =>
            Promise.reject(
              new AppError("migrations.set_missing", { name: "core", folder: "/app/drizzle" }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    expect(volume.deps.writeRecoveryState).toHaveBeenCalledTimes(2);
    expect(volume.outside).toEqual([]);
  });

  it("the start's write-back on a nearly full disk", async () => {
    const volume = lockedVolume(FRESH);
    await expect(
      runEntry(
        deps({
          ...volume.deps,
          statfs: async () => ({ bavail: 0, frsize: 4096 }),
          startServer: vi.fn(() =>
            Promise.reject(
              new AppError("migrations.set_missing", { name: "core", folder: "/app/drizzle" }),
            ),
          ),
        }),
      ),
    ).rejects.toThrow();
    expect(volume.deps.writeRecoveryState).toHaveBeenCalledTimes(3);
    expect(volume.outside).toEqual([]);
  });

  it("the undo of a start a live holder refused, and the count of one a stalled holder refused", async () => {
    for (const heartbeatAt of ["2026-09-24T11:59:55.000Z", "2026-09-24T11:59:00.000Z"]) {
      const volume = lockedVolume(FRESH);
      await expect(
        runEntry(
          deps({
            ...volume.deps,
            startServer: vi.fn(inUse),
            readVenueHolder: () => holder(heartbeatAt),
            now: () => at,
          }),
        ),
      ).rejects.toThrow();
      expect(volume.deps.writeRecoveryState).toHaveBeenCalledTimes(2);
      expect(volume.outside).toEqual([]);
    }
  });

  it("the stayed-up clear", async () => {
    const volume = lockedVolume({ ...FRESH, failures: 2 });
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    await runEntry(deps({ ...volume.deps, scheduleStayedUp }));
    scheduleStayedUp.mock.calls[0]![1]();
    await vi.waitFor(() => expect(volume.current()).toStrictEqual({ ...FRESH, clears: 1 }));
    expect(volume.outside).toEqual([]);
  });

  it("the take-back of a restart the server asked for", async () => {
    const volume = lockedVolume(FRESH);
    let handed: { beforeRestart?: () => Promise<void> } | undefined;
    await runEntry(
      deps({
        ...volume.deps,
        installShutdownHandlers: (server: { beforeRestart?: () => Promise<void> }) =>
          void (handed = server),
      }),
    );
    await handed!.beforeRestart!();
    expect(volume.current()).toStrictEqual(FRESH);
    expect(volume.deps.writeRecoveryState).toHaveBeenCalledTimes(2);
    expect(volume.outside).toEqual([]);
  });

  it("the recovery page's retry", async () => {
    const volume = lockedVolume({ ...FRESH, failures: 3, level: levelFor(3) });
    let served: Hono | undefined;
    const exit = vi.fn();
    await runEntry(
      deps({
        ...volume.deps,
        serveRecovery: (app: Hono) => {
          served = app;
          return Promise.resolve(undefined);
        },
        exit,
      }),
    );
    await served!.request("/recovery-api/retry", { method: "POST" });
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(volume.current()).toStrictEqual({ ...FRESH, clears: 1, triedAgain: true });
    expect(volume.outside).toEqual([]);
  });
});

describe("a start refused the venue folder by a holder with an injected heartbeat", () => {
  const at = new Date("2026-09-24T12:00:00.000Z");
  const inUse = () =>
    Promise.reject(new AppError("provisioning.database_in_use", { database: "/venue" }));

  it("names the live holder's kind in its log line", async () => {
    const log = vi.fn();
    await expect(
      runEntry(
        deps({
          startServer: vi.fn(inUse),
          readVenueHolder: () => ({
            kind: "rejoin",
            pid: 7,
            host: "box",
            lockedAt: "2026-09-24T11:00:00.000Z",
            heartbeatAt: "2026-09-24T11:59:31.000Z",
          }),
          now: () => at,
          log,
        }),
      ),
    ).rejects.toThrow();
    expect(log).toHaveBeenCalledWith("warn", "recovery.venue_held", { holderKind: "rejoin" });
  });

  it("a live holder's refusal keeps what another writer put in recovery.json meanwhile", async () => {
    const live: VenueHolder = {
      kind: "server",
      pid: 7,
      host: "box",
      lockedAt: "2026-09-24T11:00:00.000Z",
      heartbeatAt: "2026-09-24T11:59:55.000Z",
    };
    const before: RecoveryState = { ...FRESH, failures: 1, lastErrorCode: "x" };
    const otherStart = (current: RecoveryState) => ({
      ...current,
      failures: current.failures + 1,
      lastErrorCode: "provisioning.database_ahead",
    });
    for (const [label, meanwhile, expected] of [
      [
        "another start's failure",
        otherStart,
        { failures: 2, lastErrorCode: "provisioning.database_ahead" },
      ],
      ["the running server's clear", () => FRESH, FRESH],
    ] as const) {
      const volume = recoveryVolume(before);
      await expect(
        runEntry(
          deps({
            ...volume.deps,
            startServer: vi.fn(() => {
              void volume.deps.writeRecoveryState("/state", meanwhile(volume.current()));
              return inUse();
            }),
            readVenueHolder: () => live,
            now: () => at,
          }),
        ),
        label,
      ).rejects.toThrow();
      expect(volume.current(), label).toMatchObject(expected);
    }
  });

  it("reads the holder from the VENUE directory", async () => {
    const readVenueHolder = vi.fn(() => null);
    await expect(
      runEntry(deps({ startServer: vi.fn(inUse), readVenueHolder, now: () => at })),
    ).rejects.toThrow();
    expect(readVenueHolder).toHaveBeenCalledWith("/venue");
  });

  it("counts a refusal by a holder whose heartbeat is exactly the stale bound old", async () => {
    const volume = recoveryVolume(FRESH);
    const log = vi.fn();
    await expect(
      runEntry(
        deps({
          ...volume.deps,
          startServer: vi.fn(inUse),
          readVenueHolder: () => ({
            kind: "provisioning",
            pid: 7,
            host: "box",
            lockedAt: "2026-09-24T11:00:00.000Z",
            heartbeatAt: "2026-09-24T11:59:30.000Z",
          }),
          now: () => at,
          log,
        }),
      ),
    ).rejects.toMatchObject({ code: "provisioning.database_in_use" });
    expect(volume.current()).toStrictEqual({
      failures: 1,
      level: "normal",
      lastErrorCode: "provisioning.database_holder_stalled",
      lastFailureAt: at.toISOString(),
      clears: 0,
      holderKind: "provisioning",
    });
    expect(log).toHaveBeenCalledWith("warn", "recovery.venue_holder_stalled", {
      holderKind: "provisioning",
      lockedAt: "2026-09-24T11:00:00.000Z",
      heartbeatAt: "2026-09-24T11:59:30.000Z",
    });
  });
});

const TEST_TIMEOUT_MS = 60_000;

// A real second process holds the venue folder through `@waitron/db`'s own lock, which writes the
// holder file beside it. The refused start runs the real ahead check (which opens the folder and is
// refused), the real holder reader, and the real `recovery.json` read, write and lock in a temporary
// state directory. Only the clock is moved, to make the live holder's heartbeat look old.
describe("a start refused the venue folder by a real second process", () => {
  const HOLDER_TIMEOUT_MS = 20_000;
  const holders: ChildProcess[] = [];
  const dirs: string[] = [];
  afterEach(async () => {
    for (const child of holders.splice(0)) child.kill("SIGKILL");
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function tempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  }

  /** Starts a process that holds `venueDir` until killed. `kind` names it through the store's
   *  holder file; `null` holds the bare engine lock and writes no holder file. */
  async function holdVenue(venueDir: string, kind: string | null): Promise<void> {
    const script =
      kind === null
        ? `import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
mkdirSync(process.argv[1], { recursive: true });
const connection = new DatabaseSync(process.argv[1] + "/venue.lock");
connection.exec("begin immediate");
process.stdout.write("held");
setInterval(() => connection, 1000);`
        : `const db = await import(${JSON.stringify(import.meta.resolve("@waitron/db"))});
db.setVenueHolderKind(${JSON.stringify(kind)});
await db.lockVenueDatabase(process.argv[1]);
process.stdout.write("held");
setInterval(() => {}, 1000);`;
    const child = spawn(
      process.execPath,
      ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", script, venueDir],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    holders.push(child);
    const deadline = setTimeout(() => child.kill("SIGKILL"), HOLDER_TIMEOUT_MS);
    child.on("exit", () => clearTimeout(deadline));
    await new Promise<void>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => chunk.toString().includes("held") && resolve());
      child.on("exit", (code) => reject(new Error(`holder exited before holding (${code})`)));
    });
  }

  async function refusedStart(stateDir: string, venueDir: string, now: () => Date, log = vi.fn()) {
    await expect(
      runEntry(
        deps({
          stateDir,
          venueDir,
          assertNotAhead: undefined,
          runStagedRestore: vi.fn(() => Promise.resolve(false)),
          readRecoveryState,
          writeRecoveryState,
          withRecoveryLock: undefined,
          now,
          log,
        }),
      ),
    ).rejects.toMatchObject({ code: "provisioning.database_in_use" });
  }

  /** The page with no language asked for, and the page a Spanish browser gets. */
  async function recoveryPage(
    stateDir: string,
    venueDir: string,
  ): Promise<{ english: string; spanish: string; report: string }> {
    let served: Hono | undefined;
    await runEntry(
      deps({
        stateDir,
        venueDir,
        readRecoveryState,
        writeRecoveryState,
        withRecoveryLock: undefined,
        serveRecovery: (app: Hono) => {
          served = app;
          return Promise.resolve(undefined);
        },
      }),
    );
    return {
      english: await (await served!.request("/")).text(),
      spanish: await (
        await served!.request("/", { headers: { "Accept-Language": "es-ES" } })
      ).text(),
      report: await (await served!.request("/recovery-api/report")).text(),
    };
  }

  const oneFailure: RecoveryState = {
    failures: 1,
    level: "normal",
    lastErrorCode: "migrations.set_missing",
    lastFailureAt: "2026-09-20T10:00:00.000Z",
    clears: 0,
  };

  it(
    "a live holder: the count stays as it was, and the log names the holder's kind",
    async () => {
      const stateDir = await tempDir("wt-entry-state-");
      const venueDir = join(await tempDir("wt-entry-venue-"), "venue");
      await writeRecoveryState(stateDir, oneFailure);
      await holdVenue(venueDir, "restore");
      const log = vi.fn();
      await refusedStart(stateDir, venueDir, () => new Date(), log);
      expect(await readRecoveryState(stateDir)).toStrictEqual(oneFailure);
      expect(log).toHaveBeenCalledWith("warn", "recovery.venue_held", { holderKind: "restore" });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "a stalled holder: each refusal counts, and the third reaches the page, whose report names the holder",
    async () => {
      const stateDir = await tempDir("wt-entry-state-");
      const venueDir = join(await tempDir("wt-entry-venue-"), "venue");
      await holdVenue(venueDir, "restore");
      // The live holder rewrites its heartbeat every 5 s; a clock a minute ahead reads it as old.
      const later = () => new Date(Date.now() + 60_000);
      for (let start = 0; start < 3; start += 1) await refusedStart(stateDir, venueDir, later);
      expect(await readRecoveryState(stateDir)).toMatchObject({
        failures: 3,
        level: "recovery",
        lastErrorCode: "provisioning.database_holder_stalled",
        holderKind: "restore",
      });
      const page = await recoveryPage(stateDir, venueDir);
      expect(page.english).toContain("Part of Waitron is stuck.");
      expect(page.spanish).toContain("Una parte de Waitron se ha quedado bloqueada.");
      expect(page.report).toContain("\nStuck program: a restore from a backup\n");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "a restore still placing keeps its set-aside folder, even with the new venue.db already in",
    async () => {
      const stateDir = await tempDir("wt-entry-state-");
      const venueDir = join(await tempDir("wt-entry-venue-"), "venue");
      await holdVenue(venueDir, "restore");
      // The moment after the incoming file is renamed in and before its folder is removed.
      const aside = join(venueDir, ".venue.db-replaced-x9Y8z7");
      await mkdir(aside);
      await writeFile(join(aside, "venue.db"), "old rows");
      const saved = await migratedVenue();
      dirs.push(saved.venueDir, saved.migrationsRoot);
      await cp(join(saved.venueDir, "venue.db"), join(venueDir, "venue.db"));
      await expect(
        runEntry(
          deps({
            stateDir,
            venueDir,
            lockVenue: undefined,
            assertReplacementPresent: undefined,
            runStagedRestore: vi.fn(() => Promise.resolve(false)),
            readRecoveryState,
            writeRecoveryState,
            withRecoveryLock: undefined,
          }),
        ),
      ).rejects.toMatchObject({ code: "provisioning.database_in_use" });
      expect(await readFile(join(aside, "venue.db"), "utf8")).toBe("old rows");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "a box that lost its own record reaches a page whose only choice is Try again",
    async () => {
      const stateDir = await tempDir("wt-entry-state-");
      const venueDir = join(await tempDir("wt-entry-venue-"), "venue");
      for (let start = 0; start < 3; start += 1) {
        await expect(
          runEntry(
            deps({
              stateDir,
              venueDir,
              readRecoveryState,
              writeRecoveryState,
              withRecoveryLock: undefined,
              startServer: vi.fn<StartServer>(() =>
                Promise.reject(new AppError("node.state_missing", {})),
              ),
            }),
          ),
        ).rejects.toMatchObject({ code: "node.state_missing" });
      }
      expect(await readRecoveryState(stateDir)).toMatchObject({
        level: "recovery",
        lastErrorCode: "node.state_missing",
      });
      const page = await recoveryPage(stateDir, venueDir);
      const choices = (html: string) =>
        [
          ...html
            .slice(html.indexOf("</header>"))
            .matchAll(/<form[^>]*action="([^"?]*)[^>]*>|<button[^>]*>([^<]*)<\/button>/g),
        ].map((match) => match[1] ?? match[2]);
      expect(choices(page.english)).toEqual(["/recovery-api/retry", "Try again"]);
      expect(choices(page.spanish)).toEqual(["/recovery-api/retry", "Reintentar"]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "a holder with no holder file: each refusal counts, and the report names no particular program",
    async () => {
      const stateDir = await tempDir("wt-entry-state-");
      const venueDir = join(await tempDir("wt-entry-venue-"), "venue");
      await holdVenue(venueDir, null);
      for (let start = 0; start < 3; start += 1) {
        await refusedStart(stateDir, venueDir, () => new Date());
      }
      const state = await readRecoveryState(stateDir);
      expect(state).toMatchObject({
        failures: 3,
        level: "recovery",
        lastErrorCode: "provisioning.database_holder_stalled",
      });
      expect(state).not.toHaveProperty("holderKind");
      const page = await recoveryPage(stateDir, venueDir);
      expect(page.english).toContain("Part of Waitron is stuck.");
      expect(page.report).not.toContain("Stuck program");
    },
    TEST_TIMEOUT_MS,
  );
});

// `restoreDatabase` (restore-file-placement.ts) moves the old database into a `.venue.db-replaced-` folder and
// can leave that folder behind. The real venue lock and the real folder, in a temporary directory.
describe("a start with a folder a restore set the old database aside into", () => {
  const CHALLENGE_TIMEOUT_MS = 10_000;
  const dirs: string[] = [];
  const openStores: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of openStores.splice(0)) await close();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  /** Another process tries for the venue folder's hold (`begin immediate` on `venue.lock`) without
   *  waiting, and lets it go at once. Anything but a busy refusal prints its message, so a broken
   *  challenger reads as neither answer. */
  function secondProcessAsks(venueDir: string): string {
    const script = `import { DatabaseSync } from "node:sqlite";
const connection = new DatabaseSync(process.argv[1] + "/venue.lock");
connection.exec("pragma busy_timeout = 0");
try {
  connection.exec("begin immediate");
  process.stdout.write("admitted");
} catch (error) {
  process.stdout.write(error.errcode === 5 ? "refused" : String(error));
}`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script, venueDir], {
      encoding: "utf8",
      timeout: CHALLENGE_TIMEOUT_MS,
    });
    return result.stdout;
  }

  async function venueWithAside(asideFiles: string[]) {
    const root = await mkdtemp(join(tmpdir(), "wt-entry-aside-"));
    dirs.push(root);
    const venueDir = join(root, "venue");
    const folder = ".venue.db-replaced-a1B2c3";
    await mkdir(join(venueDir, folder), { recursive: true });
    for (const name of asideFiles) await writeFile(join(venueDir, folder, name), "old rows");
    return { venueDir, folder, aside: join(venueDir, folder) };
  }

  async function replacedVenue() {
    const { venueDir, aside } = await venueWithAside(["venue.db"]);
    const stateDir = dirname(venueDir);
    const saved = await migratedVenue();
    dirs.push(saved.venueDir, saved.migrationsRoot);
    await cp(join(saved.venueDir, "venue.db"), join(venueDir, "venue.db"));
    return { venueDir, aside, stateDir };
  }

  it.each([
    "flows/setup/record.json",
    "venue/first-setup-deleting.json",
    "environment-recovery-move.json",
    "go-live/swap.json",
    "pending-adoption.json",
    "replaced-reset.json",
  ])("keeps the previous restaurant before the first count with %s", async (marker) => {
    const { venueDir, aside, stateDir } = await replacedVenue();
    const file = join(stateDir, marker);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "broken");
    const log = vi.fn();
    await clearBeforeCount(venueDir, stateDir, lockVenueDatabase, log);
    expect(await readFile(join(aside, "venue.db"), "utf8")).toBe("old rows");
    if (marker.startsWith("venue/"))
      expect(log.mock.calls[0]).toEqual([
        "warn",
        "storage.start_cleanup_failed",
        { errno: null, errorCode: "setup.start_again_incomplete" },
      ]);
  });

  it.each([
    [null, false, false],
    [null, true, false],
    ["first-start", false, false],
    ["first-start", true, false],
    ["staged", false, true],
    ["placing", false, true],
    ["unknown", false, true],
    ["reset", false, true],
  ] as const)(
    "first space count with phase %s and recovery %s keeps saved files: %s",
    async (phase, recovery, keep) => {
      const { venueDir, aside, stateDir } = await replacedVenue();
      if (phase === "reset") await writeFile(join(stateDir, "reset-request.json"), "{}");
      else if (phase) {
        const flow = join(stateDir, "flows/restore");
        await mkdir(flow, { recursive: true });
        await writeFile(join(flow, "record.json"), JSON.stringify({ version: 1, phase }));
      }
      const counts: boolean[] = [];
      vi.mocked(checkCopyIntegrity).mockClear();
      const entry = deps({
        stateDir,
        venueDir,
        lockVenue: undefined,
        assertReplacementPresent: undefined,
        statfs: async () => {
          counts.push(existsSync(aside));
          return { bavail: 2 ** 32, frsize: 1 };
        },
        runStagedRestore: async () => false,
        runStagedReset: async () => false,
        ...(recovery ? recoveryVolume({ ...FRESH, failures: 3, level: levelFor(3) }).deps : {}),
      });
      await runEntry(entry);
      expect(counts[0]).toBe(keep);
      expect(checkCopyIntegrity).toHaveBeenCalledTimes(keep ? 0 : 1);
      if (keep) expect(await readFile(join(aside, "venue.db"), "utf8")).toBe("old rows");
      expect(recovery ? entry.serveRecovery : entry.startServer).toHaveBeenCalledOnce();
    },
  );

  it.each(["short", "corrupt", "timeout", "empty", "rollback"])(
    "protects the last readable restaurant when the current database check meets %s",
    async (problem) => {
      const { venueDir, folder, aside } = await venueWithAside([]);
      const saved = await migratedVenue();
      dirs.push(saved.venueDir, saved.migrationsRoot);
      const previous = join(aside, "venue.db");
      const before = await readFile(join(saved.venueDir, "venue.db"));
      await writeFile(previous, before);
      const current = join(venueDir, "venue.db");
      const bytes = Buffer.from(before);
      if (problem === "corrupt") {
        using db = new DatabaseSync(previous, { readOnly: true });
        const page = db.prepare("select rootpage from sqlite_schema where name = 'persons'").get()!;
        bytes[(Number(page.rootpage) - 1) * before.readUInt16BE(16)] = 0xff;
      }
      const length = problem === "short" ? 16 : problem === "empty" ? 0 : bytes.length;
      await writeFile(current, bytes.subarray(0, length));
      if (problem === "rollback") {
        using db = new DatabaseSync(current);
        db.exec("pragma journal_mode = delete");
      }
      const check = vi.mocked(checkCopyIntegrity).mockClear();
      const entry = deps({
        venueDir,
        lockVenue: undefined,
        assertReplacementPresent: undefined,
        migrationsRoot: saved.migrationsRoot,
        ...(problem === "empty" ? { assertNotAhead: undefined } : {}),
      });
      if (problem === "empty") {
        for (let attempt = 0; attempt < 2; attempt++) {
          await expect(runEntry(entry)).rejects.toMatchObject({
            code: "restore.database_set_aside",
            params: { folder },
          });
          expect(await readFile(current)).toHaveLength(0);
        }
        await expect(
          runBreakGlassReset({
            argv: [],
            env: { WAITRON_VENUE_DIR: venueDir, WAITRON_BREAKGLASS_PASSWORD: "test-password-only" },
            out: vi.fn(),
          }),
        ).rejects.toThrow(/no such table/);
        expect((await stat(current)).size).toBeGreaterThan(0);
        await expect(runEntry(entry)).rejects.toMatchObject({ code: "restore.database_set_aside" });
        expect(entry.startServer).not.toHaveBeenCalled();
      } else {
        const timeout = new AppError("handover.copy_check_failed", { module: "core" });
        if (problem === "timeout") check.mockRejectedValueOnce(timeout);
        await runEntry(entry);
        expect(entry.startServer).toHaveBeenCalledOnce();
        expect(entry.log).toHaveBeenCalledWith(
          "warn",
          "restore.db.aside_kept",
          problem === "timeout"
            ? { folder, reason: "check_failed", errorCode: "handover.copy_check_failed" }
            : { folder, reason: "check_not_passed" },
        );
      }
      expect((await readFile(previous)).equals(before)).toBe(true);
      if (problem === "timeout" || problem === "corrupt") {
        const file = await realpath(current);
        expect(check).toHaveBeenCalledExactlyOnceWith(file, { limitMs: 120_000 });
      } else expect(check).not.toHaveBeenCalled();
    },
  );

  it("removes the folder beside a venue database before the server starts", async () => {
    const { venueDir, folder, aside } = await venueWithAside(["venue.db", "venue.db-wal"]);
    const saved = await migratedVenue();
    dirs.push(saved.venueDir, saved.migrationsRoot);
    const before = await readFile(join(saved.venueDir, "venue.db"));
    await writeFile(join(venueDir, "venue.db"), before);
    let presentAtStart: boolean | undefined;
    const startServer = vi.fn<StartServer>(() => {
      presentAtStart = existsSync(aside);
      return Promise.resolve({ close: () => Promise.resolve() });
    });
    const log = vi.fn();
    await runEntry(
      deps({
        venueDir,
        lockVenue: undefined,
        assertReplacementPresent: undefined,
        startServer,
        log,
      }),
    );
    expect(startServer).toHaveBeenCalledOnce();
    expect(presentAtStart).toBe(false);
    expect((await readFile(join(venueDir, "venue.db"))).equals(before)).toBe(true);
    expect(log).toHaveBeenCalledWith("info", "restore.db.aside_removed", { folder });
    vi.mocked(checkCopyIntegrity).mockClear();
    await runEntry(deps({ venueDir, lockVenue: undefined, assertReplacementPresent: undefined }));
    await mkdir(aside);
    await runEntry(deps({ venueDir, lockVenue: undefined, assertReplacementPresent: undefined }));
    expect(existsSync(aside)).toBe(false);
    expect(checkCopyIntegrity).not.toHaveBeenCalled();
  });

  it("keeps a folder holding a database when no venue database is beside it, and refuses the start naming it", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-log-"));
    const { venueDir, folder, aside } = await venueWithAside(["venue.db"]);
    const volume = recoveryVolume(FRESH);
    const startServer = vi.fn<StartServer>();
    const assertAhead = vi.fn(() => Promise.resolve());
    await expect(
      runEntry(
        deps({
          venueDir,
          lockVenue: undefined,
          assertReplacementPresent: undefined,
          startServer,
          assertNotAhead: assertAhead,
          logDir,
          ...volume.deps,
        }),
      ),
    ).rejects.toMatchObject({ code: "restore.database_set_aside", params: { folder } });
    expect(await readFile(join(aside, "venue.db"), "utf8")).toBe("old rows");
    expect(existsSync(join(venueDir, "venue.db"))).toBe(false);
    expect(assertAhead).not.toHaveBeenCalled();
    expect(startServer).not.toHaveBeenCalled();
    expect(volume.current().lastErrorCode).toBe("restore.database_set_aside");
    const { report } = await reportAndPageOf(volume.current(), logDir);
    expect(report.split("Log tail")[0]).toContain(`params: {"folder":"${folder}"}`);
  });

  it("lets go of its hold on the venue folder once the server has started, or has failed to", async () => {
    for (const started of [true, false]) {
      const order: string[] = [];
      const startServer = vi.fn<StartServer>(() => {
        order.push("startServer");
        return started
          ? Promise.resolve({ close: () => Promise.resolve() })
          : Promise.reject(new Error("boot failed"));
      });
      const lockVenue = vi.fn((venueDir: string) => {
        order.push(`lock:${venueDir}`);
        return Promise.resolve({ release: () => void order.push("release") });
      });
      await runEntry(deps({ lockVenue, startServer })).catch(() => {});
      expect(order).toStrictEqual(["lock:/venue", "startServer", "release"]);
    }
  });

  // The real lock and a real second process. Beyond the mocked-lock case above: another process is
  // refused the folder while the server is starting and after it has started with its store open,
  // and the lock is released after both a thrown and a rejected start.
  it(
    "holds the venue folder against another process while the server starts, and lets it go when the server fails to start",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "wt-entry-aside-"));
      dirs.push(root);
      const venueDir = join(root, "venue");
      await mkdir(venueDir);

      let whileStarting: string | undefined;
      await runEntry(
        deps({
          venueDir,
          lockVenue: undefined,
          startServer: vi.fn<StartServer>(async () => {
            // Yield first, so a hold released after `startServer` is called but before it settles
            // is seen.
            await new Promise((resolve) => setImmediate(resolve));
            whileStarting = secondProcessAsks(venueDir);
            const store = await openVenueDatabase(venueDir);
            openStores.push(() => store.close());
            return { close: () => store.close() };
          }),
        }),
      );
      expect(whileStarting).toBe("refused");
      expect(secondProcessAsks(venueDir)).toBe("refused");
      await openStores.pop()!();
      expect(secondProcessAsks(venueDir)).toBe("admitted");

      const failedStarts = [
        vi.fn<StartServer>(() => {
          throw new Error("threw");
        }),
        vi.fn<StartServer>(() => Promise.reject(new Error("rejected"))),
      ];
      for (const startServer of failedStarts) {
        await expect(
          runEntry(deps({ venueDir, lockVenue: undefined, startServer })),
        ).rejects.toThrow();
        expect(startServer).toHaveBeenCalledOnce();
        expect(secondProcessAsks(venueDir)).toBe("admitted");
      }
    },
    TEST_TIMEOUT_MS,
  );

  it("removes an EMPTY folder even when no venue database is beside it", async () => {
    const { venueDir, aside } = await venueWithAside([]);
    const { migrationsRoot } = await migratedVenue();
    const startServer = vi.fn<StartServer>(() =>
      Promise.resolve({ close: () => Promise.resolve() }),
    );
    // The real ahead check opens the folder while the start holds it: one process shares the hold.
    await runEntry(
      deps({
        venueDir,
        migrationsRoot,
        lockVenue: undefined,
        assertReplacementPresent: undefined,
        assertNotAhead: undefined,
        startServer,
      }),
    );
    expect(startServer).toHaveBeenCalledOnce();
    expect(existsSync(aside)).toBe(false);
  });
});

describe("assertNotAhead", () => {
  const core = manifestSets().find((set) => set.name === "core")!;

  // The entrypoint runs this check before anything migrates, so the database it judges is routinely
  // one release behind the image. Fails if `unknownHashes` stops comparing in one direction only.
  it("does not refuse a venue database BEHIND this image", async () => {
    const { venueDir, migrationsRoot } = await migratedVenue();
    await shipOneMigrationMoreThanTheDatabaseHas(migrationsRoot, core);
    await expect(assertNotAhead(venueDir, migrationsRoot)).resolves.toBeUndefined();
  });

  // A first boot: no set has a journal table yet. Failing here means a box restart-loops into
  // recovery on its very first boot.
  it("a VIRGIN venue directory passes the ahead check", async () => {
    const { migrationsRoot } = await migratedVenue();
    const venueDir = await mkdtemp(join(tmpdir(), "wt-venue-virgin-"));
    await expect(assertNotAhead(venueDir, migrationsRoot)).resolves.toBeUndefined();
  });

  it("refuses a venue database AHEAD of this image", async () => {
    const { venueDir, migrationsRoot } = await migratedVenue();
    await onVenue(
      venueDir,
      sql.raw(
        `insert into "${core.table}" ("hash", "created_at") values ('deadbeefhash', 9999999999999)`,
      ),
    );
    await expect(assertNotAhead(venueDir, migrationsRoot)).rejects.toMatchObject({
      code: "provisioning.database_ahead",
      params: { set: "core", unknownMigrations: ["deadbeefhash"] },
    });
  });
});

describe("serveRecovery's bind failure", () => {
  it("rejects with the classified listen failure rather than leaving a page-less container up", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-bind-"));
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: FRESH,
      logDir: stateDir,
      onRetry: () => Promise.resolve(),
    });
    const first = await serveRecovery(app, { stateDir, port: 0, log: vi.fn() });
    const address = first.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    try {
      await expect(serveRecovery(app, { stateDir, port, log: vi.fn() })).rejects.toMatchObject({
        code: "server.listen_failed",
        params: { port, code: "EADDRINUSE" },
      });
    } finally {
      await new Promise<void>((resolve) => first.close(() => resolve()));
    }
  });
});

describe("serveStartClockWaiting", () => {
  it("listens through serveRecovery and stops listening when closed", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-waiting-"));
    const log = vi.fn();
    const served = await serveStartClockWaiting(new Hono(), { stateDir, port: 0, log });
    const listening = log.mock.calls.find((call) => call[1] === "recovery.listening");
    const port = (listening![2] as { port: number }).port;
    const connect = () =>
      new Promise<void>((resolve, reject) => {
        const socket = new Socket();
        socket.once("connect", () => {
          socket.destroy();
          resolve();
        });
        socket.once("error", reject);
        socket.connect(port, "127.0.0.1");
      });
    await connect();
    await served.close();
    await expect(connect()).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });
});

describe("serveRecovery's landing listener", () => {
  it("starts the landing listener beside the recovery server and closes it on teardown", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-landing-"));
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: FRESH,
      logDir: stateDir,
      onRetry: () => Promise.resolve(),
    });
    // An injected stand-in rather than a real port-80 bind: under test is that recovery starts it
    // and closes it.
    const close = vi.fn(() => Promise.resolve());
    const startLanding = vi.fn(() => ({ close }));
    const landing = {
      landingPort: 80,
      httpHost: "0.0.0.0",
      stateDir,
      httpPort: 8080,
      boxAddresses: undefined,
      tls: undefined,
    };
    const server = await serveRecovery(app, {
      stateDir,
      port: 0,
      log: vi.fn(),
      landing,
      startLanding,
    });
    try {
      expect(startLanding).toHaveBeenCalledWith(
        {
          ...landing,
          connection: expect.objectContaining({ stateDir, onRepaired: expect.any(Function) }),
        },
        expect.any(Function),
      );
      expect(close).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    // Closing the recovery server cascades to the landing listener.
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
  });

  it("swallows a landing listener that fails to close when the recovery server is torn down", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-landing3-"));
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: FRESH,
      logDir: stateDir,
      onRetry: () => Promise.resolve(),
    });
    // A plain function, not `vi.fn`: a spy attaches its own handlers to a returned promise, which
    // would mark the rejection handled whether or not the code under test does.
    let closes = 0;
    const close = (): Promise<void> => {
      closes += 1;
      return Promise.reject(new Error("landing close failed"));
    };
    const server = await serveRecovery(app, {
      stateDir,
      port: 0,
      log: vi.fn(),
      landing: {
        landingPort: 80,
        httpHost: "0.0.0.0",
        stateDir,
        httpPort: 8080,
        boxAddresses: undefined,
        tls: undefined,
      },
      startLanding: vi.fn(() => ({ close })),
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await vi.waitFor(() => expect(closes).toBe(1));
      // One macrotask so an unhandled rejection, if any, is reported before the listener goes.
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("starts no landing listener when none is configured", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-landing2-"));
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: FRESH,
      logDir: stateDir,
      onRetry: () => Promise.resolve(),
    });
    const startLanding = vi.fn(() => ({ close: vi.fn(() => Promise.resolve()) }));
    const server = await serveRecovery(app, { stateDir, port: 0, log: vi.fn(), startLanding });
    try {
      expect(startLanding).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("recoveryTlsFiles", () => {
  it("is undefined when the box has never minted a leaf, so the page falls back to plain HTTP", async () => {
    expect(recoveryTlsFiles(await mkdtemp(join(tmpdir(), "wt-tls-")))).toBeUndefined();
  });

  it("is the box's own leaf when the state volume holds one", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-tls-"));
    await mkdir(join(stateDir, "tls"));
    await writeFile(join(stateDir, "tls", "server.pem"), "x");
    expect(recoveryTlsFiles(stateDir)).toEqual({
      certFile: join(stateDir, "tls", "server.pem"),
      keyFile: join(stateDir, "tls", "server.pem"),
    });
  });
});

describe("serveRecovery", () => {
  it("serves only public connection help over HTTP when there is no leaf", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-serve-"));
    const onRetry = vi.fn(() => Promise.resolve());
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: { ...FRESH, failures: 3, level: "recovery", lastErrorCode: "module.config_invalid" },
      logDir: stateDir,
      onRetry,
    });
    const server = await serveRecovery(app, { stateDir, port: 0, log: vi.fn() });
    try {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      const res = await fetch(`http://127.0.0.1:${port}/`);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('data-connection-state="repair-required"');
      expect(html).not.toContain("module.config_invalid");
      const trust = await fetch(`http://127.0.0.1:${port}/setup/trust`);
      expect(trust.status).toBe(200);
      expect(await trust.text()).toContain("Set up secure connection");

      const retried = await fetch(`http://127.0.0.1:${port}/recovery-api/retry`, {
        method: "POST",
      });
      expect(retried.status).toBe(404);
      expect(onRetry).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("serveRecovery and the box's tls folder", () => {
  const app = (logDir: string) =>
    recoveryApp({
      knownSecrets: NO_SECRETS,
      state: FRESH,
      logDir,
      onRetry: () => Promise.resolve(),
    });

  async function mintedStateDir(prefix: string): Promise<string> {
    const stateDir = await mkdtemp(join(tmpdir(), prefix));
    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
    });
    return stateDir;
  }

  function closeServer(server: Awaited<ReturnType<typeof serveRecovery>>): Promise<void> {
    return new Promise<void>((resolve) => server.close(() => resolve()));
  }

  it.each(["open", "closed", "repair"])("idle retry (%s)", async (mode) => {
    const stateDir = await mintedStateDir("wt-retry-");
    const onRetry = vi.fn(() => Promise.resolve());
    const state = { ...FRESH, failures: 3, level: levelFor(3) };
    const page = recoveryApp({ state, logDir: stateDir, knownSecrets: NO_SECRETS, onRetry });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const options = { stateDir, port: 0, log: vi.fn(), bootstrapOnly: mode === "repair" };
      const server = await serveRecovery(page, options);
      if (mode === "closed") await closeServer(server);
      vi.advanceTimersByTime(300_000);
      if (mode !== "closed") await closeServer(server);
      expect(onRetry).toHaveBeenCalledTimes(mode === "open" ? 1 : 0);
    } finally {
      vi.useRealTimers();
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  function portOf(server: Awaited<ReturnType<typeof serveRecovery>>): number {
    const address = server.address();
    return typeof address === "object" && address !== null ? address.port : 0;
  }

  /** The recovery page's status over HTTPS, trusting only `ca`. */
  function pageStatusOver(port: number, ca: Buffer): Promise<number | undefined> {
    return new Promise((resolve, reject) => {
      httpsGet({ host: "127.0.0.1", port, path: "/", ca, servername: "localhost" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      }).on("error", reject);
    });
  }

  const tightenFailures = (log: ReturnType<typeof vi.fn>) =>
    log.mock.calls.filter(([, event]) => event === "tls.tighten_failed");

  it("makes a group- and world-readable tls folder owner-only before it binds, and serves over it", async () => {
    const stateDir = await mintedStateDir("wt-recovery-tls-mode-");
    await chmod(join(stateDir, "tls"), 0o755);
    const log = vi.fn();
    let tightened!: () => void;
    const tightening = new Promise<void>((resolve) => (tightened = resolve));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const serving = serveRecovery(app(stateDir), {
      stateDir,
      port: 0,
      log,
      tightenTls: async (dir) => {
        await tightenTlsDir(dir);
        tightened();
        await gate;
      },
    });
    const listened = () => log.mock.calls.some(([, event]) => event === "recovery.listening");
    try {
      expect(
        await Promise.race([tightening.then(() => "tightened"), serving.then(() => "bound")]),
      ).toBe("tightened");
      expect((await stat(join(stateDir, "tls"))).mode & 0o777).toBe(0o700);
      expect(listened()).toBe(false);
    } finally {
      release();
    }
    const server = await serving;
    try {
      expect(listened()).toBe(true);
      const ca = await readFile(join(stateDir, "tls", "ca.crt"));
      expect(await pageStatusOver(portOf(server), ca)).toBe(200);
      expect(tightenFailures(log)).toEqual([]);
    } finally {
      await closeServer(server);
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("tightens the tls folder through the real tightenTlsDir when no tightenTls is given", async () => {
    const stateDir = await mintedStateDir("wt-recovery-tls-default-");
    await chmod(join(stateDir, "tls"), 0o755);
    const server = await serveRecovery(app(stateDir), { stateDir, port: 0, log: vi.fn() });
    try {
      expect((await stat(join(stateDir, "tls"))).mode & 0o777).toBe(0o700);
    } finally {
      await closeServer(server);
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("leaves a linked tls folder, and the folder it points to, as it found them, and still serves over it", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-recovery-tls-link-"));
    const elsewhere = await mintedStateDir("wt-recovery-tls-elsewhere-");
    await chmod(join(elsewhere, "tls"), 0o755);
    await symlink(join(elsewhere, "tls"), join(stateDir, "tls"));
    const log = vi.fn();
    const server = await serveRecovery(app(stateDir), { stateDir, port: 0, log });
    try {
      const ca = await readFile(join(elsewhere, "tls", "ca.crt"));
      expect(await pageStatusOver(portOf(server), ca)).toBe(200);
      expect((await lstat(join(stateDir, "tls"))).isSymbolicLink()).toBe(true);
      expect((await stat(join(elsewhere, "tls"))).mode & 0o777).toBe(0o755);
      expect(tightenFailures(log)).toEqual([]);
    } finally {
      await closeServer(server);
      await rm(stateDir, { recursive: true, force: true });
      await rm(elsewhere, { recursive: true, force: true });
    }
  });

  it("creates no tls folder on a box that has none, and logs no failure for it", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-recovery-tls-none-"));
    const log = vi.fn();
    const server = await serveRecovery(app(stateDir), { stateDir, port: 0, log });
    try {
      expect(existsSync(join(stateDir, "tls"))).toBe(false);
      expect(tightenFailures(log)).toEqual([]);
    } finally {
      await closeServer(server);
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it.each([
    ["rejects", (refusal: Error) => () => Promise.reject(refusal)],
    [
      "throws before it returns",
      (refusal: Error) => () => {
        throw refusal;
      },
    ],
  ])(
    "logs a failure to tighten it and still serves the page, when the call %s",
    async (_, refuse) => {
      const stateDir = await mintedStateDir("wt-recovery-tls-refused-");
      const tightenTls = refuse(
        Object.assign(new Error(`EPERM: operation not permitted, ${stateDir}`), { code: "EPERM" }),
      );
      const log = vi.fn();
      const server = await serveRecovery(app(stateDir), { stateDir, port: 0, log, tightenTls });
      try {
        const ca = await readFile(join(stateDir, "tls", "ca.crt"));
        expect(await pageStatusOver(portOf(server), ca)).toBe(200);
        expect(tightenFailures(log)).toEqual([["warn", "tls.tighten_failed", { errno: "EPERM" }]]);
      } finally {
        await closeServer(server);
        await rm(stateDir, { recursive: true, force: true });
      }
    },
  );
});

describe("the box's spare file", () => {
  const MiB = 1024 * 1024;
  const free = (bytes: number) => async () => ({ bavail: bytes, frsize: 1 });
  const spareIn = (stateDir: string) => join(stateDir, "spare-space");

  it("a start with room writes the spare file in the box's configured state folder", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    const d = deps({ stateDir, statfs: free(1024 * MiB), spareBytes: 4096 });
    await runEntry(d);
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
    expect(d.startServer).toHaveBeenCalledOnce();
  });

  it("a start with less than the spare plus 16 MiB free writes none", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    await runEntry(deps({ stateDir, statfs: free(16 * MiB + 4095), spareBytes: 4096 }));
    expect(existsSync(spareIn(stateDir))).toBe(false);
  });

  it("a start with exactly the spare plus 16 MiB free writes it", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    await runEntry(deps({ stateDir, statfs: free(16 * MiB + 4096), spareBytes: 4096 }));
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
  });

  it("a start whose venue folder has less room than the spare plus 16 MiB writes none", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    const statfs = async (dir: string) => ({
      bavail: dir === "/venue" ? 16 * MiB : 1024 * MiB,
      frsize: 1,
    });
    await runEntry(deps({ stateDir, statfs, spareBytes: 4096 }));
    expect(existsSync(spareIn(stateDir))).toBe(false);
  });

  it("a start that serves the full-disk page writes none", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    const full = Object.assign(new Error("no space"), { code: "ENOSPC" });
    const d = deps({
      stateDir,
      statfs: free(MiB),
      spareBytes: 4096,
      writeRecoveryState: vi.fn(() => Promise.reject(full)),
    });
    await runEntry(d);
    expect(d.serveRecovery).toHaveBeenCalledOnce();
    expect(d.log).toHaveBeenCalledWith("warn", "recovery.serving_disk_full", expect.anything());
    expect(existsSync(spareIn(stateDir))).toBe(false);
  });

  it("a start whose spare path is a folder logs storage.spare_unusable and still boots", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    await mkdir(spareIn(stateDir));
    const d = deps({ stateDir, statfs: free(1024 * MiB), spareBytes: 4096 });
    await runEntry(d);
    expect(d.log).toHaveBeenCalledWith("warn", "storage.spare_unusable", { kind: "folder" });
    expect((await lstat(spareIn(stateDir))).isDirectory()).toBe(true);
    expect(d.startServer).toHaveBeenCalledOnce();
  });

  it("runEntry's default spare size is SPARE_SPACE_BYTES", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    await runEntry(deps({ stateDir, statfs: free(1024 * MiB) }));
    expect((await stat(spareIn(stateDir))).size).toBe(8_388_608);
  });

  const markerIn = (stateDir: string) => join(stateDir, "spare-space.released");
  const planted = async (over: Partial<Parameters<typeof runEntry>[0]>) => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    await writeFile(spareIn(stateDir), Buffer.alloc(4096, 1));
    const d = deps({ stateDir, spareBytes: 4096, ...over });
    await runEntry(d);
    return { stateDir, d };
  };
  const failedFor = (lastErrorCode: string) =>
    vi.fn(() => Promise.resolve({ ...FRESH, failures: 1, lastErrorCode }));

  it("a start with 6 MiB free deletes the spare and writes the marker", async () => {
    const { stateDir, d } = await planted({ statfs: free(6 * MiB) });
    expect(existsSync(spareIn(stateDir))).toBe(false);
    expect((await lstat(markerIn(stateDir))).isFile()).toBe(true);
    expect(d.log).toHaveBeenCalledWith("warn", "storage.spare_released", { bytes: 4096 });
  });

  it("a start with 12 MiB free keeps the spare", async () => {
    const { stateDir } = await planted({ statfs: free(12 * MiB) });
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
    expect(existsSync(markerIn(stateDir))).toBe(false);
  });

  it("a start whose folders sit below a linked folder hands the boot no spare folder", async () => {
    const real = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    const link = join(await mkdtemp(join(tmpdir(), "wt-entry-spare-link-")), "linked");
    await symlink(real, link);
    const stateDir = join(link, "state");
    await mkdir(stateDir);
    const d = deps({ stateDir, statfs: free(1024 * MiB), spareBytes: 4096 });
    await runEntry(d);
    expect(d.startServer).toHaveBeenCalledOnce();
    expect(vi.mocked(d.startServer).mock.calls[0]![0]).not.toHaveProperty(
      "WAITRON_SPARE_SPACE_DIR",
    );
  });

  it("a start with exactly 8 MiB free keeps the spare", async () => {
    const { stateDir } = await planted({ statfs: free(8 * MiB) });
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
  });

  it("a start whose clean-up frees enough keeps the spare", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-log-"));
    await writeFile(join(logDir, "waitron.log.2"), "old");
    await writeFile(spareIn(stateDir), Buffer.alloc(4096, 1));
    // 16 MiB after the clean-up, not more: from 16 MiB + 4096 the top-up would refill a deleted spare.
    const statfs = async () => ({
      bavail: existsSync(join(logDir, "waitron.log.2")) ? 6 * MiB : 16 * MiB,
      frsize: 1,
    });
    const d = deps({ stateDir, logDir, statfs, spareBytes: 4096 });
    await runEntry(d);
    expect(existsSync(join(logDir, "waitron.log.2"))).toBe(false);
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
    expect(existsSync(markerIn(stateDir))).toBe(false);
    expect(d.startServer).toHaveBeenCalledOnce();
  });

  it("a start with 12 MiB free after a start that failed for a full disk deletes the spare", async () => {
    const { stateDir } = await planted({
      statfs: free(12 * MiB),
      readRecoveryState: failedFor("storage.disk_full"),
    });
    expect(existsSync(spareIn(stateDir))).toBe(false);
    expect(existsSync(markerIn(stateDir))).toBe(true);
  });

  it("a start with 12 MiB free after a failure of any other code keeps the spare", async () => {
    const { stateDir } = await planted({
      statfs: free(12 * MiB),
      readRecoveryState: failedFor("server.boot_incomplete"),
    });
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
  });

  it("a start with 16 MiB free after a start that failed for a full disk keeps the spare", async () => {
    const { stateDir } = await planted({
      statfs: free(16 * MiB),
      readRecoveryState: failedFor("storage.disk_full"),
    });
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
  });

  it("a start whose free space cannot be read keeps the spare", async () => {
    const unreadable = () => Promise.reject(Object.assign(new Error("x"), { code: "EIO" }));
    const { stateDir } = await planted({
      statfs: unreadable,
      readRecoveryState: failedFor("storage.disk_full"),
    });
    expect((await stat(spareIn(stateDir))).size).toBe(4096);
  });

  it("a start at the recovery level on a nearly full disk deletes the spare and still serves the recovery page", async () => {
    const { stateDir, d } = await planted({
      statfs: free(6 * MiB),
      readRecoveryState: vi.fn(() =>
        Promise.resolve({ ...FRESH, failures: 3, level: levelFor(3) }),
      ),
    });
    expect(existsSync(spareIn(stateDir))).toBe(false);
    expect(existsSync(markerIn(stateDir))).toBe(true);
    expect(d.serveRecovery).toHaveBeenCalledOnce();
    expect(d.startServer).not.toHaveBeenCalled();
  });

  it("spareBytes 0 keeps no spare", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-spare-"));
    await runEntry(deps({ stateDir, statfs: free(1024 * MiB), spareBytes: 0 }));
    expect(existsSync(spareIn(stateDir))).toBe(false);
  });
});

describe("finished setup cleanup", () => {
  afterEach(() => vi.restoreAllMocks());
  async function finishedSetup() {
    const f = await firstFiscalFixture();
    vi.spyOn(firstSetupEntry, "resolveFirstSetupEntry").mockResolvedValue({
      kind: "normal",
      roots: { stateDir: f.stateDir, venueDir: f.venueDir },
      run: async (body) => body(false),
    });
    let state = (await f.store.read())!;
    for (const change of [
      { kind: "activation-started" },
      { kind: "committed", result: { venue: { nodeId: f.context.binding.targetNodeId } } },
      { kind: "publication" },
      { kind: "complete" },
    ] as const)
      state = await f.store.update(f.context.attemptId, state.revision, change);
    for (const name of [
      "readiness.json",
      "operation.json",
      "start-again-guesses.json",
      "documents/part",
      "import/artifact",
    ]) {
      const path = join(f.stateDir, "flows/setup", name);
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, "setup attachment");
    }
    return f;
  }

  it("a finished setup's folder is removed once a trading start stays up", async () => {
    const f = await finishedSetup();
    try {
      const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
      await runEntry(deps({ stateDir: f.stateDir, scheduleStayedUp }));
      expect(existsSync(join(f.stateDir, "flows/setup/record.json"))).toBe(true);
      expect(scheduleStayedUp.mock.calls[0]![0]).toBe(120_000);
      scheduleStayedUp.mock.calls[0]![1]();
      await vi.waitFor(() => expect(existsSync(join(f.stateDir, "flows/setup"))).toBe(false));
      const store = createFirstSetupStore({
        stateDir: f.stateDir,
        venueDir: f.venueDir,
        coordinator: createFirstSetupCoordinator(),
      });
      const config = loadConfig(
        { WAITRON_NODE_ID: f.context.binding.targetNodeId },
        "/migrations",
        f.stateDir,
      );
      const node = config.node;
      await reconcileFirstSetupBeforeMode(config, store);
      expect(config.node).toEqual(node);
      expect(await store.readResumable()).toBeNull();
    } finally {
      await f.dispose();
    }
  });

  it("a start that ends before the hook keeps the finished setup folder", async () => {
    const f = await finishedSetup();
    try {
      const scheduleStayedUp = vi.fn();
      const failure = new Error("start failed");
      await expect(
        runEntry(
          deps({
            stateDir: f.stateDir,
            scheduleStayedUp,
            startServer: async () => {
              throw failure;
            },
          }),
        ),
      ).rejects.toBe(failure);
      expect(scheduleStayedUp).not.toHaveBeenCalled();
      expect((await f.store.read())?.status).toBe("complete");
      expect(await readFile(join(f.stateDir, "flows/setup/documents/part"), "utf8")).toBe(
        "setup attachment",
      );
    } finally {
      await f.dispose();
    }
  });

  it.each(["stray.json", "documents/nested/stray.json"])(
    "a finished setup keeps %s and logs the refused folder removal",
    async (name) => {
      const f = await finishedSetup();
      try {
        const path = join(f.stateDir, "flows/setup", name);
        await mkdir(join(path, ".."), { recursive: true });
        await writeFile(path, "keep this");
        const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
        const log = vi.fn();
        const close = vi.fn(async () => {});
        await runEntry(
          deps({
            stateDir: f.stateDir,
            scheduleStayedUp,
            log,
            startServer: async () => ({ close }),
          }),
        );
        scheduleStayedUp.mock.calls[0]![1]();
        await vi.waitFor(() =>
          expect(log).toHaveBeenCalledWith("warn", "setup.finished_cleanup_failed", {
            errorCode: "unknown",
            errno: "ENOTEMPTY",
          }),
        );
        expect(await readFile(path, "utf8")).toBe("keep this");
        expect(existsSync(join(f.stateDir, "flows/setup/record.json"))).toBe(false);
        expect(existsSync(join(f.stateDir, "flows/setup/import"))).toBe(false);
        expect(close).not.toHaveBeenCalled();
      } finally {
        await f.dispose();
      }
    },
  );
});

async function finishedTlsRepair(stateDir: string) {
  await ensureBoxSecrets({
    stateDir,
    hostnames: ["waitron.local", "localhost"],
    now: () => new Date(),
    listIpv4: () => [],
  });
  await mkdir(join(stateDir, "tls/repair"));
  await writeFile(join(stateDir, "tls/repair/old-key"), "old private material");
  await mkdir(join(stateDir, "flows/tls-repair"), { recursive: true });
  await writeFile(
    join(stateDir, "flows/tls-repair/record.json"),
    JSON.stringify({
      operation: "11111111-1111-4111-8111-111111111111",
      complete: true,
      trust: "retained",
    }),
  );
}

it("ends a finished TLS repair only after the running start stays up", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-tls-cleanup-"));
  try {
    await finishedTlsRepair(stateDir);
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    await runEntry(deps({ stateDir, scheduleStayedUp }));
    expect(await readFile(join(stateDir, "tls/repair/old-key"), "utf8")).toBe(
      "old private material",
    );
    scheduleStayedUp.mock.calls[0]![1]();
    await vi.waitFor(() => expect(existsSync(join(stateDir, "flows/tls-repair"))).toBe(false));
    expect(existsSync(join(stateDir, "tls/repair"))).toBe(false);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

it("a start that fails before staying up keeps its completed TLS repair", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-tls-failed-"));
  try {
    await finishedTlsRepair(stateDir);
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    const failure = new Error("server start failed");
    await expect(
      runEntry(
        deps({
          stateDir,
          scheduleStayedUp,
          startServer: async () => {
            throw failure;
          },
        }),
      ),
    ).rejects.toBe(failure);
    expect(scheduleStayedUp).not.toHaveBeenCalled();
    expect(await readFile(join(stateDir, "tls/repair/old-key"), "utf8")).toBe(
      "old private material",
    );
    expect(
      JSON.parse(await readFile(join(stateDir, "flows/tls-repair/record.json"), "utf8")),
    ).toHaveProperty("complete", true);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

it("a refused repair cleanup is logged after staying up and leaves the flow", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "wt-entry-tls-cleanup-refused-"));
  try {
    await finishedTlsRepair(stateDir);
    const scheduleStayedUp = vi.fn<(ms: number, onStayedUp: () => void) => void>(() => {});
    const log = vi.fn();
    await runEntry(deps({ stateDir, scheduleStayedUp, log }));
    await writeFile(join(stateDir, "scratch"), "blocks cleanup staging");
    scheduleStayedUp.mock.calls[0]![1]();
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith("warn", "tls.repair_cleanup_failed", {
        errorCode: expect.any(String),
      }),
    );
    expect(existsSync(join(stateDir, "flows/tls-repair/record.json"))).toBe(true);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

it.each(["recovery", "disk-full", "refused"] as const)(
  "mounts restore discard on the %s recovery page",
  async (mode) => {
    const stateDir = await mkdtemp(join(tmpdir(), "entry-restore-discard-"));
    const venueDir = join(stateDir, "venue");
    const password = "administrator password";
    const roots = { stateDir, venueDir };
    await mkdir(venueDir);
    await mkdir(join(stateDir, "flows/restore"), { recursive: true });
    await writeFile(join(stateDir, "flows/restore/record.json"), "broken");
    await writeFile(
      join(stateDir, "flows/restore/admin-verifiers"),
      JSON.stringify([hashPassword(password)]),
    );
    const admission = vi.spyOn(firstSetupEntry, "resolveFirstSetupEntry");
    admission.mockResolvedValue(
      mode === "refused"
        ? {
            kind: "refused",
            code: "setup.start_again_incomplete",
            roots,
            error: new AppError("setup.start_again_incomplete", {}),
          }
        : { kind: "normal", roots, run: (body) => body(false) },
    );
    let app: Hono | undefined;
    const d = deps({
      ...roots,
      spareBytes: 0,
      exit: vi.fn(),
      readRecoveryState: async () => ({ ...FRESH, level: "recovery", failures: 3 }),
      ...(mode !== "disk-full"
        ? {}
        : {
            statfs: async () => ({ bavail: 0, frsize: 1 }),
            writeRecoveryState: async () => {
              throw Object.assign(new Error("full"), { code: "ENOSPC" });
            },
          }),
      serveRecovery: async (surface) => {
        app = surface;
      },
    });
    try {
      await runEntry(d);
      const socket = new TLSSocket(new Socket());
      try {
        const page = await app!.request("https://box.test/?discard", {}, { incoming: { socket } });
        expect(await page.text()).toContain('action="/recovery-api/restore/discard?');
        const answer = await app!.request(
          "https://box.test/recovery-api/restore/discard",
          {
            method: "POST",
            headers: { Origin: "https://box.test" },
            body: new URLSearchParams({ choice: "move", password }),
          },
          { incoming: { socket } },
        );
        expect(answer.status).toBe(200);
        expect(await answer.text()).toContain("<h1>The box is restarting</h1>");
        await expect(stat(join(stateDir, "flows/restore"))).rejects.toMatchObject({
          code: "ENOENT",
        });
      } finally {
        socket.destroy();
      }
    } finally {
      admission.mockRestore();
      await rm(stateDir, { recursive: true, force: true });
    }
  },
);

describe("a restore's start that waits to confirm its time", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const BEFORE: RecoveryState = {
    failures: 1,
    level: "normal",
    lastErrorCode: "unknown",
    lastFailureAt: "2026-11-12T10:00:00.000Z",
    clears: 0,
  };
  const AT = new Date("2026-11-13T10:00:00.000Z");
  const refusal = (reason: string) => new AppError("sif.allocation_invalid", { reason });

  /**
   * A start whose staged restore refuses with each of `refusals` in turn, then places the copy.
   * `called` resolves once the first try has been made, so the fake clock is driven only after it.
   */
  async function waitingStart(
    refusals: readonly string[],
    over: Partial<EntryDeps> = {},
    duringTry: (n: number, request: StagedRestoreDeps) => Promise<void> = async () => {},
  ) {
    const volume = recoveryVolume(BEFORE);
    const timeService = { synchronised: false };
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-wait-"));
    const order: string[] = [];
    const tries: { at: number; reading: unknown; late?: unknown }[] = [];
    let served: Hono | undefined;
    let firstTry: () => void = () => {};
    const called = new Promise<void>((resolve) => (firstTry = resolve));
    const runStagedRestore = vi.fn(async (request: StagedRestoreDeps) => {
      tries.push({ at: performance.now(), reading: request.startClockConfirmation?.() ?? null });
      firstTry();
      const n = tries.length;
      await duringTry(n, request);
      // As the series check does: it reads the confirmation partway through the try.
      tries[n - 1]!.late = request.startClockConfirmation?.() ?? null;
      const reason = refusals[n - 1];
      if (reason !== undefined) throw refusal(reason);
      order.push("placed");
      return true;
    });
    const close = vi.fn(async () => {
      order.push("waiting closed");
    });
    const d = deps({
      ...volume.deps,
      logDir,
      // Real, so the waiting page can read a staged key from it.
      stateDir: await mkdtemp(join(tmpdir(), "wt-entry-wait-state-")),
      now: () => AT,
      runStagedRestore,
      timeServiceSynchronised: vi.fn(async () => timeService.synchronised),
      serveStartClockWaiting: vi.fn(async (app: Hono) => {
        served = app;
        order.push("waiting served");
        return { close };
      }),
      startServer: vi.fn<StartServer>(async () => {
        order.push("startServer");
        return { close: () => Promise.resolve() };
      }),
      ...over,
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const started = performance.now();
    const settled = runEntry(d);
    settled.catch(() => {});
    await called;
    return {
      d,
      volume,
      logDir,
      order,
      runStagedRestore,
      close,
      settled,
      /** Moves the fake clock to `ms` after the start. */
      advanceTo: (ms: number) => vi.advanceTimersByTimeAsync(started + ms - performance.now()),
      /** Tries made so far, by time after the start. */
      triedAt: () => tries.map((one) => one.at - started),
      tries,
      app: () => served!,
      timeService,
    };
  }

  const STAGED_MASTER_KEY = encodeMasterKeyCode(makeMasterKey());

  /** A time confirmed through the waiting page with the staged key, `aheadMs` from the box's
   * own wall clock. */
  async function sendReading(
    start: { d: EntryDeps; app: () => Hono },
    aheadMs: number,
    path: "confirm" | "set" = "confirm",
  ) {
    const keyPath = attachmentPath(start.d.stateDir, "node-key");
    await mkdir(dirname(keyPath), { recursive: true });
    await writeFile(keyPath, authorityKey(decodeMasterKeyCode(STAGED_MASTER_KEY)).toString("hex"));
    const post = (path: string, body: object) =>
      start.app().request(
        `/restore-clock/${path}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key: STAGED_MASTER_KEY, ...body }),
        },
        // A phone on the venue's network, not the box's own screen.
        { incoming: { socket: { remoteAddress: "192.0.2.10", remoteFamily: "IPv4" } } },
      );
    const challenge = (await (await post("challenge", {})).json()) as { id: string };
    const answer = await post(path, {
      challengeId: challenge.id,
      instantMs: Date.now() + aheadMs,
    });
    const body = (await answer.json()) as { result?: string; status?: string; reason?: string };
    return path === "confirm" ? body.result : body;
  }

  /** What a start that placed its copy at once leaves behind, for comparison. */
  async function unwaitedStart() {
    const volume = recoveryVolume(BEFORE);
    const logDir = await mkdtemp(join(tmpdir(), "wt-entry-wait-"));
    await runEntry(
      deps({ ...volume.deps, logDir, now: () => AT, runStagedRestore: vi.fn(async () => true) }),
    );
    return { state: volume.current(), events: await logEvents(logDir) };
  }

  it("waits through three refusals for a second clock, uncounted, then places the copy and starts", async () => {
    const setupAppDir = await mkdtemp(join(tmpdir(), "wt-entry-wait-setup-"));
    const setupScript = "export {};";
    await mkdir(join(setupAppDir, ".vite"));
    await mkdir(join(setupAppDir, "assets"));
    await writeFile(
      join(setupAppDir, ".vite", "manifest.json"),
      JSON.stringify({
        "index.html": { file: "assets/index-wait.js" },
      }),
    );
    await writeFile(join(setupAppDir, "assets", "index-wait.js"), setupScript);
    const start = await waitingStart(
      ["second_clock_missing", "second_clock_missing", "second_clock_missing"],
      { baseEnv: { WAITRON_SETUP_APP_DIR: setupAppDir } },
    );
    try {
      await start.advanceTo(0);
      const asset = await start.app().request("/restore-clock-ui/assets/index-wait.js");
      expect(await asset.text()).toBe(setupScript);
    } finally {
      start.timeService.synchronised = true;
      await start.advanceTo(180_000);
      await start.settled;
      await rm(setupAppDir, { recursive: true, force: true });
    }
    const unwaited = await unwaitedStart();

    expect(start.runStagedRestore).toHaveBeenCalledTimes(4);
    expect(start.volume.current()).toEqual(unwaited.state);
    expect(await logEvents(start.logDir)).toEqual(unwaited.events);
    const waits = vi
      .mocked(start.d.log)
      .mock.calls.filter((call) => call[1] === "server.start_waiting_for_clock");
    expect(waits).toEqual([
      ["warn", "server.start_waiting_for_clock", { reason: "second_clock_missing" }],
      ["warn", "server.start_waiting_for_clock", { reason: "second_clock_missing" }],
      ["warn", "server.start_waiting_for_clock", { reason: "second_clock_missing" }],
    ]);
    expect(start.order).toEqual(["waiting served", "placed", "waiting closed", "startServer"]);
    expect(start.d.serveRecovery).not.toHaveBeenCalled();
  });

  it("counts a refusal that is not about the clock, and writes it to the start-failure log", async () => {
    const start = await waitingStart(["history_invalid"]);
    // Past a look the time service answers, so a start that waited wrongly settles placed and
    // fails here quickly.
    start.timeService.synchronised = true;
    await start.advanceTo(60_000);
    await expect(start.settled).rejects.toMatchObject({
      code: "sif.allocation_invalid",
      params: { reason: "history_invalid" },
    });
    expect(start.volume.current()).toMatchObject({
      failures: BEFORE.failures + 1,
      lastErrorCode: "sif.allocation_invalid",
    });
    expect((await logEvents(start.logDir)).map((line) => line.event)).toEqual([
      "server.boot_started",
      "server.boot_failed",
    ]);
    expect(start.d.serveStartClockWaiting).not.toHaveBeenCalled();
    expect(start.runStagedRestore).toHaveBeenCalledTimes(1);
  });

  it("counts a wait whose page cannot be served, so the box can still reach the start-failure page", async () => {
    const start = await waitingStart(["second_clock_missing"], {
      serveStartClockWaiting: vi.fn(() =>
        Promise.reject(new AppError("server.listen_failed", { port: 443, code: "EADDRINUSE" })),
      ),
    });
    start.timeService.synchronised = true;
    await start.advanceTo(60_000);
    await expect(start.settled).rejects.toMatchObject({ code: "server.listen_failed" });
    expect(start.volume.current()).toMatchObject({
      failures: BEFORE.failures + 1,
      lastErrorCode: "server.listen_failed",
    });
    expect((await logEvents(start.logDir)).map((line) => line.event)).toEqual([
      "server.boot_started",
      "server.boot_failed",
    ]);
    expect(start.runStagedRestore).toHaveBeenCalledTimes(1);
  });

  it("counts a refusal that is not about the clock after a wait, closing the waiting page", async () => {
    const start = await waitingStart(["second_clock_missing", "history_invalid"]);
    start.timeService.synchronised = true;
    await start.advanceTo(120_000);
    await expect(start.settled).rejects.toMatchObject({ params: { reason: "history_invalid" } });
    expect(start.runStagedRestore).toHaveBeenCalledTimes(2);
    expect(start.volume.current()).toMatchObject({
      failures: BEFORE.failures + 1,
      lastErrorCode: "sif.allocation_invalid",
    });
    expect(start.close).toHaveBeenCalledTimes(1);
    expect((await logEvents(start.logDir)).map((line) => line.event)).toEqual([
      "server.boot_started",
      "server.boot_failed",
    ]);
  });

  it("keeps the refusal, not a failed close of the waiting page, as the start's failure", async () => {
    const start = await waitingStart(["second_clock_missing", "history_invalid"], {
      serveStartClockWaiting: vi.fn(async () => ({
        close: () => Promise.reject(new Error("EBADF")),
      })),
    });
    start.timeService.synchronised = true;
    await start.advanceTo(120_000);
    await expect(start.settled).rejects.toMatchObject({ params: { reason: "history_invalid" } });
    expect(start.volume.current().lastErrorCode).toBe("sif.allocation_invalid");
    expect(start.d.log).toHaveBeenCalledWith("warn", "server.start_waiting_close_failed", {
      errorCode: "unknown",
    });
  });

  it.each([
    ["second_clock_missing", true],
    ["clock_disagreement", true],
    ["clock_corrected", true],
    ["clock_stale", false],
    ["clock_unconfirmed", false],
    ["minute_not_later", false],
  ] as const)("a %s refusal waits: %s", async (reason, waits) => {
    const start = await waitingStart([reason]);
    start.timeService.synchronised = true;
    if (waits) {
      await start.advanceTo(60_000);
      await start.settled;
      expect(start.runStagedRestore).toHaveBeenCalledTimes(2);
      expect(start.volume.current().failures).toBe(BEFORE.failures + 1);
      expect(start.volume.current().lastErrorCode).toBe("server.boot_incomplete");
    } else {
      await start.advanceTo(60_000);
      await expect(start.settled).rejects.toMatchObject({ params: { reason } });
      expect(start.runStagedRestore).toHaveBeenCalledTimes(1);
      expect(start.volume.current()).toMatchObject({
        failures: BEFORE.failures + 1,
        lastErrorCode: "sif.allocation_invalid",
      });
    }
  });

  it("with no confirmation and the time service never synchronised, never tries again", async () => {
    const start = await waitingStart(["second_clock_missing"]);
    await start.advanceTo(600_000);
    expect(start.triedAt()).toEqual([0]);
    expect(start.d.timeServiceSynchronised).toHaveBeenCalledTimes(40);
    start.timeService.synchronised = true;
    await start.advanceTo(615_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 615_000]);
  });

  it("tries again at the look that finds the time service synchronised", async () => {
    const start = await waitingStart(["clock_corrected"]);
    await start.advanceTo(40_000);
    start.timeService.synchronised = true;
    await start.advanceTo(44_999);
    expect(start.triedAt()).toEqual([0]);
    await start.advanceTo(45_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 45_000]);
  });

  it("tries again at the next look once a device's time agrees, handing that confirmation to the try", async () => {
    const start = await waitingStart(["second_clock_missing"]);
    await start.advanceTo(20_000);
    expect(await sendReading(start, 0)).toBe("confirmed");
    await start.advanceTo(29_999);
    expect(start.triedAt()).toEqual([0]);
    await start.advanceTo(30_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 30_000]);
    expect(start.tries[0]!.reading).toBeNull();
    expect(start.tries[1]!.reading).toMatchObject({ reading: { result: "usable" } });
  });

  it("drops the confirmation a refused try was handed, so the start asks again", async () => {
    const start = await waitingStart(["second_clock_missing", "second_clock_missing"]);
    await start.advanceTo(20_000);
    await sendReading(start, 0);
    await start.advanceTo(600_000);
    expect(start.triedAt()).toEqual([0, 30_000]);
    expect(await sendReading(start, 0)).toBe("confirmed");
    await start.advanceTo(615_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 30_000, 615_000]);
  });

  it("keeps a confirmation made while a try runs, and tries with it at the next look", async () => {
    let kept: () => void = () => {};
    const made = new Promise<void>((resolve) => (kept = resolve));
    const start = await waitingStart(
      ["second_clock_missing", "second_clock_missing"],
      {},
      async (n) => {
        if (n !== 2) return;
        expect(await sendReading(start, 0)).toBe("confirmed");
        kept();
      },
    );
    await start.advanceTo(20_000);
    await sendReading(start, 0);
    await start.advanceTo(30_000);
    await made;
    await start.advanceTo(44_999);
    expect(start.triedAt()).toEqual([0, 30_000]);
    await start.advanceTo(45_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 30_000, 45_000]);
    expect(start.tries[2]!.reading).not.toBe(start.tries[1]!.reading);
    expect(start.tries[2]!.reading).toMatchObject({ reading: { result: "usable" } });
  });

  it("hands a try only the confirmation noted when it began, so a refusal drops exactly what it used", async () => {
    let kept: () => void = () => {};
    const made = new Promise<void>((resolve) => (kept = resolve));
    const start = await waitingStart(
      ["second_clock_missing", "second_clock_missing"],
      {},
      async (n) => {
        if (n !== 2) return;
        expect(await sendReading(start, 0)).toBe("confirmed");
        kept();
      },
    );
    await start.advanceTo(20_000);
    await sendReading(start, 0);
    await start.advanceTo(30_000);
    await made;
    await start.advanceTo(45_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 30_000, 45_000]);
    expect(start.tries[1]!.late).toBe(start.tries[1]!.reading);
    expect(start.tries[2]!.late).toBe(start.tries[2]!.reading);
    expect(start.tries[2]!.late).not.toBe(start.tries[1]!.late);
  });

  it("keeps a confirmation made just after a refused try, and tries with it at the next look", async () => {
    const start = await waitingStart(["second_clock_missing", "second_clock_missing"]);
    await start.advanceTo(20_000);
    await sendReading(start, 0);
    await start.advanceTo(40_000);
    expect(await sendReading(start, 0)).toBe("confirmed");
    await start.advanceTo(45_000);
    await start.settled;
    expect(start.triedAt()).toEqual([0, 30_000, 45_000]);
  });

  it("does not try for a device whose time differs", async () => {
    const start = await waitingStart(["clock_disagreement"]);
    await start.advanceTo(20_000);
    expect(await sendReading(start, 120_000)).toBe("differs");
    await start.advanceTo(600_000);
    expect(start.triedAt()).toEqual([0]);
    start.timeService.synchronised = true;
    await start.advanceTo(615_000);
    await start.settled;
  });

  it("the waiting page sets no time earlier than the minute the try was told was chosen", async () => {
    const chosenMs = Date.now() + 600_000;
    const setter = Object.assign(
      vi.fn(async () => ({ status: "set" as const })),
      { writePending: async () => {} },
    );
    const start = await waitingStart(
      ["second_clock_missing"],
      { startClockSetter: () => setter },
      async (_n, request) => {
        request.startClockChosenMinute?.(chosenMs);
      },
    );
    await start.advanceTo(1_000);
    expect(await sendReading(start, 0, "set")).toEqual({ status: "refused", reason: "later" });
    expect(setter).not.toHaveBeenCalled();
    expect(await sendReading(start, 660_000, "set")).toEqual({ status: "set" });
    expect(setter).toHaveBeenCalledTimes(1);
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await start.settled;
  });

  /** A clock setter standing in for the restore page's, whose `writePending` is `notePending`. */
  const setterWith =
    (notePending: () => Promise<void>): EntryDeps["startClockSetter"] =>
    () =>
      Object.assign(
        vi.fn(async () => ({ status: "refused" as const, reason: "unverified" as const })),
        { writePending: notePending },
      );

  it("notes a clock step still unnoted after the waiting page closes, before the server starts", async () => {
    const start = await waitingStart(["second_clock_missing"], {
      startClockSetter: setterWith(async () => void start.order.push("clock steps noted")),
    });
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await start.settled;
    expect(start.order).toEqual([
      "waiting served",
      "placed",
      "waiting closed",
      "clock steps noted",
      "startServer",
    ]);
  });

  /** Shutdown handlers that record their targets, and when each set goes on and comes off, into
   * `into` (`follow` points it at a start's own order, carrying over what came before). */
  const recordedHandlers = () => {
    const targets: ShutdownTarget[] = [];
    let into: string[] = [];
    const install = vi.fn((target: ShutdownTarget) => {
      const n = targets.push(target);
      into.push(`handlers ${n} on`);
      return () => void into.push(`handlers ${n} off`);
    });
    const follow = (order: string[]) => {
      order.push(...into);
      into = order;
    };
    return { targets, install, follow };
  };

  it("stops on a signal while it waits: its handlers close the waiting page, and come off before the server's go on", async () => {
    const handlers = recordedHandlers();
    const start = await waitingStart(["second_clock_missing"], {
      installShutdownHandlers: handlers.install,
    });
    handlers.follow(start.order);
    await start.advanceTo(1_000);
    expect(handlers.targets).toHaveLength(1);
    // A signal during the wait: its close is the waiting page's.
    await handlers.targets[0]!.close();
    expect(start.close).toHaveBeenCalledTimes(1);
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await start.settled;
    expect(start.order).toEqual([
      "waiting served",
      "handlers 1 on",
      "waiting closed",
      "placed",
      "handlers 1 off",
      "waiting closed",
      "startServer",
      "handlers 2 on",
    ]);
    // Where both look for an upgrade's stop.
    const stateDir = await realpath(start.d.stateDir);
    expect(handlers.targets.map((target) => target.stateDir)).toEqual([stateDir, stateDir]);
  });

  it("a signal during a try after the wait began lets that try finish before exiting", async () => {
    const handlers = recordedHandlers();
    let finishTry!: () => void;
    let secondTry!: () => void;
    const tryStarted = new Promise<void>((resolve) => (secondTry = resolve));
    const start = await waitingStart(
      ["second_clock_missing"],
      { installShutdownHandlers: handlers.install },
      async (n) => {
        if (n !== 2) return;
        secondTry();
        await new Promise<void>((resolve) => (finishTry = resolve));
      },
    );
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await tryStarted;
    let closed = false;
    const closing = handlers.targets[0]!.close().then(() => (closed = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(start.close).toHaveBeenCalledTimes(1);
    expect(closed).toBe(false);
    finishTry();
    await closing;
    await start.settled;
  });

  it("notes a clock step the page made when a later try fails for another reason, keeping that failure", async () => {
    const start = await waitingStart(["second_clock_missing", "history_invalid"], {
      startClockSetter: setterWith(async () => void start.order.push("clock steps noted")),
    });
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await expect(start.settled).rejects.toMatchObject({ params: { reason: "history_invalid" } });
    expect(start.order).toEqual(["waiting served", "waiting closed", "clock steps noted"]);
    expect(start.volume.current().lastErrorCode).toBe("sif.allocation_invalid");
  });

  it("keeps a later try's failure, not a failed note of the clock step, as the start's failure", async () => {
    const start = await waitingStart(["second_clock_missing", "history_invalid"], {
      startClockSetter: setterWith(() =>
        Promise.reject(new AppError("setup.clock_step_unsaved", {}, { reason: "EIO" })),
      ),
    });
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await expect(start.settled).rejects.toMatchObject({ params: { reason: "history_invalid" } });
    expect(start.volume.current().lastErrorCode).toBe("sif.allocation_invalid");
    expect(start.d.log).toHaveBeenCalledWith("warn", "server.start_clock_step_unnoted", {
      errorCode: "setup.clock_step_unsaved",
    });
  });

  it("counts a start whose clock step cannot be noted, and starts no server", async () => {
    const start = await waitingStart(["second_clock_missing"], {
      startClockSetter: setterWith(() =>
        Promise.reject(new AppError("setup.clock_step_unsaved", {}, { reason: "EIO" })),
      ),
    });
    start.timeService.synchronised = true;
    await start.advanceTo(15_000);
    await expect(start.settled).rejects.toMatchObject({ code: "setup.clock_step_unsaved" });
    expect(start.d.startServer).not.toHaveBeenCalled();
    expect(start.volume.current()).toMatchObject({
      failures: BEFORE.failures + 1,
      lastErrorCode: "setup.clock_step_unsaved",
    });
  });
});
