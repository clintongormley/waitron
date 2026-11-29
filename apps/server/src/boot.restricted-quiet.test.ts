import { seedModuleSettings } from "../test/module-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { seedManager } from "@waitron/identity/test/fixtures.js";
import { signingPasskey } from "@waitron/identity/test/passkey-signer.js";
import { webauthnCredentials } from "@waitron/identity";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { withNodeTransaction, withTransaction, enqueueMail } from "@waitron/db";
import { useVenueDb, type VenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing } from "@waitron/credentials";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { recordHandoverRestrictionTx } from "@waitron/node-db";
import type { SpawnFn } from "@waitron/stream";
import { FakeLitestream } from "@waitron/stream/testing/fake-litestream.js";
import { SwitchableStore } from "@waitron/stream/testing/switchable-store.js";
import type { StartedServer } from "./boot.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { establishNodeIdentity } from "./node-identity.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { writeBackupKey } from "./backup-env-writer.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { mintMasterKey } from "./testing/master-key.js";
import { httpsVia } from "./testing/boot-harness.js";
import { writeStreamSettings } from "./stream-host.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { setupVenue } from "./testing/venue-fixtures.js";

/** The master key backup.env names; the start seals the row only to a master_keys row with its id. */
const MASTER_KEY = Buffer.alloc(16, 17);

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();

const calls = vi.hoisted(() => ({ clockLooks: 0, sweep: 0, spawn: 0, drain: 0, runner: 0 }));

vi.mock("./job-runner.js", async (original) => {
  const actual = await original<typeof import("./job-runner.js")>();
  return {
    ...actual,
    createJobRunner: (...args: Parameters<typeof actual.createJobRunner>) => {
      calls.runner++;
      return actual.createJobRunner(...args);
    },
  };
});

// Counts the fiscal drain's passes, each still running the real drain.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => {
      const real = actual.fiscalSlot(...args);
      return {
        ...real,
        drain: (...drainArgs: Parameters<typeof real.drain>) => {
          calls.drain += 1;
          return real.drain(...drainArgs);
        },
      };
    },
  };
});

// Counts the clock watch's reads of the time service; the watch checks often enough to read it
// within the quiet period.
vi.mock("./clock-watch.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./clock-watch.js")>();
  return {
    ...actual,
    clockWatchJob: (watch: Parameters<typeof actual.clockWatchJob>[0]) =>
      actual.clockWatchJob(watch, 200),
    createClockWatch: (...args: Parameters<typeof actual.createClockWatch>) => {
      const [deps] = args;
      const start = deps.start;
      return actual.createClockWatch({
        ...deps,
        start:
          start === undefined
            ? undefined
            : {
                ...start,
                clockStatus: () => {
                  calls.clockLooks += 1;
                  return start.clockStatus();
                },
              },
      });
    },
  };
});

vi.mock("./card-follow-up.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./card-follow-up.js")>();
  return {
    ...actual,
    cardFollowUpJob: (...args: Parameters<typeof actual.cardFollowUpJob>) => {
      const job = actual.cardFollowUpJob(...args);
      return {
        ...job,
        pass: (ctx: Parameters<typeof job.pass>[0]) => {
          calls.sweep += 1;
          return job.pass(ctx);
        },
      };
    },
  };
});

const migrations = migrationOptionsFor(manifestSets(), null);

const QUIET_MS = 5_000;
const ADMIN_EMAIL = "admin@example.test";
const MANAGEMENT_ORIGIN = "https://dashboard.example";
const RP_ID = "dashboard.example";
const DAY_MS = 24 * 60 * 60 * 1000;
const KEY_ENV = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};

interface Download {
  status: number;
  contentType: string | null;
  head: number[];
  setCookie: string | null;
}

async function downloadOf(response: Response): Promise<Download> {
  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    head: [...new Uint8Array(await response.arrayBuffer()).slice(0, 4)],
    setCookie: response.headers.get("set-cookie"),
  };
}

interface Observed {
  hashBefore: string;
  hashAfter: string;
  clockLooks: number;
  sweep: number;
  spawn: number;
  drain: number;
  runner: number;
  /** The status of a GET of `/` made during the quiet period. */
  pageStatus: number;
  /** A download made on the old box's page during the quiet period, on a restricted start. */
  download?: Download;
  /** The same download after a passkey sign-in: the options request, then the signed answer. */
  passkeyDownload?: Download;
  /** An unsigned request to the old box's route the main box asks for its data, on a restricted start. */
  peerRequest?: { status: number; body: unknown };
  mailStatus: string;
}

function venueFile(suite: VenueDb): string {
  return suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
}

/** venue.db together with its write-ahead log, where a write lands before a checkpoint. */
async function venueHash(suite: VenueDb): Promise<string> {
  const hash = createHash("sha256");
  for (const path of [venueFile(suite), `${venueFile(suite)}-wal`]) {
    try {
      hash.update(await readFile(path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

/**
 * Registers, in the calling `describe`, one start of a folder that a full start would stream,
 * sweep, run the fiscal drain on and run the clock watch for: it holds a bucket copy's settings
 * and a membership, and no host answers, so the start waits for its time and the watch reads the
 * time service at each look. `restricted` adds the handover restriction row. The start runs for
 * `QUIET_MS`, then venue.db's hash and the stand-ins' counts are read for the describe's cases.
 */
function observeStart(options: { restricted: boolean }): () => Observed {
  const suite = useVenueDb({ migrations, resetPerTest: false });
  let server: StartedServer | undefined;
  let scratch: string | undefined;
  let observed: Observed | undefined;
  let closeHttp: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    beforeServerStarts();
    const venue = await setupVenue(suite.db);
    const nodeId = venue.cfg.nodeId;
    const personId = randomUUID();
    await seedPersons(suite.db, { id: personId, displayName: "Queued recipient" });
    await withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "account_action",
        dedupeKey: "quiet-mail",
        personId,
        now: new Date(Date.now() - 2 * DAY_MS),
        notAfter: new Date(Date.now() - DAY_MS),
        params: { purpose: "password_reset" },
      }),
    );
    const ring = loadKeyRing(KEY_ENV);
    await establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring }, nodeId);
    await seedTermZeroMembership(
      { db: suite.db, node: suite.node, ring },
      nodeId,
      "https://box.example",
    );
    await withTransaction(suite.db, (tx) =>
      writeStreamSettings(
        tx,
        ring,
        {
          region: "eu-south-2",
          bucket: "venue-copies",
          prefix: "",
          accessKeyId: "AKIAEXAMPLE",
          secretAccessKey: "secret-example",
        },
        null,
      ),
    );
    if (options.restricted) {
      await withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId,
          operationId: null,
          kind: "superseded",
          successorNodeId: "00000000-0000-4000-8000-0000000000aa",
          membershipTerm: 1,
        }),
      );
    }
    const adminId = await seedManager(suite.db, { email: ADMIN_EMAIL, role: "admin" });
    const passkey = signingPasskey(RP_ID);
    await withTransaction(suite.db, (tx) =>
      tx.insert(webauthnCredentials).values({
        personId: adminId,
        credentialId: passkey.credentialId,
        publicKey: passkey.publicKey,
        counter: 0,
      }),
    );
    scratch = await mkdtemp(join(tmpdir(), "waitron-boot-restricted-quiet-"));
    await ensureBoxSecrets({
      stateDir: scratch,
      hostnames: ["localhost"],
      now: () => new Date(),
      makeKeyRing: () => ({ key: KEY_ENV.WAITRON_CREDENTIALS_KEY, version: 1 }),
    });
    await writeBackupKey(scratch, heldBackupKey(MASTER_KEY));
    await mintMasterKey(suite.db, { bytes: MASTER_KEY });
    await writeFile(join(scratch, "trading.env"), "");
    const { via, close } = httpsVia(await readFile(join(scratch, "tls", "ca.crt")));
    closeHttp = close;
    const migrationsRoot = join(scratch, "migrations");
    for (const [index, set] of manifestSets().entries()) {
      await cp(migrations[index]!.migrationsFolder, join(migrationsRoot, set.name), {
        recursive: true,
      });
    }
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    const env: Record<string, string> = {
      ...KEY_ENV,
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_MANAGEMENT_ORIGIN: MANAGEMENT_ORIGIN,
      WAITRON_MANAGEMENT_RP_ID: RP_ID,
      WAITRON_STATE_DIR: scratch,
      WAITRON_VENUE_DIR: dirname(venueFile(suite)),
      WAITRON_NODE_ID: nodeId,
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "preproduction",
      WAITRON_CLOUD_ORIGIN: "https://cloud.example",
      WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
    };
    const litestream = new FakeLitestream();
    const spawn: SpawnFn = (...args) => {
      calls.spawn += 1;
      return litestream.spawn(...args);
    };
    calls.clockLooks = 0;
    calls.sweep = 0;
    calls.spawn = 0;
    calls.drain = 0;
    calls.runner = 0;
    // A pending change row, as a write outside `withTransaction` leaves one: a request that opened a
    // write transaction would drain it and change the file. Last, so no seeding transaction drains it.
    suite.db.run(
      sql`insert into change_log (id, payload) values (${randomUUID()}, ${JSON.stringify({ resource: "venue" })})`,
    );
    const hashBefore = await venueHash(suite);
    server = await startServer(env, env, {
      timings: { maxTickMs: 600000, minTickMs: 200 },
      stream: { spawn, store: new SwitchableStore(() => new Date()) },
    });
    await vi.waitFor(
      async () => {
        expect((await fetch(`https://127.0.0.1:${httpPort()}/health`, via)).status).toBe(200);
      },
      { timeout: 10_000 },
    );
    // A person opening the box's address is part of the quiet period: the page must not write.
    const pageStatus = (await fetch(`https://127.0.0.1:${httpPort()}/`, via)).status;
    let download: Observed["download"];
    let passkeyDownload: Observed["passkeyDownload"];
    let peerRequest: Observed["peerRequest"];
    if (options.restricted) {
      const downloadWith = async (fields: Record<string, string>) =>
        downloadOf(
          await fetch(`https://127.0.0.1:${httpPort()}/old-box-data`, {
            ...via,
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams(fields).toString(),
          }),
        );
      download = await downloadWith({ email: ADMIN_EMAIL, password: "correct horse" });
      const offered = await fetch(`https://127.0.0.1:${httpPort()}/old-box-data/passkey-options`, {
        ...via,
        method: "POST",
      });
      const { challenge } = (await offered.json()) as { challenge: string };
      passkeyDownload = await downloadWith({
        passkey: JSON.stringify(passkey.assert(challenge, MANAGEMENT_ORIGIN)),
      });
      const peer = await fetch(`https://127.0.0.1:${httpPort()}/api/node/old-box-data`, {
        ...via,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: {}, purpose: "x", signature: "x", signerNodeId: "x" }),
      });
      const text = await peer.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        // Left as text, so the case's toEqual names what came back.
      }
      peerRequest = { status: peer.status, body };
    }
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    observed = {
      hashBefore,
      hashAfter: await venueHash(suite),
      ...calls,
      pageStatus,
      download,
      passkeyDownload,
      peerRequest,
      mailStatus: suite.db.get<{ status: string }>(
        sql`select status from outgoing_mail where dedupe_key = 'quiet-mail'`,
      )!.status,
    };
  }, 60_000);

  afterAll(async () => {
    try {
      if (server !== undefined) await server.close();
    } finally {
      await closeHttp?.();
      if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
    }
  });

  return () => {
    if (observed === undefined) throw new Error("the start was not observed");
    return observed;
  };
}

describe("a restricted start touches nothing outside and nothing in venue.db", () => {
  const observed = observeStart({ restricted: true });

  const workbook = {
    status: 200,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    head: [0x50, 0x4b, 0x03, 0x04],
    setCookie: null,
  };

  it("writes nothing to venue.db, with its own page opened and its data downloaded", () => {
    expect(observed().pageStatus).toBe(200);
    expect(observed().download).toEqual(workbook);
    expect(observed().hashAfter).toBe(observed().hashBefore);
  });

  it("writes nothing to venue.db and sets no cookie for a download after a passkey sign-in", () => {
    expect(observed().passkeyDownload).toEqual(workbook);
    expect(observed().hashAfter).toBe(observed().hashBefore);
  });

  it("mounts the old box's route the main box asks for its data, which refuses an unsigned request", () => {
    expect(observed().peerRequest).toEqual({
      status: 409,
      body: {
        error: { code: "handover.old_box_data_query_refused", params: { reason: "signature" } },
      },
    });
  });

  it("leaves a queued mail as it was", () => {
    expect(observed().mailStatus).toBe("pending");
  });

  it("runs no clock watch look", () => {
    expect(observed().clockLooks).toBe(0);
  });

  it("runs no card-provider sweep", () => {
    expect(observed().sweep).toBe(0);
  });

  it("starts no Litestream child", () => {
    expect(observed().spawn).toBe(0);
  });

  it("builds no job runner", () => {
    expect(observed().runner).toBe(0);
  });

  it("starts no fiscal pass", () => {
    expect(observed().drain).toBe(0);
  });
});

describe("control: the same folder without the restriction row", () => {
  const observed = observeStart({ restricted: false });

  it("writes to venue.db, runs the clock watch, sweeps card providers and starts Litestream", () => {
    const { hashBefore, hashAfter, clockLooks, sweep, spawn } = observed();
    expect(hashAfter).not.toBe(hashBefore);
    expect(clockLooks).toBeGreaterThan(0);
    expect(sweep).toBeGreaterThan(0);
    expect(spawn).toBeGreaterThan(0);
  });

  it("expires a queued mail past its time", () => {
    expect(observed().mailStatus).toBe("expired");
  });

  it("builds one job runner", () => {
    expect(observed().runner).toBe(1);
  });

  it("starts the fiscal drain", () => {
    expect(observed().drain).toBeGreaterThan(0);
  });
});
