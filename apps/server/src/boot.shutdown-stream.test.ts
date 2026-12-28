import { mkdtemp, cp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { withTransaction, openVenueDatabase } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { UPGRADE_STOP_FILE } from "@waitron/store";
import { FakeLitestream } from "@waitron/stream/testing/fake-litestream.js";
import { SwitchableStore } from "@waitron/stream/testing/switchable-store.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { establishNodeIdentity } from "./node-identity.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { writeStreamSettings } from "./stream-host.js";
import { createJobRunner } from "./job-runner.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { writeBackupKey } from "./backup-env-writer.js";
import { HELD_BACKUP_KEY, HELD_MASTER_KEY } from "./testing/recovery-key.js";
import { mintMasterKey } from "./testing/master-key.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});
vi.mock("./job-runner.js", async (load) => {
  const actual = await load<typeof import("./job-runner.js")>();
  return { ...actual, createJobRunner: vi.fn(actual.createJobRunner) };
});
vi.mock("@waitron/db", async (load) => {
  const actual = await load<typeof import("@waitron/db")>();
  return { ...actual, openVenueDatabase: vi.fn(actual.openVenueDatabase) };
});

// A process shuts down once, so each case takes its own copy of the module.
type RunServer = typeof import("./run-server.js");
const shutdown = vi.hoisted(() => ({ current: undefined as unknown as RunServer }));
vi.mock("./run-server.js", async (load) => ({
  ...(await load<RunServer>()),
  whenShutdownStarts: () => shutdown.current.whenShutdownStarts(),
  shutdownDeadlineMs: () => shutdown.current.shutdownDeadlineMs(),
}));

const { startServer } = ephemeralServerFixture();
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

it.each([
  ["", 3_400],
  [" for an upgrade", 20_400],
])(
  "stops Litestream within its reserved window%s even while preliminary jobs hold shutdown",
  async (stop, stopsAt) => {
    shutdown.current = await vi.importActual<RunServer>(`./run-server.js?${stopsAt}`);
    const venue = await setupVenue(suite.db);
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    const scratch = await mkdtemp(join(tmpdir(), "waitron-shutdown-stream-"));
    await ensureBoxSecrets({ stateDir: scratch, hostnames: ["localhost"], now: () => new Date() });
    await writeBackupKey(scratch, HELD_BACKUP_KEY);
    await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
    await writeFile(join(scratch, "trading.env"), "");
    const sources = migrationOptionsFor(manifestSets(), null);
    for (const [i, set] of manifestSets().entries())
      await cp(sources[i]!.migrationsFolder, join(scratch, "migrations", set.name), {
        recursive: true,
      });
    const ringEnv = {
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    };
    const ring = loadKeyRing(ringEnv);
    await establishNodeIdentity({ ownerDb: suite.db, node: suite.node, ring }, venue.cfg.nodeId);
    await seedTermZeroMembership(
      { db: suite.db, node: suite.node, ring },
      venue.cfg.nodeId,
      "https://localhost",
    );
    await withTransaction(suite.db, (tx) =>
      writeStreamSettings(
        tx,
        ring,
        {
          region: "eu-west-1",
          bucket: "copies",
          prefix: "",
          accessKeyId: "A",
          secretAccessKey: "S",
        },
        null,
      ),
    );
    const venueDir = dirname(suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file);
    const env = {
      ...ringEnv,
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_HTTP_PORT: "8080",
      WAITRON_STATE_DIR: scratch,
      WAITRON_VENUE_DIR: venueDir,
      WAITRON_NODE_ID: venue.cfg.nodeId,
      WAITRON_MIGRATIONS_DIR: join(scratch, "migrations"),
      WAITRON_ENV: "preproduction",
    };
    let release!: () => void;
    const held = new Promise<void>((done) => {
      release = done;
    });
    let entered!: () => void;
    const stoppingJobs = new Promise<void>((done) => {
      entered = done;
    });
    const actual = await vi.importActual<typeof import("./job-runner.js")>("./job-runner.js");
    vi.mocked(createJobRunner)
      .mockReset()
      .mockImplementationOnce((deps) => {
        const runner = actual.createJobRunner(deps);
        return {
          ...runner,
          stopJobs: async () => {
            entered();
            await held;
            await runner.stopJobs();
          },
        };
      });
    const binary = new FakeLitestream();
    let server: Awaited<ReturnType<typeof startServer>> | undefined;
    let closing: Promise<void> | undefined;
    try {
      server = await startServer(env, env, {
        stream: { spawn: binary.spawn, store: new SwitchableStore(() => new Date()) },
      });
      await vi.waitFor(() => expect(binary.running()).toBeDefined(), { timeout: 10_000 });
      expect(server.health.readStream().state).toBe("opening");
      const opened = await vi.mocked(openVenueDatabase).mock.results.at(-1)!.value;
      const closeStore = vi.spyOn(opened, "close");
      const output = vi.spyOn(process.stdout, "write");
      const child = binary.running()!;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const handlers = new Map<string, () => void>();
      shutdown.current.installShutdownHandlers(
        { stateDir: scratch, close: () => (closing = server!.close()) },
        {
          on: (signal, handler) => {
            handlers.set(signal, handler);
          },
          write: (_line, done) => done(),
          exit: () => {},
          now: () => new Date(),
        },
      );
      const upgradeStop = join(scratch, UPGRADE_STOP_FILE);
      if (stop !== "")
        await writeFile(upgradeStop, JSON.stringify({ writtenAt: new Date().toISOString() }));
      handlers.get("SIGTERM")!();
      await rm(upgradeStop, { force: true });
      await stoppingJobs;
      await vi.advanceTimersByTimeAsync(stopsAt - 1);
      expect(child.killed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(child.killed).toBe(true);
      expect(closeStore).not.toHaveBeenCalled();
      expect(output.mock.calls.map(([line]) => String(line)).join("")).toContain(
        '"step":"jobRunner"',
      );
      expect(output.mock.calls.map(([line]) => String(line)).join("")).toContain(
        '"streamState":"opening"',
      );
      release();
      vi.useRealTimers();
      await closing;
      expect(closeStore).toHaveBeenCalledOnce();
      output.mockRestore();
    } finally {
      release();
      vi.useRealTimers();
      await closing;
      await server?.close();
      await rm(scratch, { recursive: true, force: true });
    }
  },
  60_000,
);
