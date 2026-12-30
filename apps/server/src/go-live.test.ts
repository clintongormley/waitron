import { existsSync } from "node:fs";
import { readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ne } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  dayCutoverChanges,
  nodes,
  openVenueDatabase,
  persons,
  readVenue,
  saveVenueFields,
  taxpayer,
  venueCredentials,
  withTransaction,
  type Database,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createMenu, previewMenu, publishMenu } from "@waitron/menu";
import { payments } from "@waitron/payments";
import { createNameWait } from "@waitron/provisioning";
import { AppError, seriesCodesFor, type SeriesCodes } from "@waitron/shared";
import { VENUE_FILE, VENUE_HOLDER_FILE } from "@waitron/store";
import { adminShutdownDuties } from "./admin-shutdown-duties.js";
import type { BackupRuntimeStatus, BackupSupervisor } from "./backup-supervisor.js";
import { createTurns } from "./backup-turns.js";
import type { ServerConfig } from "./config.js";
import type { BuiltLive } from "./go-live-build.js";
import { readDetails } from "./go-live-refusals.js";
import { NO_CLOUD, createGoLive, type GoLiveDeps, type GoLiveRun } from "./go-live.js";
import { createJobRunner } from "./job-runner.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { connectedStart } from "./testing/connected-start.js";
import { fullPractice, ring, SESSIONS } from "./testing/full-practice.js";
import { agency, CERTIFICATE, saveCertificate } from "./testing/go-live-agency.js";
import { confirmMasterKey, diskHost, nightHours, sell } from "./testing/go-live.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import { rowsIn } from "./testing/missing-ids.js";
import { confineTo } from "./testing/session-holding.js";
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
async function practiceBox(codes?: Partial<SeriesCodes>) {
  const root = await mkdtemp(join(tmpdir(), "go-live-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await copyMigrationsRoot(join(root, "migrations"));
  const stateDir = join(root, "state");
  const venueDir = join(stateDir, "venue");
  await mkdir(venueDir, { recursive: true });
  await writeFile(join(venueDir, VENUE_FILE), "practice");
  const folder = join(stateDir, "scratch/go-live");
  const { administrator } = await fullPractice(source, codes);
  await saveCertificate(source.db, ring);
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
  app.post("/sales", async (c) => {
    await sell(source.db, "preproduction");
    return c.body(null, 204);
  });
  const sale = async () => (await app.request("/sales", { method: "POST" })).status;

  const host = diskHost();
  const turns = createTurns();
  const own = await confirmMasterKey({ turns, practice: source.db, practiceNodeId: nodeId }, host);
  const clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
  /** Whether live's database was open at each question about its slot; `discardLive` asks first. */
  const openAtSlot: boolean[] = [];
  const nothing = async () => {};
  const at = { wait: nothing, look: nothing, making: nothing, save: nothing, clear: nothing };
  const deps: GoLiveDeps = {
    ...{ practice: { venue: source.db, node: source.node }, practiceNodeId: nodeId, ring, config },
    ...{ environment: {}, baseEnv: {}, build: "test", turns, log },
    release: { bundled: true, version: "1.2.3" },
    ...{ nameWait: createNameWait(clock.monotonic), testClock: clock, shutdown },
    leftovers: async () => ({ bytes: 0 }),
    now: () => new Date(clock.wall()),
    cloud: NO_CLOUD,
    async timeServiceSynchronised() {
      if (shutdown.status().phase === "checking") await at.look();
      return true;
    },
    async writeDiskMasterSlot(slot) {
      openAtSlot.push(existsSync(join(folder, "venue", VENUE_HOLDER_FILE)));
      await host.writeDiskMasterSlot(slot);
    },
    async writeDiskMasterKey(...asked) {
      await at.making();
      await host.writeDiskMasterKey(...asked);
    },
    async wait(ms) {
      clock.advance(ms);
      await at.wait();
    },
  };
  const goLive = createGoLive(deps);
  const request: GoLiveRun = {
    ...{ personId: administrator, sessionId: SESSIONS.ann },
    before: await readDetails(deps),
    email: EMAIL,
    letters: "",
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
  const sellsAgain = async () => {
    expect(await sale()).toBe(204);
    job.mockClear();
    await vi.waitFor(() => expect(job).toHaveBeenCalled());
  };
  return {
    ...{ deps, at, request, run, ending, goLive, shutdown, backup, job, sale, sellsAgain },
    ...{ saved, cleared, openAtSlot, stateDir, folder, host, own, log },
  };
}
type Box = Awaited<ReturnType<typeof practiceBox>>;

async function connectedBox() {
  const box = await practiceBox();
  const cloud = await connectedStart();
  const startGoLive = vi.fn(async (...args: Parameters<typeof cloud.client.startGoLive>) => {
    expect(box.shutdown.status().phase).toBe("idle");
    const result = await cloud.client.startGoLive(...args);
    return { ...result, origin: "https://cloud.example.test" };
  });
  box.deps.cloud = { ...NO_CLOUD, status: cloud.client.status, startGoLive };
  return { box, cloud, startGoLive };
}

it("starts the switch for the Live node and saves the same request after practice stops", async () => {
  const { box, cloud, startGoLive } = await connectedBox();
  const live = await box.run();
  const saved = JSON.parse(await readFile(join(live.folder, "cloud/connection.json"), "utf8"));
  expect(saved.requestId).toBe((await startGoLive.mock.results[0]!.value).requestId);
  expect(saved.goLive).toMatchObject({
    nodeId: live.nodeId,
    confirmedBy: box.request.personId,
    sourceInstallationId: cloud.registration.installationId,
  });
  const { country, legalName, taxId } = box.request.before.venue;
  expect(startGoLive.mock.calls[0]![0].business).toEqual({ country, legalName, taxId });
  await cloud.unchanged();
});

it.each(["press", "shutdown"])("requires the built-in Administrator at the %s", async (when) => {
  const { box } = await connectedBox();
  const { personId } = box.request;
  await withTransaction(source.db, async (tx) => {
    await seedPersons(tx, { displayName: "Other", role: "admin", email: "other@example.test" });
    if (when === "press") return;
    const { id } = await createMenu(tx, { name: "Lunch" });
    await publishMenu(tx, id, (await previewMenu(tx, id)).hash, personId);
  });
  const deny = () =>
    confineTo(source.db, personId, ["system.manage", "node.manage", "menu.manage"]);
  if (when === "press") await deny();
  else box.at.wait = deny;
  const stop = vi.spyOn(box.deps.shutdown, "stopFor");
  expect(await box.ending()).toBe("person_not_allowed");
  expect(stop).toHaveBeenCalledTimes(when === "press" ? 0 : 1);
  expect(box.saved).toEqual([]);
  await box.sellsAgain();
});

it("never starts shutdown if Cloud refuses the switch", async () => {
  const { box, cloud } = await connectedBox();
  cloud.reply.state = "awaiting_cloud";
  const stop = vi.spyOn(box.deps.shutdown, "stopFor");
  expect(await box.ending()).toBe("cloud.unavailable");
  expect(stop).not.toHaveBeenCalled();
  await box.sellsAgain();
});

it.each(["expired", "disconnected", "venueId", "installationId"] as const)(
  "resumes practice after a Cloud change at shutdown (%s)",
  async (why) => {
    const { box, startGoLive } = await connectedBox();
    box.at.look = async () => {
      if (why === "expired") {
        const pending = await startGoLive.mock.results[0]!.value;
        pending.view!.expiresAt = new Date(0).toISOString();
      } else if (why === "disconnected") {
        box.deps.cloud.status = async () => ({ state: "not_connected", code: "" });
      } else {
        const current = await box.deps.cloud.status();
        box.deps.cloud.status = async () => ({
          ...current,
          registration: { ...current.registration!, [why]: crypto.randomUUID() },
        });
      }
    };
    expect(await box.ending()).toBe(
      why === "expired" ? "cloud.unavailable" : "cloud.registration_conflict",
    );
    expect(box.saved).toEqual([]);
    await box.sellsAgain();
  },
);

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
const dayStartsAt = (dayCutover: string) =>
  withTransaction(source.db, async (tx) => {
    const [first] = await tx.delete(dayCutoverChanges).returning();
    await tx.insert(dayCutoverChanges).values({ ...first!, dayCutover });
  });
const duringWait = (change: () => Promise<unknown>) => (box: Box) => {
  box.at.wait = async () => void (await change());
};
/** The step, what ended the run, whether practice had been asked to stop, and what goes wrong. */
const steps: [string, string, boolean, (box: Box) => unknown][] = [
  [
    "the claim",
    "fiscal.regime_not_implemented",
    false,
    ({ request }) => (request.before.venue.fiscalTerritory = "nowhere"),
  ],
  [
    "the certificate",
    "setup.certificate_refused",
    false,
    () => saveCertificate(source.db, ring, { ...CERTIFICATE, passphrase: "wrong" }),
  ],
  ["the tax test", "fiscal_test", false, () => (agency.accepts = false)],
  ["the wait", failure.code, false, duringWait(fails)],
  [
    "the second look, the person suspended",
    "person_not_allowed",
    true,
    duringWait(async () => source.db.update(persons).set({ status: "suspended" })),
  ],
  ["the second look, a payment opened", "money_open", true, duringWait(openPayment)],
  ["the second look, the address corrected", "details_changed", true, duringWait(correctAddress)],
  ...[{ taxId: "89890001K" }, { legalName: "Another SL" }].map(
    (change): [string, string, boolean, (box: Box) => unknown] => [
      `the second look, ${Object.keys(change)[0]} changed`,
      "details_changed",
      true,
      duringWait(async () => source.db.update(taxpayer).set(change)),
    ],
  ),
  [
    "the copy",
    "setup.import_hours",
    true,
    (box) => {
      // Live takes practice's start of day, so only a change after the second look can differ.
      box.request.before.venue.dayCutover = "03:00:00";
      box.at.wait = () => dayStartsAt("03:00:00");
      box.at.look = async () => {
        const read = source.db.withReadTransaction;
        const reads = vi.spyOn(source.db, "withReadTransaction");
        onTestFinished(() => reads.mockRestore());
        reads.mockImplementationOnce(async (body) => {
          const looked = await read(body);
          await dayStartsAt("06:00:00");
          await nightHours(source.db, "2035-12-31");
          return looked;
        });
      };
    },
  ],
  ["the check of live", "go_live.check_failed", true, () => (agency.saves = false)],
  ["the save", failure.code, true, ({ at }) => (at.save = fails)],
];
it.each(steps)(
  "a failure at %s leaves practice selling and nothing behind (%s)",
  async (_step, code, stopped, arrange) => {
    const box = await practiceBox();
    await arrange(box);
    expect(await box.ending()).toBe(code);
    await box.sellsAgain();
    expect(existsSync(box.folder)).toBe(false);
    expect(box.host.slots).toEqual([box.own]);
    // `clear` may have to remove a record that names the folder.
    expect(box.cleared).toEqual(stopped ? [true] : []);
    expect(box.saved).toEqual([]);
    expect(box.openAtSlot).not.toContain(true);
  },
);

it("a clear that fails: practice stays stopped, another run is refused, and the live folder is kept until Cancel on the page", async () => {
  const box = await practiceBox();
  box.at.save = fails;
  box.at.clear = () => Promise.reject(new AppError("storage.disk_full", {}, { reason: "ENOSPC" }));
  expect(await box.ending()).toBe(failure.code);
  const undone = { errorCode: "storage.disk_full", logReason: "ENOSPC" };
  expect(box.log).toHaveBeenCalledWith("warn", "go_live.undo_failed", undone);
  expect(await box.sale()).toBe(503);
  box.job.mockClear();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(box.job).not.toHaveBeenCalled();
  const kept = join(box.folder, "venue");
  expect(existsSync(join(kept, VENUE_FILE))).toBe(true);
  // There while anything in this process has the database open.
  expect(existsSync(join(kept, VENUE_HOLDER_FILE))).toBe(false);
  expect(await box.ending()).toBe("box.shutdown_in_progress");
  expect(existsSync(kept)).toBe(true);
  expect(box.host.slots).toHaveLength(2);
  box.at.clear = async () => {};
  await box.shutdown.cancel();
  expect(box.cleared).toEqual([true, true]);
  expect(existsSync(box.folder)).toBe(false);
  expect(box.host.slots).toEqual([box.own]);
  expect(box.openAtSlot).not.toContain(true);
  await box.sellsAgain();
});

it("Cancel on the shutdown page during the wait changes nothing, and the run goes on", async () => {
  const box = await practiceBox();
  box.at.wait = () => box.shutdown.cancel();
  expect(await box.ending()).toBe("made");
  expect(box.saved).toHaveLength(1);
  expect(box.cleared).toEqual([]);
  expect(existsSync(box.folder)).toBe(true);
});

it("a failed Go live, refused because Shut down is under way, leaves that Shut down alone", async () => {
  const box = await practiceBox();
  // The fixture's saved logins are not real ones, and Shut down reads the backup's.
  await source.db.delete(venueCredentials).where(ne(venueCredentials.purpose, "fiscal.aeat"));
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
    const folder = join(box.stateDir, "go-live");
    const note = join(folder, "setup-clock-step.json");
    await mkdir(folder, { recursive: true });
    await writeFile(note, "[]");
    box.at[moment] = async () => void box.shutdown.cancel();
    const making = vi.spyOn(box.host, "writeDiskMasterKey");
    expect(await box.ending()).toBe("cancelled");
    expect(existsSync(note)).toBe(false);
    expect(making).toHaveBeenCalledTimes(moment === "look" ? 0 : 1);
    expect(box.saved).toEqual([]);
    expect(box.cleared).toEqual([true]);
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

it("a change to practice after the press, before the run begins, is refused", async () => {
  const box = await practiceBox();
  await correctAddress();
  expect(await box.ending()).toBe("details_changed");
  expect(box.saved).toEqual([]);
});

const OTHER = { taxId: "89890001K", legalName: "Another SL", name: "Another" };
const namesIn = async (db: Database) => ({
  taxpayer: rowsIn(db, "taxpayer").map(({ tax_id, legal_name }) => [tax_id, legal_name]),
  name: (await db.withReadTransaction(readVenue)).name,
});

it("live has practice's name and tax ID, whatever others are passed beside them", async () => {
  const box = await practiceBox();
  Object.assign(box.request, { venue: { ...box.request.before.venue, ...OTHER } });
  const live = await box.run();
  expect(box.saved).toEqual([live]);
  expect(box.cleared).toEqual([]);
  const made = await openVenueDatabase(join(live.folder, "venue"));
  const saved = await namesIn(made.venue).finally(() => made.close());
  expect(saved).toEqual({ taxpayer: [["B12345674", "Practice name"]], name: "Casa Delgado" });
  expect(saved).toEqual(await namesIn(source.db));
});

it("another tax ID passed as practice's own makes no live restaurant", async () => {
  const box = await practiceBox();
  Object.assign(box.request.before.venue, OTHER);
  expect(await box.ending()).toBe("setup.provisioning_secret_required");
  expect(box.saved).toEqual([]);
  expect(existsSync(box.folder)).toBe(false);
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

it("keeps the clock note when the server closes during the final check", async () => {
  const box = await practiceBox();
  const folder = join(box.stateDir, "go-live");
  const note = join(folder, "setup-clock-step.json");
  await mkdir(folder, { recursive: true });
  await writeFile(note, "[]");
  box.at.look = async () => {
    void box.shutdown.close();
    void box.goLive.close();
  };
  expect(await box.ending()).toBe("cancelled");
  expect(existsSync(note)).toBe(true);
});

const codesIn = (db: Database) => rowsIn(db, "invoice_series").map(({ code }) => String(code));
const OWN = ["F", "FF", "R", "FR"]; // As `practiceRequest` has them.

it.each<[string, string | undefined, string, string | undefined]>([
  ["practice without a prefix, pressed with B2, makes a live box with B2-S", undefined, "B2", "B2"],
  ["practice with B2, pressed with it, keeps it", "B2", "B2", "B2"],
  ["practice with B2, pressed with C3, makes a live box with C3-S", "B2", "C3", "C3"],
  ["off at the press makes a live box without a prefix although Preparation has B2", "B2", "", ""],
  ["off at the press keeps practice's own codes that have no prefix", undefined, "", undefined],
])("%s", async (_name, had, letters, gets) => {
  const box = await practiceBox(had === undefined ? {} : seriesCodesFor(had));
  const before = codesIn(source.db);
  box.request.letters = letters;
  const live = await box.run();
  const made = await openVenueDatabase(join(live.folder, "venue"));
  const codes = codesIn(made.venue);
  await made.close();
  const minute = codes[0]!.slice(-5);
  const wanted = gets === undefined ? OWN : Object.values(seriesCodesFor(gets));
  expect(codes.sort()).toEqual(wanted.map((code) => `${code}-${minute}`).sort());
  expect(codesIn(source.db)).toEqual(before);
});

it("a stop during the letters check does not prepare a live slot", async () => {
  const { box } = await connectedBox();
  const slot = vi.spyOn(box.deps, "writeDiskMasterSlot");
  box.deps.cloud.sameTaxId = async () => {
    void box.goLive.close();
    return undefined;
  };
  await expect(box.run()).rejects.toMatchObject({ name: "AbortError" });
  expect(slot).not.toHaveBeenCalled();
});
