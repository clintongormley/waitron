import { RECOVERY_SIGN_IN } from "./i18n/recovery-sign-in.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import { dirname, join } from "node:path";
import { mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Hono } from "hono";
import * as placement from "./emergency-copy-placement.js";
import { emptyScratch } from "./scratch.js";
import * as entry from "./node-entry.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { renderStartFailureReport } from "./start-failure-report.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { firstFiscalFixture } from "../test/first-fiscal.js";
import {
  createFirstSetupCoordinator,
  createFirstSetupStore,
  readStartAgainChoices,
  START_AGAIN_MARKER_FILE,
  START_AGAIN_SET_ASIDE_DIR,
  startAgainMarkerFor,
  writeStartAgainMarker,
} from "@waitron/provisioning";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { settingsRecovery } from "./settings-recovery.js";
import { createProblemReportStore } from "./problem-report-store.js";
import { HELD_MASTER_KEY, HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { writeSealedStateRow, sealNodeState } from "./sealed-state.js";
import { loadKeyRing, sealingPublicKey } from "@waitron/credentials";
import { seedNode } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { establishNodeIdentity } from "./node-identity.js";
import { TLS_JOINED_FILE } from "@waitron/store";
import * as holdings from "./first-setup-database-holdings.js";
import { markJoined } from "./box-tls-install.js";
import * as sealed from "./sealed-state.js";
import { holdChartNamingMainBox, signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { generateNodeKeyPair } from "@waitron/membership";
import {
  setNodePublicKey,
  CORE_MIGRATIONS,
  LOG_FILE_NAME,
  withTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { resolveFirstSetupEntry } from "./first-setup-entry.js";
import { startServerOrFirstSetupResolution } from "./first-setup-launch.js";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { serveRecovery } from "./recovery-listener.js";
import {
  START_AGAIN_ADMIN,
  START_AGAIN_ADMIN_PASSWORD,
  startAgainAttempt,
} from "@waitron/provisioning/testing/start-again-attempt";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { closeListener } from "./close-listener.js";
import { listener } from "./testing/ephemeral-listener.js";
import {
  PLANTED_SECRETS,
  MASKED_NOTES,
  VISIBLE_NODE_ID,
  plantSecrets,
  plantedSpellings,
  writeSecretLog,
} from "./testing/planted-secrets.js";

vi.mock("@hono/node-server", async () => {
  const mock = await (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock();
  return {
    ...mock,
    serve: (...args: Parameters<typeof mock.serve>) => {
      expect(args[0].port).toBe(3000);
      return mock.serve(...args);
    },
  };
});
import { escapeHtml } from "./html-page.js";
import { OPERATOR_WORDS } from "./i18n/recovery-page.js";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { mintSelfSignedServerCert, type SelfSignedMaterial } from "./self-signed-cert.js";
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const dirs: string[] = [];
const closes: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closes.splice(0).map((close) => close()));
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
async function torn() {
  const root = await mkdtemp(join(tmpdir(), "resolution-entry-"));
  dirs.push(root);
  const stateDir = join(root, "state"),
    venueDir = join(root, "venue");
  await mkdir(stateDir);
  await mkdir(venueDir);
  await mkdir(dirname(join(stateDir, "flows/setup/record.json")), { recursive: true });
  await writeFile(join(stateDir, "flows/setup/record.json"), "{}");
  await mkdir(join(stateDir, "flows/restore"), { recursive: true });
  await writeFile(join(stateDir, "flows/restore/record.json"), "retained restore");
  await writeFile(join(stateDir, "reset-request.json"), "retained reset");
  return { root, stateDir, venueDir };
}
const stopped = () => Promise.resolve({ close: async () => {} });
/** Keeps the start's free-space step out of cases that do not test it, whatever the temp folder holds. */
const plentyOfSpace = async () => ({ bavail: Number.MAX_SAFE_INTEGER, frsize: 1 });

it("a journal before commitment stops trading without warning about lost sales", async () => {
  const base = await mkdtemp(join(tmpdir(), "setup-journal-"));
  dirs.push(base);
  const { roots, attemptId } = await startAgainAttempt(base);
  await rm(join(roots.venueDir, START_AGAIN_MARKER_FILE));
  const store = createFirstSetupStore({ ...roots, coordinator: createFirstSetupCoordinator() });
  const journal = join(roots.venueDir, "venue.db-journal");
  await writeFile(journal, "leftover");
  for (const stage of ["claimed", "consumption-intent", "activation-started"] as const) {
    if (stage !== "claimed")
      await store.update(attemptId, (await store.read())!.revision, { kind: stage });
    const entry = await resolveFirstSetupEntry(roots, {});
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    const reply = await entry.app.request("/setup-api/first-setup/status");
    expect(await reply.json(), stage).toMatchObject({ resolution: true, mayHaveSales: false });
    expect((await entry.app.request("/api/till/session", { method: "POST" })).status).toBe(404);
  }
  expect(await readFile(journal, "utf8")).toBe("leftover");
});

it("direct entry serves resolution before strict boot or creating a missing database", async () => {
  const f = await torn();
  const boot = vi.fn(stopped);
  let app: Hono | undefined;
  const server = await entry.startServerOrFirstSetupResolution(
    {
      WAITRON_STATE_DIR: f.stateDir,
      WAITRON_VENUE_DIR: f.venueDir,
    },
    {},
    {
      startServer: boot,
      serveResolution: async (surface: Hono) => {
        app = surface;
        return stopped();
      },
    },
  );
  await server.close();
  expect(boot).not.toHaveBeenCalled();
  expect((await app!.request("/setup-api/first-setup/resolution")).status).toBe(200);
  expect(await (await app!.request("/setup-api/first-setup/status")).json()).toEqual({
    claimed: true,
    resolution: true,
    mayHaveSales: true,
    salesReadable: false,
  });
  for (const path of [
    "/setup-api/provision",
    "/setup-api/restore",
    "/setup-api/first-setup/claim",
    "/retry",
    "/api/till/session",
  ])
    expect((await app!.request(path, { method: "POST" })).status).toBe(404);
  await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(f.stateDir, "flows/restore/record.json"), "utf8")).toBe(
    "retained restore",
  );
});

it.each([FRESH, { ...FRESH, level: "recovery" as const, failures: 3 }])(
  "supervised entry gives resolution precedence over level $level and all staged work",
  async (recovery) => {
    const f = await torn();
    const forbidden = vi.fn(async () => {
      throw new Error("ordinary boot reached");
    });
    let app: Hono | undefined;
    await entry.runEntry({
      ...f,
      args: [],
      statfs: plentyOfSpace,
      baseEnv: {},
      readRecoveryState: async () => recovery,
      writeRecoveryState: forbidden,
      loadBoxEnv: forbidden,
      runStagedRestore: forbidden,
      runStagedReset: forbidden,
      assertReplacementPresent: forbidden,
      assertNotAhead: forbidden,
      startServer: forbidden,
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async (surface) => {
        app = surface;
      },
      scheduleStayedUp: forbidden,
      installShutdownHandlers: () => void forbidden(),
      log: () => {},
    });
    expect(forbidden).not.toHaveBeenCalled();
    expect((await app!.request("/setup-api/first-setup/resolution")).status).toBe(200);
    expect((await app!.request("/retry", { method: "POST" })).status).toBe(404);
    await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(f.stateDir, "reset-request.json"), "utf8")).toBe("retained reset");
  },
);

it("a strictly paired attempt with a missing database reaches resolution without creating it", async () => {
  const f = await firstFiscalFixture();
  try {
    let app: Hono | undefined;
    const boot = vi.fn(stopped);
    await entry.startServerOrFirstSetupResolution(
      { WAITRON_STATE_DIR: f.stateDir, WAITRON_VENUE_DIR: f.venueDir },
      {},
      {
        startServer: boot,
        serveResolution: async (surface: Hono) => {
          app = surface;
          return stopped();
        },
      },
    );
    expect(boot).not.toHaveBeenCalled();
    expect(await (await app!.request("/setup-api/first-setup/resolution")).json()).toMatchObject({
      pair: "valid",
      database: "missing",
    });
    await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await f.dispose();
  }
});

it("direct entry still boots a normal unclaimed workspace", async () => {
  const f = await torn();
  await rm(join(f.stateDir, "flows/setup/record.json"));
  const boot = vi.fn(stopped);
  await entry.startServerOrFirstSetupResolution(
    { WAITRON_STATE_DIR: f.stateDir, WAITRON_VENUE_DIR: f.venueDir },
    {},
    { startServer: boot },
  );
  expect(boot).toHaveBeenCalledOnce();
});

it("a normal start's failure after waiting for its peers reaches the returned handle", async () => {
  const f = await torn();
  await rm(join(f.stateDir, "flows/setup/record.json"));
  const failure = new Error("failed after the wait");
  let fail: (error: unknown) => void = () => {};
  const fullyStarted = new Promise<void>((_, reject) => (fail = reject));
  const handle = await entry.startServerOrFirstSetupResolution(
    { WAITRON_STATE_DIR: f.stateDir, WAITRON_VENUE_DIR: f.venueDir },
    {},
    { startServer: vi.fn(async () => ({ ...(await stopped()), fullyStarted })) },
  );
  fail(failure);
  await expect(handle.failedLater).rejects.toBe(failure);
});

it("direct entry serves recovery when a file blocks the venue directory", async () => {
  const f = await torn();
  const file = join(f.root, "file");
  await writeFile(file, "ordinary path error");
  const boot = vi.fn(async () => {
    throw new Error("strict filesystem refusal");
  });
  const serveResolution = vi.fn<(app: Hono) => ReturnType<typeof stopped>>(stopped);
  await entry.startServerOrFirstSetupResolution(
    { WAITRON_STATE_DIR: f.stateDir, WAITRON_VENUE_DIR: join(file, "venue") },
    {},
    { startServer: boot, serveResolution },
  );
  expect(boot).not.toHaveBeenCalled();
  const reply = await serveResolution.mock.calls[0]![0].request("/recovery-api/status");
  expect(reply.status).toBe(200);
  const lastErrorCode = "provisioning.database_unreachable";
  expect(await reply.json()).toMatchObject({ level: "recovery", lastErrorCode });
});

it("rechecks the unfinished database after taking the startup locks", async () => {
  const f = await firstFiscalFixture();
  try {
    const path = join(f.venueDir, "venue.db");
    await suite.db.archiveTo(path);
    const admission = await resolveFirstSetupEntry(f, {});
    expect(admission.kind).toBe("normal");
    if (admission.kind !== "normal") throw new Error("expected ordinary owner setup");
    await rm(path);
    const boot = vi.fn(stopped);
    await expect(admission.run(boot)).rejects.toMatchObject({ code: "setup.attempt_uncertain" });
    expect(boot).not.toHaveBeenCalled();
    await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await f.dispose();
  }
});

it("a completed marker cannot make a missing committed database look like a new installation", async () => {
  const f = await firstFiscalFixture();
  try {
    let state = (await f.store.read())!;
    for (const change of [
      { kind: "activation-started" },
      { kind: "committed", result: {} },
      { kind: "publication" },
      { kind: "complete" },
    ] as const)
      state = await f.store.update(state.frozen.attemptId, state.revision, change);
    expect((await f.store.readResumable())?.publicationComplete).toBe(true);
    let app: Hono | undefined;
    const boot = vi.fn(stopped);
    await entry.startServerOrFirstSetupResolution(
      { WAITRON_STATE_DIR: f.stateDir, WAITRON_VENUE_DIR: f.venueDir },
      {},
      {
        startServer: boot,
        serveResolution: async (surface) => {
          app = surface;
          return stopped();
        },
      },
    );
    expect(boot).not.toHaveBeenCalled();
    expect((await app!.request("/setup-api/first-setup/resolution")).status).toBe(200);
    await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await f.dispose();
  }
});

function startupLockFromAnotherProcess(venueDir: string) {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[1]);
try {
  db.exec("pragma busy_timeout = 0");
  try { db.exec("begin immediate"); process.stdout.write("AVAILABLE"); }
  catch (error) {
    if (error.errcode !== 5) throw error;
    process.stdout.write("HELD");
  }
} finally { db.close(); }`,
      join(venueDir, "venue.lock"),
    ],
    { encoding: "utf8", timeout: 10_000 },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

it.each([{ failure: false }, { failure: true }])(
  "startup holds and releases its real locks: failure=$failure",
  async ({ failure }) => {
    const f = await firstFiscalFixture();
    try {
      await suite.db.archiveTo(join(f.venueDir, "venue.db"));
      const paths = [f.venueDir];
      const originals = await readFile(join(f.stateDir, "flows/setup/record.json"));
      const admission = await resolveFirstSetupEntry(f, {});
      expect(admission.kind).toBe("normal");
      if (admission.kind !== "normal") throw new Error("expected startup admission");
      const sentinel = new Error("synthetic startup failure");
      const start = admission.run(async () => {
        for (const path of paths) expect(startupLockFromAnotherProcess(path)).toBe("HELD");
        if (failure) throw sentinel;
        return "startup completed";
      });
      if (failure) await expect(start).rejects.toBe(sentinel);
      else await expect(start).resolves.toBe("startup completed");
      for (const path of paths) expect(startupLockFromAnotherProcess(path)).toBe("AVAILABLE");
      expect(await readFile(join(f.stateDir, "flows/setup/record.json"))).toEqual(originals);
    } finally {
      await f.dispose();
    }
  },
);

it.each(["activation-started", "abandoned", "uncertain"] as const)(
  "startup rechecks a newly %s attempt before entering its callback",
  async (kind) => {
    const f = await firstFiscalFixture();
    try {
      await suite.db.archiveTo(join(f.venueDir, "venue.db"));
      const admission = await resolveFirstSetupEntry(f, {});
      expect(admission.kind).toBe("normal");
      if (admission.kind !== "normal") throw new Error("expected startup admission");
      const state = (await f.store.read())!;
      await f.store.update(state.frozen.attemptId, state.revision, { kind });
      const retained = await readFile(join(f.stateDir, "flows/setup/record.json"));
      let entered = false;
      await expect(
        admission.run(async () => {
          entered = true;
        }),
      ).rejects.toMatchObject({ code: "setup.attempt_uncertain" });
      expect(entered).toBe(false);
      expect(await readFile(join(f.stateDir, "flows/setup/record.json"))).toEqual(retained);
      expect(startupLockFromAnotherProcess(f.venueDir)).toBe("AVAILABLE");
    } finally {
      await f.dispose();
    }
  },
);

it("startup refuses a busy venue before its callback and releases earlier locks", async () => {
  const f = await firstFiscalFixture();
  let blocker: DatabaseSync | undefined;
  try {
    await suite.db.archiveTo(join(f.venueDir, "venue.db"));
    const admission = await resolveFirstSetupEntry(f, {});
    expect(admission.kind).toBe("normal");
    if (admission.kind !== "normal") throw new Error("expected startup admission");
    blocker = new DatabaseSync(join(f.venueDir, "venue.lock"));
    blocker.exec("begin immediate");
    let entered = false;
    await expect(
      admission.run(async () => {
        entered = true;
      }),
    ).rejects.toMatchObject({ code: "provisioning.database_in_use" });
    expect(entered).toBe(false);
    blocker.close();
    blocker = undefined;
    expect(startupLockFromAnotherProcess(f.venueDir)).toBe("AVAILABLE");
  } finally {
    blocker?.close();
    await f.dispose();
  }
});

let material: SelfSignedMaterial;
beforeAll(() => {
  material = mintSelfSignedServerCert({
    hostnames: ["waitron.local", "localhost"],
    ipAddresses: ["127.0.0.1"],
    now: new Date(),
  });
});

type Box =
  "archive" | "interrupted" | "old-recovery" | "old-tombstone" | "unfinishable" | "unlisted";

/** A box with healthy TLS, so a real recovery listener serves the page rather than connection repair. */
async function startingBox(box: Box | "settings") {
  const root = await mkdtemp(join(tmpdir(), "refused-start-"));
  dirs.push(root);
  const stateDir = join(root, "state"),
    venueDir = join(root, "venue");
  await mkdir(join(stateDir, "tls"), { recursive: true });
  await mkdir(venueDir);
  for (const [name, value] of Object.entries({
    "ca.crt": material.caCertPem,
    "ca.key": material.caKeyPem,
    "server.pem": material.serverCertPem + material.serverKeyPem,
  }))
    await writeFile(join(stateDir, "tls", name), value);
  const roots = { stateDir, venueDir };
  if (box === "settings") return { root, ...roots };
  if (box === "archive") {
    await writeFile(join(venueDir, "first-setup-retirement.json"), '{"version":1}');
    return { root, ...roots };
  }
  const oldRecovery = join(stateDir, "first-setup-resolutions", "backup-recovery");
  if (box === "old-tombstone") {
    await mkdir(join(oldRecovery, "44444444-4444-4444-8444-444444444444"), { recursive: true });
    await writeFile(join(oldRecovery, "current.json"), "{}");
    return { root, ...roots };
  }
  await mkdir(dirname(join(stateDir, "flows/setup/record.json")), { recursive: true });
  await writeFile(join(stateDir, "flows/setup/record.json"), '{"synthetic":"attempt"}');
  if (box === "old-recovery") {
    await mkdir(oldRecovery, { recursive: true });
    await writeFile(join(oldRecovery, "current.json"), "{}");
    return { root, ...roots };
  }
  await writeStartAgainMarker(
    roots,
    await startAgainMarkerFor(roots, {
      attemptId: "33333333-3333-4333-8333-333333333333",
      frozenDigest: "a".repeat(64),
    }),
  );
  if (box === "unfinishable") {
    await mkdir(dirname(join(stateDir, "flows/setup/record.json")), { recursive: true });
    await writeFile(join(stateDir, "flows/setup/record.json"), '{"changed":"after the marker"}');
  }
  if (box === "unlisted") await writeFile(join(venueDir, "venue.db"), "written after the marker");
  return { root, ...roots };
}

const MODES = ["supervised", "direct"] as const;
type Mode = (typeof MODES)[number];

/** Starts the box in `mode` on a real listener; `restart` is what Try again reaches in either mode. */
async function startIn(
  mode: Mode,
  roots: { stateDir: string; venueDir: string },
  extraEnv: NodeJS.ProcessEnv = {},
  recovery?: {
    readRecoveryState: typeof readRecoveryState;
    writeRecoveryState: typeof writeRecoveryState;
  },
) {
  listener.port = undefined;
  const listenerEnv = {
    WAITRON_HTTP_HOST: "127.0.0.1",
    WAITRON_HTTP_PORT: "3000",
    WAITRON_HTTP_LANDING_PORT: "0",
  };
  const restart = vi.fn();
  const writes = vi.fn(async () => {});
  const startServer = vi.fn(stopped);
  if (mode === "supervised") {
    await entry.runEntry({
      ...roots,
      args: [],
      statfs: plentyOfSpace,
      baseEnv: { ...listenerEnv, ...extraEnv },
      readRecoveryState: async () => FRESH,
      writeRecoveryState: writes,
      ...recovery,
      withRecoveryLock: async (_path, body) => body(),
      loadBoxEnv: async (base) => base,
      runStagedRestore: async () => false,
      runStagedReset: async () => false,
      assertReplacementPresent: async () => {},
      assertNotAhead: async () => {},
      startServer,
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async (app, options) => {
        expect(options.port).toBe(3000);
        const server = await serveRecovery(app, options);
        closes.push(() => closeListener(server));
      },
      scheduleStayedUp: () => {},
      installShutdownHandlers: () => {},
      log: () => {},
      exit: restart,
    });
  } else {
    const server = await entry.startServerOrFirstSetupResolution(
      {
        WAITRON_STATE_DIR: roots.stateDir,
        WAITRON_VENUE_DIR: roots.venueDir,
        ...listenerEnv,
        ...extraEnv,
      },
      {},
      { startServer, requestRestart: restart },
    );
    closes.push(() => server.close());
  }
  const port = listener.port;
  return {
    get port() {
      if (port === undefined) throw new Error("Expected bound recovery listener");
      return port;
    },
    restart,
    writes,
    startServer,
  };
}

function overHttps(
  port: number,
  path: string,
  language = "en-GB",
  method = "GET",
  payload?: object,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname: "127.0.0.1",
        servername: "waitron.local",
        port,
        path,
        method,
        ca: material.caCertPem,
        headers: {
          "Accept-Language": language,
          ...(payload && { "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" }),
        },
        timeout: 5000,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });
        res.on("end", () => resolve({ status: res.statusCode!, body }));
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("HTTPS test deadline")));
    req.end(JSON.stringify(payload));
  });
}

const STATUS = "\nLevel: recovery. This start was refused before it began, and was not counted.\n";
const REFUSED_TEXT = {
  "setup.start_again_incomplete": {
    en: "<h1>Setting up this box again did not finish</h1>",
    es: `<h1>${START_FAILURE_CAUSE_WORDS["es-ES"].again}</h1>`,
  },
} as const;

/**
 * The disk lines in full, not any word "disk": the log tail and stack trace carry the checkout's
 * path, which may contain it.
 */
const DISK_LINES = [
  "Free space on the box's disk",
  "This start was not counted: the disk is full.",
];
const reportOver = async (port: number, language = "en-GB") =>
  (await overHttps(port, "/recovery-api/report", language)).body;

/** The page names `code` in both languages, the report has the refused-start line, neither a disk line. */
async function expectRefusedPage(port: number, code: keyof typeof REFUSED_TEXT) {
  const en = await overHttps(port, "/", "en-GB");
  expect(en.status).toBe(200);
  expect(en.body).toContain(REFUSED_TEXT[code].en);
  const es = await overHttps(port, "/", "es-ES");
  expect(es.status).toBe(200);
  expect(es.body).toContain(REFUSED_TEXT[code].es);
  const report = await reportOver(port);
  expect(report).toContain(STATUS);
  for (const line of DISK_LINES)
    for (const body of [en.body, es.body, report])
      for (const shown of [line, escapeHtml(line)]) expect(body).not.toContain(shown);
  const status = await overHttps(port, "/recovery-api/status");
  expect(JSON.parse(status.body)).toMatchObject({
    failures: 0,
    level: "recovery",
    lastErrorCode: code,
  });
}

const gone = (path: string) => expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });

it.each(MODES)(
  "the start finishes an interrupted Start again before serving setup (%s)",
  async (mode) => {
    const f = await startingBox("interrupted");
    const started = await startIn(mode, f);
    expect(started.startServer).toHaveBeenCalledOnce();
    await gone(join(f.stateDir, "flows/setup/record.json"));
    await gone(join(f.venueDir, START_AGAIN_MARKER_FILE));
  },
);

it.each(MODES)(
  "an unfinishable deletion serves the recovery page naming it, and Try again exits (%s)",
  async (mode) => {
    const f = await startingBox("unfinishable");
    const started = await startIn(mode, f);
    await expectRefusedPage(started.port, "setup.start_again_incomplete");
    expect(started.startServer).not.toHaveBeenCalled();
    expect(await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8")).toBe(
      '{"changed":"after the marker"}',
    );
    expect(await stat(join(f.venueDir, START_AGAIN_MARKER_FILE))).toBeTruthy();
    expect(started.restart).not.toHaveBeenCalled();
    const retry = await overHttps(started.port, "/recovery-api/retry", "en-GB", "POST");
    expect(retry).toEqual({ status: 200, body: JSON.stringify({ ok: true }) });
    await vi.waitFor(() => expect(started.restart).toHaveBeenCalledOnce());
    if (mode === "supervised") expect(started.restart).toHaveBeenCalledWith(0);
    expect(started.writes).not.toHaveBeenCalled();
    await gone(join(f.stateDir, "recovery.json"));
  },
);
it.each(MODES)(
  "a refused start's page and report mask every secret in its environment and state folder (%s)",
  async (mode) => {
    const f = await startingBox("unfinishable");
    const env = await plantSecrets(f.stateDir);
    await writeSecretLog(join(f.stateDir, "logs"));
    const started = await startIn(mode, f, env);
    const { status, body } = await overHttps(started.port, "/", "en-GB");
    expect(status).toBe(200);
    expect(body).toContain(REFUSED_TEXT["setup.start_again_incomplete"].en);
    const report = await reportOver(started.port);
    for (const spelling of plantedSpellings()) expect(body + report).not.toContain(spelling);
    for (const words of MASKED_NOTES) expect(report).toContain(words);
    expect(report).toContain(`node ${VISIBLE_NODE_ID} end`);
  },
);

it("a refused start after an earlier failed start shows the new code under 'Why the last start failed'", async () => {
  const f = await startingBox("unfinishable");
  await mkdir(join(f.stateDir, "logs"));
  await writeFile(
    join(f.stateDir, "logs", LOG_FILE_NAME),
    [
      { at: "2026-10-20T10:00:00.000Z", level: "info", event: "server.boot_started" },
      {
        errorCode: "migrations.incomplete",
        detail: "the detail of an older start",
        at: "2026-10-20T10:00:01.000Z",
        level: "error",
        event: "server.boot_failed",
      },
    ]
      .map((line) => `${JSON.stringify(line)}\n`)
      .join(""),
  );
  const started = await startIn("supervised", f);
  const report = await reportOver(started.port);
  const heading = report.indexOf("Why the last start failed (");
  expect(heading).toBeGreaterThan(-1);
  const section = report.slice(heading, report.indexOf("\nLog tail (times in UTC)\n", heading));
  expect(section).toContain("setup.start_again_incomplete");
  expect(section).not.toContain("the detail of an older start");
  expect(section).not.toContain("2026-10-20T10:00:01.000Z");
});

it.each(MODES)(
  "folders reached through a symbolic link still finish an interrupted Start again (%s)",
  async (mode) => {
    const f = await startingBox("interrupted");
    const link = `${f.root}-link`;
    await symlink(f.root, link);
    dirs.push(link);
    const started = await startIn(mode, {
      stateDir: join(link, "state"),
      venueDir: join(link, "venue"),
    });
    expect(started.startServer).toHaveBeenCalledOnce();
    await gone(join(f.stateDir, "flows/setup/record.json"));
    await gone(join(f.venueDir, START_AGAIN_MARKER_FILE));
  },
);

it("a deletion refused for an unlisted file names that file under 'Why the last start failed'", async () => {
  const f = await startingBox("unlisted");
  const lines: { event: string; fields: unknown }[] = [];
  listener.port = undefined;
  await entry.runEntry({
    ...f,
    args: [],
    statfs: plentyOfSpace,
    baseEnv: {
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_PORT: "3000",
      WAITRON_HTTP_LANDING_PORT: "0",
    },
    readRecoveryState: async () => FRESH,
    writeRecoveryState: async () => {},
    loadBoxEnv: async (base) => base,
    startServer: stopped,
    serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
    serveRecovery: async (app, options) => {
      expect(options.port).toBe(3000);
      const server = await serveRecovery(app, options);
      closes.push(() => closeListener(server));
    },
    scheduleStayedUp: () => {},
    installShutdownHandlers: () => {},
    log: (_level, event, fields) => lines.push({ event, fields }),
    exit: () => {},
  });
  if (listener.port === undefined) throw new Error("Expected bound recovery listener");
  const report = await reportOver(listener.port);
  const heading = report.indexOf("Why the last start failed (");
  expect(heading).toBeGreaterThan(-1);
  const section = report.slice(heading, report.indexOf("\nLog tail (times in UTC)\n", heading));
  expect(section).toContain("unlisted file: venue/venue.db");
  expect(lines).toContainEqual({
    event: "recovery.serving_refused_start",
    fields: {
      errorCode: "setup.start_again_incomplete",
      reason: "unlisted file: venue/venue.db",
      surveyReason: "setup record unparseable",
    },
  });
});

it("the development launch logs why the survey offered no choice beside the finisher's reason", async () => {
  const f = await startingBox("unlisted");
  const written: string[] = [];
  const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  try {
    const handle = await startServerOrFirstSetupResolution(
      {
        WAITRON_STATE_DIR: f.stateDir,
        WAITRON_VENUE_DIR: f.venueDir,
        WAITRON_HTTP_HOST: "127.0.0.1",
        WAITRON_HTTP_PORT: "3000",
        WAITRON_HTTP_LANDING_PORT: "0",
      },
      {},
      {
        startServer: () => Promise.reject(new Error("ordinary boot reached")),
        serveResolution: async () => ({ close: async () => {} }),
      },
    );
    await handle.close();
  } finally {
    write.mockRestore();
  }
  const line = written
    .map((text) => JSON.parse(text) as Record<string, unknown>)
    .find((logged) => logged.event === "recovery.serving_refused_start");
  expect(line).toMatchObject({
    errorCode: "setup.start_again_incomplete",
    reason: "unlisted file: venue/venue.db",
    surveyReason: "setup record unparseable",
  });
});

/** A real interrupted attempt with a venue.db written after its marker, and healthy TLS. */
async function foundFilesBox() {
  const base = await mkdtemp(join(tmpdir(), "found-files-start-"));
  dirs.push(base);
  const attempt = await startAgainAttempt(base);
  const { stateDir, venueDir } = attempt.roots;
  await mkdir(join(stateDir, "tls"), { recursive: true });
  for (const [name, value] of Object.entries({
    "ca.crt": material.caCertPem,
    "ca.key": material.caKeyPem,
    "server.pem": material.serverCertPem + material.serverKeyPem,
  }))
    await writeFile(join(stateDir, "tls", name), value);
  await writeFile(join(venueDir, "venue.db"), "found database");
  return { stateDir, venueDir, attempt };
}

function postFormOverHttps(
  port: number,
  path: string,
  form: Record<string, string>,
  language = "en-GB",
) {
  const body = new URLSearchParams(form).toString();
  return new Promise<{ status: number; body: string; headers: IncomingHttpHeaders }>(
    (resolve, reject) => {
      const req = httpsRequest(
        {
          hostname: "127.0.0.1",
          servername: "waitron.local",
          port,
          path,
          method: "POST",
          ca: material.caCertPem,
          headers: {
            "Accept-Language": language,
            "Content-Type": "application/x-www-form-urlencoded",
            "Content-Length": Buffer.byteLength(body),
          },
          timeout: 10_000,
        },
        (res) => {
          let text = "";
          res.on("data", (chunk: Buffer) => {
            text += chunk.toString();
          });
          res.on("end", () =>
            resolve({ status: res.statusCode!, body: text, headers: res.headers }),
          );
        },
      );
      req.on("error", reject);
      req.on("timeout", () => req.destroy(new Error("HTTPS test deadline")));
      req.end(body);
    },
  );
}

it.each(MODES)(
  "the %s entry passes the survey and its Retry restart as onFinished",
  async (mode) => {
    const f = await foundFilesBox();
    const started = await startIn(mode, f);
    const listed = await listedOn(started.port);
    expect(started.restart).not.toHaveBeenCalled();
    const answer = await postFormOverHttps(started.port, "/recovery-api/start-again", {
      email: START_AGAIN_ADMIN.email,
      password: START_AGAIN_ADMIN_PASSWORD,
      choice: "move",
      listed,
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain("<h1>The box is restarting</h1>");
    expect(answer.body).not.toContain("records/set-aside/");
    await vi.waitFor(() => expect(started.restart).toHaveBeenCalledOnce());
    if (mode === "supervised") expect(started.restart).toHaveBeenCalledWith(0);
    await gone(join(f.venueDir, "venue.db"));
    expect(started.startServer).not.toHaveBeenCalled();
  },
);

const FOUND_FILES = "setup.start_again_files_found" as const;
const KEPT = "setup.start_again_kept" as const;
const CHOICE_FORM = 'action="/recovery-api/start-again?';
/** The words only this cause's page has. */
const titleOf = (code: typeof FOUND_FILES | typeof KEPT, locale: "en-GB" | "es-ES") =>
  escapeHtml(
    code === KEPT
      ? OPERATOR_WORDS[KEPT]![locale].title
      : START_FAILURE_CAUSE_WORDS[locale].mayBelong,
  );

/** The digest the page's form carries for the files found. */
async function listedOn(port: number) {
  const listed = /name="listed" value="([0-9a-f]{64})"/.exec(
    (await overHttps(port, "/?set-up", "en-GB")).body,
  )?.[1];
  expect(listed).toBeDefined();
  return listed!;
}

/** Every file under `base`, by path relative to it, with its bytes. */
async function filesUnder(base: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(base, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      out[path.slice(base.length + 1)] = (await readFile(path)).toString("base64");
    }
  return out;
}

const baseOf = (f: { stateDir: string }) => join(f.stateDir, "..");

it.each(MODES)(
  "a found venue.db prompts two choices before asking for the administrator password, in English and Spanish (%s)",
  async (mode) => {
    const f = await foundFilesBox();
    const started = await startIn(mode, f);
    for (const locale of ["en-GB", "es-ES"] as const) {
      const page = await overHttps(started.port, "/", locale);
      expect(page.status).toBe(200);
      expect(page.body).toContain(titleOf(FOUND_FILES, locale));
      expect(page.body).not.toContain("venue/venue.db");
      expect(page.body).not.toContain(CHOICE_FORM);
      const words = ENVIRONMENT_RECOVERY_WORDS[locale];
      for (const [query, title] of [
        ["recover", words.recoverTitle],
        ["set-up", words.move],
      ]) {
        expect(page.body).toContain(escapeHtml(title));
        const confirmation = await overHttps(started.port, "/?" + query, locale);
        expect(confirmation.body).toContain(CHOICE_FORM);
        expect(confirmation.body).toContain(
          `${escapeHtml(START_AGAIN_PAGE_WORDS[locale].password)} <span class="required">*</span>`,
        );
        expect(confirmation.body).toContain('type="password"');
      }
    }
    expect(JSON.parse((await overHttps(started.port, "/recovery-api/status")).body)).toMatchObject({
      level: "recovery",
      lastErrorCode: FOUND_FILES,
    });
    expect(started.startServer).not.toHaveBeenCalled();
    expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("found database");
  },
);

it.each(MODES)(
  "Keep: the kept page, the record on disk, and the next start serves the kept page with no form (%s)",
  async (mode) => {
    const f = await foundFilesBox();
    const started = await startIn(mode, f);
    const answer = await postFormOverHttps(started.port, "/recovery-api/start-again", {
      email: START_AGAIN_ADMIN.email,
      password: START_AGAIN_ADMIN_PASSWORD,
      choice: "keep",
      listed: await listedOn(started.port),
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain(titleOf(KEPT, "en-GB"));
    expect(answer.body).not.toContain(CHOICE_FORM);
    const later = (await overHttps(started.port, "/", "en-GB")).body;
    expect(later).toContain(titleOf(KEPT, "en-GB"));
    expect(later).not.toContain(CHOICE_FORM);

    const records = await readStartAgainChoices(f.stateDir, f.attempt);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      choice: "keep",
      attemptId: f.attempt.attemptId.toLowerCase(),
      frozenDigest: f.attempt.frozenDigest,
      setAside: null,
    });
    expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("found database");
    expect(await stat(join(f.venueDir, START_AGAIN_MARKER_FILE))).toBeTruthy();
    expect(started.restart).not.toHaveBeenCalled();

    const next = await startIn(mode, f);
    expect(next.startServer).not.toHaveBeenCalled();
    for (const locale of ["en-GB", "es-ES"] as const) {
      const page = (await overHttps(next.port, "/", locale)).body;
      expect(page).toContain(titleOf(KEPT, locale));
      expect(page).toContain(escapeHtml(OPERATOR_WORDS[KEPT]![locale].action));
      expect(page).not.toContain(titleOf(FOUND_FILES, locale));
      expect(page).not.toContain(CHOICE_FORM);
      expect(page).not.toContain('type="password"');
    }
    expect(JSON.parse((await overHttps(next.port, "/recovery-api/status")).body)).toMatchObject({
      lastErrorCode: KEPT,
    });
  },
);

it.each(MODES)(
  "Move: the answer, one restart, the next start serves setup, venue.db is at state/records/set-aside/<stem>/venue/venue.db with its original bytes (%s)",
  async (mode) => {
    const f = await foundFilesBox();
    const started = await startIn(mode, f);
    expect(await reportOver(started.port)).not.toContain("Files moved to:");
    const answer = await postFormOverHttps(started.port, "/recovery-api/start-again", {
      email: START_AGAIN_ADMIN.email,
      password: START_AGAIN_ADMIN_PASSWORD,
      choice: "move",
      listed: await listedOn(started.port),
    });
    expect(answer.status).toBe(200);

    const records = await readStartAgainChoices(f.stateDir, f.attempt);
    expect(records).toHaveLength(1);
    const record = records[0]!;
    const stem = `${Date.parse(record.at)}-${f.attempt.attemptId.toLowerCase()}`;
    expect(record).toMatchObject({
      choice: "move",
      setAside: {
        state: `${START_AGAIN_SET_ASIDE_DIR}/${stem}/state`,
        venue: `${START_AGAIN_SET_ASIDE_DIR}/${stem}/venue`,
      },
    });
    expect(await reportOver(started.port)).toContain(
      `Files moved to: state/${START_AGAIN_SET_ASIDE_DIR}/${stem}`,
    );
    const later = await renderStartFailureReport({
      state: { ...FRESH, level: "recovery", failures: 3 },
      logDir: join(f.stateDir, "logs"),
      knownSecrets: NO_SECRETS,
    });
    expect(later).toContain(`"folder":"${stem}"`);
    expect(later).not.toContain(START_AGAIN_ADMIN_PASSWORD);
    expect(answer.body).toContain("<h1>The box is restarting</h1>");
    expect(answer.body).not.toContain("records/set-aside/");
    await vi.waitFor(() => expect(started.restart).toHaveBeenCalledOnce());
    if (mode === "supervised") expect(started.restart).toHaveBeenCalledWith(0);

    await gone(join(f.venueDir, "venue.db"));
    expect(
      await readFile(
        join(f.stateDir, START_AGAIN_SET_ASIDE_DIR, stem, "venue", "venue.db"),
        "utf8",
      ),
    ).toBe("found database");
    await gone(join(f.venueDir, START_AGAIN_MARKER_FILE));
    expect(started.startServer).not.toHaveBeenCalled();

    const next = await startIn(mode, f);
    expect(next.startServer).toHaveBeenCalledOnce();
    expect(next.restart).not.toHaveBeenCalled();
    expect(started.restart).toHaveBeenCalledOnce();
    expect(
      await readFile(
        join(f.stateDir, START_AGAIN_SET_ASIDE_DIR, stem, "venue", "venue.db"),
        "utf8",
      ),
    ).toBe("found database");
  },
);

it.each(MODES)(
  "a page opened before a file changed cannot act: change venue.db's bytes, POST the old digest, get filesChanged, and every file is unchanged (%s)",
  async (mode) => {
    const f = await foundFilesBox();
    const started = await startIn(mode, f);
    const listed = await listedOn(started.port);
    await writeFile(join(f.venueDir, "venue.db"), "a different found database");
    const before = await filesUnder(baseOf(f));
    for (const choice of ["keep", "move"]) {
      const answer = await postFormOverHttps(started.port, "/recovery-api/start-again", {
        email: START_AGAIN_ADMIN.email,
        password: START_AGAIN_ADMIN_PASSWORD,
        choice,
        listed,
      });
      expect(answer.status).toBe(409);
      expect(answer.body).toContain(escapeHtml(START_AGAIN_PAGE_WORDS["en-GB"].filesChanged));
    }
    expect(await filesUnder(baseOf(f))).toEqual(before);
    expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("a different found database");
    expect(started.restart).not.toHaveBeenCalled();
  },
);

it.each(MODES)(
  "six wrong passwords, Retry, a new start: the seventh try still waits (%s)",
  async (mode) => {
    const f = await foundFilesBox();
    const started = await startIn(mode, f);
    const listed = await listedOn(started.port);
    for (let n = 0; n < 6; n++) {
      const answer = await postFormOverHttps(started.port, "/recovery-api/start-again", {
        email: START_AGAIN_ADMIN.email,
        password: "not-the-administrator-password",
        choice: "move",
        listed,
      });
      expect(answer.status).toBe(403);
      expect(answer.body).toContain(escapeHtml(RECOVERY_SIGN_IN["en-GB"].wrongEmail));
    }
    const retry = await overHttps(started.port, "/recovery-api/retry", "en-GB", "POST");
    expect(retry).toEqual({ status: 200, body: JSON.stringify({ ok: true }) });
    await vi.waitFor(() => expect(started.restart).toHaveBeenCalledOnce());

    const next = await startIn(mode, f);
    expect(await listedOn(next.port)).toBe(listed);
    const seventh = await postFormOverHttps(next.port, "/recovery-api/start-again", {
      email: START_AGAIN_ADMIN.email,
      password: START_AGAIN_ADMIN_PASSWORD,
      choice: "move",
      listed,
    });
    expect(seventh.status).toBe(429);
    const retryAfter = Number(seventh.headers["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(seventh.body).toContain(escapeHtml(START_AGAIN_PAGE_WORDS["en-GB"].throttled(1)));
    expect(await readFile(join(f.venueDir, "venue.db"), "utf8")).toBe("found database");
    expect(await readStartAgainChoices(f.stateDir, f.attempt)).toEqual([]);
    expect(next.restart).not.toHaveBeenCalled();
  },
);

describe("settings recovery", () => {
  const solo = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  async function soloSettings(
    copy: boolean | "empty" | "keyless" | "mismatch" | "spare" | "unfinished" = false,
  ) {
    const { root, ...roots } = await startingBox("settings");
    if (copy === "unfinished") {
      await startAgainAttempt(root);
      await rm(join(roots.venueDir, START_AGAIN_MARKER_FILE));
    }
    const id = await seedNode(solo.db);
    const env = {
      WAITRON_NODE_ID: id,
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    };
    const file = join(roots.venueDir, "node.db");
    await solo.node.archiveTo(file);
    await establishNodeIdentity({ ownerDb: solo.db, node: solo.node, ring: loadKeyRing(env) }, id);
    await writeNodeMembership(
      solo.db,
      signedMembershipDoc(1, { signerNodeId: copy === "spare" ? "other" : id }),
    );
    let keyName: string | undefined;
    if (copy) {
      keyName = (await mintMasterKey(solo.db, { bytes: HELD_MASTER_KEY })).name;
      await mintMasterKey(solo.db);
      if (copy === "mismatch") await setNodePublicKey(solo.db, id, generateNodeKeyPair().publicKey);
      const packet = sealNodeState(
        [
          copy === "empty" || copy === "keyless"
            ? {
                name: "node.dump",
                bytes: copy === "empty" ? Buffer.alloc(0) : await readFile(file),
              }
            : await nodeDumpEntry(solo.node, root),
        ],
        sealingPublicKey(HELD_MASTER_KEY),
      );
      await withTransaction(solo.db, (tx) => writeSealedStateRow(tx, id, packet, new Date()));
    }
    await solo.db.archiveTo(join(roots.venueDir, "venue.db"));
    return { roots, env, file, keyName, start: () => resolveFirstSetupEntry(roots, env) };
  }

  it.each(["keyless", "empty", "damaged", "missing"])(
    "stops a solo box with %s settings and no copy",
    async (kind) => {
      const { file, start } = await soloSettings();
      if (kind === "missing") await rm(file);
      if (kind === "empty" || kind === "damaged")
        await writeFile(file, kind === "empty" ? "" : "bad database");
      const result = await start();
      if (result.kind !== "resolution") throw new Error(result.kind);
      expect(
        await (await result.app.request("/setup-api/first-setup/status")).json(),
      ).toMatchObject({
        settings: { copy: false, spare: false },
      });
    },
  );

  async function damageTable(
    venueDir: string,
    table: "master_keys" | "node_membership" | "activity_log",
  ) {
    const file = join(venueDir, "venue.db");
    const db = new DatabaseSync(file);
    const row = db.prepare("select rootpage from sqlite_schema where name=?").get(table)!;
    db.close();
    const bytes = await readFile(file);
    bytes[(Number(row.rootpage) - 1) * bytes.readUInt16BE(16)] = 0;
    await writeFile(file, bytes);
    using check = new DatabaseSync(file, { readOnly: true });
    expect(() => check.prepare("select * from " + table).all()).toThrow(/malformed/);
  }

  async function expectNoCopy(
    result: Awaited<ReturnType<typeof resolveFirstSetupEntry>>,
    spare = false,
  ) {
    if (result.kind !== "resolution") throw new Error(result.kind);
    expect(await (await result.app.request("/setup-api/first-setup/status")).json()).toMatchObject({
      settings: { copy: false, spare },
    });
  }

  it.each(["solo", "main", "spare", "healthy"])("damaged master keys on a %s box", async (kind) => {
    const { roots, env, file, start } = await soloSettings(true);
    if (kind === "main" || kind === "spare") {
      const other = await seedNode(solo.db);
      await setNodePublicKey(solo.db, other, generateNodeKeyPair().publicKey);
      const here = { nodeId: env.WAITRON_NODE_ID, contactUrl: "https://here" };
      const there = { nodeId: other, contactUrl: "https://there" };
      await holdChartNamingMainBox(
        solo.db,
        kind === "main" ? here : there,
        kind === "main" ? there : here,
      );
      await rm(join(roots.venueDir, "venue.db"));
      await solo.db.archiveTo(join(roots.venueDir, "venue.db"));
    }
    if (kind === "healthy") {
      await rm(file);
      await solo.node.archiveTo(file);
    } else await writeFile(file, "");
    await damageTable(roots.venueDir, "master_keys");
    if (kind === "healthy" || kind === "spare") expect((await start()).kind).toBe("normal");
    else {
      const log = vi.fn();
      const result = await resolveFirstSetupEntry(roots, env, undefined, log);
      await expectNoCopy(result, kind === "main");
      if (kind === "main") {
        await damageTable(roots.venueDir, "node_membership");
        await expectNoCopy(result, true);
      }
      expect(log).toHaveBeenCalledWith("warn", "settings.inspection_failed", {
        code: "errcode 11",
      });
    }
  });

  it("withholds a readable copy when another table is damaged", async () => {
    const { roots, file, start } = await soloSettings(true);
    await rm(file);
    await damageTable(roots.venueDir, "activity_log");
    using db = new DatabaseSync(join(roots.venueDir, "venue.db"), { readOnly: true });
    expect(db.prepare("select * from node_sealed_state").all()).toHaveLength(1);
    await expectNoCopy(await start());
  });

  it("keeps a missing venue on the normal setup path", async () => {
    const { roots, file, start } = await soloSettings();
    await rm(file);
    await rm(join(roots.venueDir, "venue.db"));
    expect((await start()).kind).toBe("normal");
  });

  it("stops on unreadable membership and refuses a box that joined", async () => {
    const { roots, file, start } = await soloSettings(true);
    await rm(file);
    await damageTable(roots.venueDir, "node_membership");
    await expectNoCopy(await start());
    await markJoined(roots.stateDir, "other");
    const refusal = { kind: "refused", code: "provisioning.database_unreachable" };
    expect(await start()).toMatchObject(refusal);
    const marker = join(roots.stateDir, TLS_JOINED_FILE);
    await rm(marker);
    await symlink(marker, marker);
    expect(await start()).toMatchObject(refusal);
  });

  it("warns when the log hides records and the reader skips the copy check", async () => {
    const { roots, env } = await soloSettings(true);
    const log = vi.fn();
    vi.spyOn(holdings, "readSetupDatabase").mockResolvedValueOnce({
      kind: "read",
      holdings: { rows: 2, kept: 1, records: 1, accepted: 0 },
    });
    expect((await settingsRecovery(roots, env, log))?.status.copy).toBe(false);
    expect(log).toHaveBeenCalledWith("warn", "settings.inspection_failed", {
      code: "incomplete_read",
    });
  });

  it("stops and warns, then offers repair only when the copy read succeeds", async () => {
    const { roots, env, file } = await soloSettings(true);
    await writeFile(file, "bad database");
    const log = vi.fn();
    using reads = vi
      .spyOn(sealed, "readSealedStateRow")
      .mockClear()
      .mockRejectedValueOnce(new Error("read failed"))
      .mockRejectedValueOnce(new Error("still unavailable"));
    const result = await resolveFirstSetupEntry(roots, env, undefined, log);
    if (result.kind !== "resolution") throw new Error(result.kind);
    {
      using blocker = new DatabaseSync(join(roots.venueDir, "venue.lock"));
      blocker.exec("begin immediate");
      const reply = await result.app.request("/setup-api/first-setup/status");
      expect(await reply.json()).toMatchObject({ moveUnavailable: true });
      expect(reads).toHaveBeenCalledTimes(1);
    }
    await expectNoCopy(result);
    expect(log).toHaveBeenCalledWith("warn", "settings.inspection_failed", expect.anything());
    expect(await (await result.app.request("/setup-api/first-setup/status")).json()).toMatchObject({
      settings: { copy: true, spare: false },
    });
  });

  it("refuses a previously offered repair when the copy becomes unreadable", async () => {
    const { roots, env, file } = await soloSettings(true);
    const before = await readFile(file);
    const first = await startIn("supervised", roots, env, {
      readRecoveryState,
      writeRecoveryState,
    });
    const url = "/setup-api/first-setup/resolution";
    const { inspectionId, revision, ownerGeneration } = JSON.parse(
      (await overHttps(first.port, url)).body,
    );
    vi.spyOn(sealed, "readSealedStateRow").mockRejectedValueOnce(new Error("read failed"));
    const reply = await overHttps(first.port, url + "/settings", "en-GB", "POST", {
      inspectionId,
      revision,
      ownerGeneration,
      confirmed: true,
      masterKey: HELD_MASTER_KEY_TEXT,
    });
    expect(JSON.parse(reply.body)).toMatchObject({ error: { code: "setup.attempt_conflict" } });
    expect(await readFile(file)).toEqual(before);
    expect(first.restart).not.toHaveBeenCalled();
  });

  it("logs an unreadable settings path", async () => {
    const { roots, env, file } = await soloSettings();
    await rm(file);
    await mkdir(file);
    const log = vi.fn();
    await resolveFirstSetupEntry(roots, env, undefined, log);
    const detail = { code: "setup.not_ready" };
    expect(log).toHaveBeenCalledWith("warn", "settings.inspection_failed", detail);
  });

  it("offers repair for damage outside the signing key", async () => {
    const { roots, env, file } = await soloSettings(true);
    await rm(file);
    await solo.node.archiveTo(file);
    const db = new DatabaseSync(file);
    const query = "select rootpage from sqlite_schema where name='__drizzle_migrations_node'";
    const row = db.prepare(query).get()!;
    db.close();
    const bytes = await readFile(file);
    bytes[(Number(row.rootpage) - 1) * bytes.readUInt16BE(16)] = 0;
    await writeFile(file, bytes);
    expect((await settingsRecovery(roots, env))?.status.copy).toBe(true);
  });

  it("leaves interrupted staging where the start removes it", async () => {
    const { roots, env } = await soloSettings(true);
    using publish = vi.spyOn(placement, "publishNodeDb");
    publish.mockImplementation(async (file) => {
      expect((await stat(file)).size).toBeGreaterThan(0);
      await emptyScratch(roots.stateDir, vi.fn());
      await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
      throw new Error("interrupted");
    });
    const attempt = await settingsRecovery(roots, env);
    await expect(attempt!.restore(HELD_MASTER_KEY_TEXT)).rejects.toThrow("interrupted");
  });

  it("starts normally with the signing key only in the write-ahead log", async () => {
    const { file, start } = await soloSettings();
    const signed = file + ".signed";
    await solo.node.archiveTo(signed);
    const node = new DatabaseSync(file);
    try {
      node.exec("pragma journal_mode = wal; pragma wal_checkpoint(truncate)");
      const before = await readFile(file);
      node.prepare("attach database ? as signed").run(signed);
      node.exec("insert into box select * from signed.box");
      expect(await readFile(file)).toEqual(before);
      expect((await start()).kind).toBe("normal");
    } finally {
      node.close();
    }
  });

  it("leaves a handed-over box with lost settings on the normal refusal path", async () => {
    const { roots, env, start } = await soloSettings();
    await writeRelinquishmentMark(roots.stateDir, env.WAITRON_NODE_ID);
    expect((await start()).kind).toBe("normal");
  });

  it.each([
    "pending-adoption.json",
    "reset-request.json",
    "replaced.json",
    "environment-recovery-move.json",
  ])("does not offer repair beside %s", async (name) => {
    const { roots, env } = await soloSettings(true);
    await writeFile(join(roots.stateDir, name), "{}");
    expect(await settingsRecovery(roots, env)).toBeUndefined();
  });

  it("leaves a box whose chart names another main on the normal startup path", async () => {
    const { start } = await soloSettings("spare");
    expect((await start()).kind).toBe("normal");
  });

  it("keeps an unfinished setup on its own path even with a usable copy", async () => {
    const { roots, env, start } = await soloSettings("unfinished");
    expect((await settingsRecovery(roots, env))?.status.copy).toBe(true);
    expect((await start()).kind).toBe("normal");
  });

  it.each(["empty", "keyless", "mismatch", "vault"] as const)(
    "rejects an unusable copy (%s) before moving the original",
    async (kind) => {
      const { roots, env, file } = await soloSettings(kind === "vault" ? true : kind);
      if (kind === "vault") env.WAITRON_CREDENTIALS_KEY = "";
      const original = await readFile(file);
      const attempt = await settingsRecovery(roots, env);
      if (!attempt) throw new Error("Missing repair");
      await expect(attempt.restore(HELD_MASTER_KEY_TEXT)).rejects.toMatchObject({
        code: "backup.artifact_invalid",
      });
      expect(await readFile(file)).toEqual(original);
    },
  );

  it("shows the same masked setup failure on the page and download and hides both logs without keys", async () => {
    const { roots, env } = await soloSettings(true);
    const { WAITRON_CREDENTIALS_KEY: key, ...identity } = env;
    const keys = join(roots.stateDir, "secrets.env");
    await writeFile(keys, `WAITRON_CREDENTIALS_KEY=${key}\n`);
    const value = `${key} ${PLANTED_SECRETS.adminPassword} alice@example.com`;
    const detail = {
      event: "server.boot_failed",
      at: "2026-12-29T08:00:00Z",
      detail: `setup-cause ${value}`,
    };
    await writeFile(
      join(roots.stateDir, LOG_FILE_NAME),
      `setup-probe ${value}\n${JSON.stringify(detail)}\n`,
    );
    const start = async () => {
      const result = await resolveFirstSetupEntry(
        roots,
        { ...identity, WAITRON_ADMIN_PASSWORD: PLANTED_SECRETS.adminPassword },
        vi.fn(),
        undefined,
        { ...roots, logDir: roots.stateDir },
      );
      if (result.kind !== "resolution") throw new Error(result.kind);
      return result.app;
    };
    const read = async (app: Hono, url: string) => {
      const reply = await app.request(url, { headers: { "Accept-Language": "en-GB" } });
      expect(reply.status).toBe(200);
      expect(reply.headers.get("Cache-Control")).toBe("no-store");
      const text = (await reply.text()).replaceAll("<wbr>", "");
      expect(text).toContain("credentials.missing");
      for (const secret of [key, ...plantedSpellings(), "alice@example.com"])
        expect(text).not.toContain(secret);
      return text;
    };
    const app = await start();
    const urls = ["/?report&from-setup", "/recovery-api/report"];
    for (const url of urls) {
      const text = await read(app, url);
      for (const label of ["setup-probe", "setup-cause"])
        expect(text).toContain(`${label} *** *** a***e@e***e.com`);
    }
    await rm(keys);
    for (const server of [app, await start()]) {
      for (const url of urls) {
        const text = await read(server, url);
        expect(text).not.toMatch(/setup-probe |setup-cause /);
        expect(text).toContain(
          url === urls[0]
            ? "The log is not shown because the box could not read its keys."
            : "are hidden",
        );
      }
    }
  });

  it("reports lost settings once and shows acceptance only after delivery", async () => {
    const { roots, env } = await soloSettings(true);
    using reads = vi.spyOn(sealed, "readSealedStateRow").mockClear();
    let delivered = false;
    const reports = {
      keepSending: vi.fn(async () => {}),
      detailsFor: async (code: string | null) => ({ code, unsent: !delivered }),
      acceptedFor: async (code: string | null) => delivered && code === "credentials.missing",
    };
    const entry = await resolveFirstSetupEntry(roots, env, vi.fn(), undefined, {
      ...roots,
      logDir: roots.stateDir,
      reports,
    });
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    const read = async () => (await entry.app.request("/setup-api/first-setup/status")).json();
    const details = await entry.app.request("/?report&from-setup&box-language=en-GB");
    const html = await details.text();
    const id = html.match(/name="waitron-start" content="([^"]+)"/)?.[1];
    expect(id).toMatch(/^setup-/);
    expect(html).toContain("This box&#39;s settings are damaged or missing.");
    expect(html).toContain("recover=");
    expect(html).toContain("Nothing about this failure has been sent to Waitron.");
    expect((await entry.app.request("/recovery-api/status")).status).toBe(404);
    const sent = () => entry.app.request("/recovery-api/report-sent?box-language=en-GB");
    const pending = await sent();
    expect(pending.status).toBe(204);
    expect(pending.headers.get("X-Waitron-Recovery")).toBe(id);
    expect(await read()).toMatchObject({ settings: { reportSent: false } });
    delivered = true;
    expect(await read()).toMatchObject({ settings: { reportSent: true } });
    expect(await (await sent()).text()).toContain("sent to Waitron");
    expect(reports.keepSending).toHaveBeenCalledExactlyOnceWith("credentials.missing");
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it("refuses settings recovery over HTTP even with forwarded HTTPS", async () => {
    const { roots, env } = await soloSettings(true);
    const entry = await resolveFirstSetupEntry(roots, env, vi.fn());
    if (entry.kind !== "resolution") throw new Error(entry.kind);
    const reply = await entry.app.request(
      "http://box.test/setup-api/first-setup/resolution/settings",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "same-origin",
          "X-Forwarded-Proto": "https",
        },
        body: "not JSON",
      },
    );
    expect(await reply.json()).toMatchObject({ error: { code: "setup.connection_insecure" } });
  });

  it("clears three failed starts only after the settings are restored", async () => {
    const { roots, env, keyName } = await soloSettings(true);
    const failed = { ...FRESH, failures: 3, level: "recovery" as const };
    await writeRecoveryState(roots.stateDir, failed);
    const boot = () => startIn("supervised", roots, env, { readRecoveryState, writeRecoveryState });
    const first = await boot();
    const url = "/setup-api/first-setup/resolution";
    const { inspectionId, revision, ownerGeneration } = JSON.parse(
      (await overHttps(first.port, url)).body,
    );
    const post = async (change: object) =>
      JSON.parse(
        (
          await overHttps(first.port, url + "/settings", "en-GB", "POST", {
            inspectionId,
            revision,
            ownerGeneration,
            confirmed: true,
            masterKey: HELD_MASTER_KEY_TEXT,
            ...change,
          })
        ).body,
      );
    expect(await post({ confirmed: false })).toMatchObject({
      error: { code: "setup.request_invalid" },
    });
    expect(await post({ inspectionId: "stale" })).toMatchObject({
      error: { code: "setup.attempt_conflict" },
    });
    for (const masterKey of ["invalid", WRONG_MASTER_KEY])
      expect(await post({ masterKey })).toMatchObject({
        error: { code: "promotion.break_glass_invalid", params: { keyName } },
      });
    expect(await readRecoveryState(roots.stateDir)).toEqual(failed);
    expect(await post({})).toEqual({ restarting: true });
    await vi.waitFor(() => expect(first.restart).toHaveBeenCalledWith(0));
    expect(await readRecoveryState(roots.stateDir)).toMatchObject({ failures: 0, clears: 1 });
    expect((await boot()).startServer).toHaveBeenCalledOnce();
  });

  it("keeps the previous settings and logs across a failed publication and retry", async () => {
    const { roots, env, file, start } = await soloSettings(true);
    const old = await readFile(file);
    await writeFile(file + "-journal", "leftover");
    await writeFile(file + "-shm", "index");
    await writeFile(file + "-wal", "");
    const venue = join(roots.venueDir, "venue.db");
    const before = await readFile(venue);
    const kept = join(roots.venueDir, "kept-settings");
    const incoming = join(kept, "node.db.incoming");
    await mkdir(incoming, { recursive: true });
    const attempt = await settingsRecovery(roots, env);
    await expect(attempt!.restore(HELD_MASTER_KEY_TEXT)).rejects.toMatchObject({
      code: "ERR_FS_EISDIR",
    });
    await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    await rm(incoming, { recursive: true });
    const names = await readdir(kept);
    expect(names).toHaveLength(1);
    const previous = join(kept, names[0]!, "node.db");
    const reports = createProblemReportStore(
      roots.stateDir,
      () => true,
      () => new Date(),
    );
    const [report] = await reports.list();
    expect(report).toBeDefined();
    expect(await reports.read(report!.reportId)).toContain(
      join("kept-settings", names[0]!, "node.db"),
    );
    expect(await readFile(previous)).toEqual(old);
    expect(await readFile(previous + "-journal", "utf8")).toBe("leftover");
    expect(await readFile(previous + "-shm", "utf8")).toBe("index");
    expect((await stat(previous + "-wal")).size).toBe(0);
    const retry = await settingsRecovery(roots, env);
    await retry!.restore(HELD_MASTER_KEY_TEXT);
    expect((await start()).kind).toBe("normal");
    expect(await readFile(venue)).toEqual(before);
    expect(await readdir(kept)).toEqual(names);
  });
});
