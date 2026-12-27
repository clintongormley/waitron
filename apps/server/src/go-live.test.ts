import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  nodes,
  openVenueDatabase,
  persons,
  readVenueSettings,
  saveVenueFields,
  venueCredentials,
  withTransaction,
  type Database,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { createNameWait } from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import { VENUE_FILE, VENUE_HOLDER_FILE } from "@waitron/store";
import { adminShutdownDuties } from "./admin-shutdown-duties.js";
import type { BackupRuntimeStatus, BackupSupervisor } from "./backup-supervisor.js";
import { createTurns } from "./backup-turns.js";
import type { CloudConnectionStatus } from "./cloud-client.js";
import type { ServerConfig } from "./config.js";
import type { BuiltLive, GoLiveRequest } from "./go-live-build.js";
import { createGoLive } from "./go-live.js";
import { createJobRunner } from "./job-runner.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { fullPractice, LOGINS, ring, SESSIONS } from "./testing/full-practice.js";
import { agency, CERTIFICATE } from "./testing/go-live-agency.js";
import { confirmMasterKey, diskHost, nightHours, sell } from "./testing/go-live.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import { rowsIn } from "./testing/missing-ids.js";
import { practiceRequest } from "./testing/practice-export.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { useTestProducer } from "./testing/test-producer.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const failure = new AppError("box_host.busy", {});
const fails = () => Promise.reject(failure);
const EMAIL = {
  ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
  ...{ user: "till", password: "secret", from: "owner@example.test" },
};
beforeEach(() => {
  agency.accepts = agency.saves = true;
});

/** Practice in use, selling behind the real stop beside a real job. A test replaces what happens
 * `at` a moment of the run; `look` is the second one. */
async function practiceBox() {
  const root = await mkdtemp(join(tmpdir(), "go-live-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await copyMigrationsRoot(join(root, "migrations"));
  const stateDir = join(root, "state");
  const venueDir = join(stateDir, "venue");
  await mkdir(venueDir, { recursive: true });
  await writeFile(join(venueDir, VENUE_FILE), "practice");
  const folder = join(stateDir, "scratch/go-live");
  const { administrator } = await fullPractice(source);
  const [{ id: nodeId }] = (await source.db.select({ id: nodes.id }).from(nodes)) as [
    { id: string },
  ];
  const config = {
    ...{ stateDir, venueDir, migrationsRoot: join(root, "migrations") },
    ...{ managementOrigin: "https://localhost", devMode: false, onboardingIntent: "prepare" },
  } as ServerConfig;

  const log = vi.fn();
  const runner = createJobRunner({ now: () => new Date(), log, subscribe: () => () => {} });
  onTestFinished(() => runner.stopJobs());
  const job = vi.fn(async () => ({ nextDueAt: null }));
  const pace = { minSleepMs: 5, maxSleepMs: 5, backoff: { firstMs: 5, maxMs: 5 } };
  runner.add({ name: "menu.activation", applies: () => true, ...pace, pass: job });
  const backup = vi.fn<BackupSupervisor["runForShutdown"]>(async () => {});
  const status = { enabled: true, cloud: false, destinations: [{ id: "folder" }] };
  const shutdown = adminShutdownDuties({
    ...{ db: source.db, node: source.node, nodeId, ring, config, runner, log },
    backup: {
      current: () => status as unknown as BackupRuntimeStatus,
      runForShutdown: backup,
    } as unknown as BackupSupervisor,
    download: { stopForShutdown: () => {} },
    host: synchronisedBoxHost(),
    streamHost: {} as never,
    ...{ readSpare: async () => null, readBoxEnv: async () => ({}), isMain: () => true },
    ...{ now: () => new Date(), workforceEnabled: false },
  });
  onTestFinished(() => shutdown.close());
  const app = new Hono();
  app.use(shutdown.middleware);
  let slow: Promise<void> | undefined;
  app.post("/sales", async (c) => {
    await slow;
    await sell(source.db, "preproduction");
    return c.body(null, 204);
  });
  const sale = async () => (await app.request("/sales", { method: "POST" })).status;

  const host = diskHost();
  const turns = createTurns();
  const own = await confirmMasterKey({ turns, practice: source.db, practiceNodeId: nodeId }, host);
  const clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
  const nothing = async () => {};
  const at = { wait: nothing, look: nothing, making: nothing, save: nothing, clear: nothing };
  const goLive = createGoLive({
    ...{ practice: { venue: source.db, node: source.node }, practiceNodeId: nodeId, ring, config },
    ...{ environment: {}, build: "test", release: { bundled: true, version: "1.2.3" }, turns, log },
    ...{ nameWait: createNameWait(clock.monotonic), testClock: clock, shutdown },
    now: () => new Date(clock.wall()),
    cloud: { status: async () => ({ state: "not_connected", code: "" }) as CloudConnectionStatus },
    async timeServiceSynchronised() {
      if (shutdown.status().phase === "checking") await at.look();
      return true;
    },
    writeDiskMasterSlot: host.writeDiskMasterSlot,
    async writeDiskMasterKey(...asked) {
      await at.making();
      await host.writeDiskMasterKey(...asked);
    },
    async wait(ms) {
      clock.advance(ms);
      await at.wait();
    },
  });
  const { admin, ...venue } = practiceRequest();
  void admin;
  const request: GoLiveRequest = {
    ...{ personId: administrator, sessionId: SESSIONS.ann, venue },
    ...{ aeatCert: CERTIFICATE, email: EMAIL },
  };
  const saved: BuiltLive[] = [];
  /** Whether the folder was still there at each `clear`. */
  const cleared: boolean[] = [];
  const run = () =>
    goLive.run(request, {
      async save(built) {
        await at.save();
        saved.push(built);
      },
      async clear() {
        cleared.push(existsSync(folder));
        await at.clear();
      },
    });
  /** The run's refusal, or the code of what ended it. */
  const ending = () =>
    run().then(
      () => "made",
      ({ code, params }) => (code === "go_live.refused" ? params.reason : code),
    );
  const holdSales = () => {
    let release!: () => void;
    slow = new Promise((resolve) => (release = resolve));
    return release;
  };
  const sellsAgain = async () => {
    expect(await sale()).toBe(204);
    job.mockClear();
    await vi.waitFor(() => expect(job).toHaveBeenCalled());
  };
  return {
    ...{ at, request, run, ending, goLive, shutdown, backup, job, sale, holdSales, sellsAgain },
    ...{ saved, cleared, folder, host, own, log },
  };
}
type Box = Awaited<ReturnType<typeof practiceBox>>;

it("practice sells during the wait, is refused while live is made, and sells again after a failure without a restart", async () => {
  const box = await practiceBox();
  const sales: number[] = [];
  const sold = async () => void sales.push(await box.sale());
  const before = rowsIn(source.db, "sales").length;
  box.at.wait = box.at.making = sold;
  box.at.save = async () => {
    await sold();
    box.job.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(box.job).not.toHaveBeenCalled();
    throw failure;
  };
  expect(await box.ending()).toBe(failure.code);
  expect(sales).toEqual([204, 503, 503]);
  await box.sellsAgain();
  expect(rowsIn(source.db, "sales")).toHaveLength(before + 2);
});

const openPayment = async () =>
  source.db.insert(payments).values({
    ...{ workingOrderId: (await seedWorkingOrder(source.db)).id, provider: "sumup" },
    ...{ paymentRef: "2", source: "operator_script", amount: 1000, state: "attempting" },
  });
const correctAddress = () =>
  withTransaction(source.db, (tx) => saveVenueFields(tx, { addressLine1: "Calle Menor 2" }, null));
const duringWait = (change: () => Promise<unknown>) => (box: Box) => {
  box.at.wait = async () => void (await change());
};
/** The step, what ended the run, whether practice had been asked to stop, and what goes wrong. */
const steps: [string, string, boolean, (box: Box) => void][] = [
  [
    "the claim",
    "fiscal.regime_not_implemented",
    false,
    ({ request }) => (request.venue.fiscalTerritory = "nowhere"),
  ],
  [
    "the certificate",
    "setup.certificate_refused",
    false,
    ({ request }) => (request.aeatCert = { ...CERTIFICATE, passphrase: "wrong" }),
  ],
  ["the tax test", "fiscal_test", false, () => (agency.accepts = false)],
  ["the wait", failure.code, false, duringWait(fails)],
  [
    "the stop, cancelled on the shutdown page while a sale is still being answered",
    "cancelled",
    true,
    (box) => {
      box.at.wait = async () => {
        const release = box.holdSales();
        void box.sale();
        void vi
          .waitFor(() => expect(box.shutdown.status().phase).toBe("checking"))
          .then(() => box.shutdown.cancel())
          .finally(release);
      };
    },
  ],
  [
    "the second look, the person suspended",
    "person_not_allowed",
    true,
    duringWait(async () => source.db.update(persons).set({ status: "suspended" })),
  ],
  ["the second look, a payment opened", "money_open", true, duringWait(openPayment)],
  ["the second look, the address corrected", "details_changed", true, duringWait(correctAddress)],
  [
    "the copy",
    "setup.import_hours",
    true,
    (box) => {
      box.request.venue.dayCutover = "03:00";
      box.at.wait = () => nightHours(source.db, "2035-12-31");
    },
  ],
  ["the check of live", "go_live.check_failed", true, () => (agency.saves = false)],
  ["the save", failure.code, true, ({ at }) => (at.save = fails)],
];
it.each(steps)(
  "a failure at %s leaves practice selling and nothing behind (%s)",
  async (_step, code, stopped, arrange) => {
    const box = await practiceBox();
    arrange(box);
    expect(await box.ending()).toBe(code);
    await box.sellsAgain();
    expect(existsSync(box.folder)).toBe(false);
    expect(box.host.slots).toEqual([box.own]);
    // `clear` may have to remove a record that names the folder.
    expect(box.cleared).toEqual(stopped ? [true] : []);
    expect(box.saved).toEqual([]);
  },
);

it("a clear that fails: practice stays stopped, another run is refused, and the live folder is kept until Cancel on the page", async () => {
  const box = await practiceBox();
  box.at.look = fails;
  box.at.clear = () => Promise.reject(new AppError("storage.disk_full", {}));
  expect(await box.ending()).toBe(failure.code);
  const undone = { errorCode: "storage.disk_full" };
  expect(box.log).toHaveBeenCalledWith("warn", "go_live.undo_failed", undone);
  expect(await box.sale()).toBe(503);
  const kept = join(box.folder, "venue");
  expect(existsSync(join(kept, VENUE_FILE))).toBe(true);
  // There while anything in this process has the database open.
  expect(existsSync(join(kept, VENUE_HOLDER_FILE))).toBe(false);
  expect(await box.ending()).toBe("box.shutdown_in_progress");
  expect(existsSync(kept)).toBe(true);
  box.at.clear = async () => {};
  await box.shutdown.cancel();
  await box.sellsAgain();
});

it("a failed Go live, refused because Shut down is under way, leaves that Shut down alone", async () => {
  const box = await practiceBox();
  // The fixture's saved logins are not real ones, and Shut down reads the backup's.
  await source.db.delete(venueCredentials);
  let finish!: () => void;
  box.backup.mockImplementationOnce(
    (signal) =>
      new Promise((resolve, reject) => {
        finish = resolve;
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  const actor = { source: "person", person: box.request.personId } as const;
  box.at.wait = () => box.shutdown.start(actor);
  expect(await box.ending()).toBe("box.shutdown_in_progress");
  expect(existsSync(box.folder)).toBe(false);
  expect(box.shutdown.status().phase).toBe("checking");
  finish();
  await vi.waitFor(() => expect(box.shutdown.status().phase).toBe("ready"));
});

it.each(["look", "making"] as const)(
  "Cancel on the shutdown page during the check, at the %s: the run ends as cancelled, not as made, and practice sells",
  async (moment) => {
    const box = await practiceBox();
    box.at[moment] = async () => void box.shutdown.cancel();
    const making = vi.spyOn(box.host, "writeDiskMasterKey");
    expect(await box.ending()).toBe("cancelled");
    expect(making).toHaveBeenCalledTimes(moment === "look" ? 0 : 1);
    expect(box.saved).toEqual([]);
    expect(existsSync(box.folder)).toBe(false);
    await box.sellsAgain();
  },
);

it("the server closes after a failed save: nothing is deleted", async () => {
  const box = await practiceBox();
  box.at.save = () => {
    void box.shutdown.close();
    return fails();
  };
  expect(await box.ending()).toBe(failure.code);
  expect(existsSync(join(box.folder, "venue", VENUE_FILE))).toBe(true);
  expect(box.cleared).toEqual([]);
});

it("closing during the wait ends the run, and waits until its folder is gone", async () => {
  const box = await practiceBox();
  let gone: Promise<boolean> | undefined;
  box.at.wait = async () => {
    gone = box.goLive.close().then(() => !existsSync(box.folder));
  };
  await expect(box.run()).rejects.toMatchObject({ name: "AbortError" });
  expect(await gone).toBe(true);
});

it("another tax ID goes through: card login, readers and bank account stay behind", async () => {
  const box = await practiceBox();
  box.request.venue.taxId = "89890001K";
  const live = await box.run();
  expect(box.saved).toEqual([live]);
  expect(box.cleared).toEqual([]);
  const opened = await openVenueDatabase(join(live.folder, "venue"));
  try {
    const purposes = rowsIn(opened.venue, "venue_credentials").map(({ purpose }) => purpose);
    const cards = LOGINS.map(({ purpose }) => purpose).filter((name) =>
      name.startsWith("payments"),
    );
    expect(cards).not.toEqual([]);
    expect(purposes).toContain("fiscal.aeat");
    expect(purposes.filter((name) => cards.includes(name as never))).toEqual([]);
    expect(rowsIn(opened.venue, "card_readers")).toEqual([]);
    const account = async (db: Database) => (await readVenueSettings(db)).doc.bankAccount?.iban;
    expect(await account(source.db)).toMatch(/^ES/);
    expect(await account(opened.venue)).toBeUndefined();
  } finally {
    await opened.close();
  }
});

it("a second run while one is running is refused, and the first finishes", async () => {
  const box = await practiceBox();
  let second: string | undefined;
  box.at.wait = async () => {
    box.at.wait = async () => {};
    second = await box.ending();
  };
  expect(await box.ending()).toBe("made");
  expect(second).toBe("running");
  expect(box.saved).toHaveLength(1);
});
