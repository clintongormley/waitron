import { connectedStart } from "./testing/connected-start.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import {
  backupKey,
  loadKeyRing,
  makeMasterKey,
  putCredential,
  tryGetCredential,
} from "@waitron/credentials";
import {
  nodes,
  openVenueDatabase,
  personRoles,
  persons,
  products,
  readDeploymentEnvironment,
  readMasterKeyPublicKeys,
  readSettings,
  readVenueSettings,
  RECOVERY_PACK_SETTINGS,
  sales,
  tenders,
  venueCredentials,
  withTransaction,
  type Database,
} from "@waitron/db";
import { seedCompletedCashRefund } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { recordStarts } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createNameWait, parseEmailSettings, type VenueRequest } from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import { VENUE_HOLDER_FILE } from "@waitron/store";
import { absences } from "@waitron/workforce";
import { request as setupPage } from "../test/first-fiscal.js";
import { writeBackupKey, type BackupKeyRecord } from "./backup-env-writer.js";
import { createTurns } from "./backup-turns.js";
import { startServer, type StartedServer } from "./boot.js";
import { loadBoxEnv } from "./box-env.js";
import { diskKeyId, saveDiskRoot } from "./disk-root.js";
import { readSavedSmtp } from "./email-delivery.js";
import {
  prepareLive,
  type BuiltLive,
  type GoLiveRequest,
  type LiveBuildDeps,
} from "./go-live-build.js";
import { discardLive } from "./go-live-discard.js";
import { saveSmtpSettings } from "./mail-settings.js";
import { copyMigrationsRoot, httpsVia } from "./testing/boot-harness.js";
import { freePorts } from "./testing/free-ports.js";
import { fullPractice, ring, SESSIONS, TILLS } from "./testing/full-practice.js";
import { agency, saveCertificate as saveSynthetic } from "./testing/go-live-agency.js";
import { confirmMasterKey, diskHost, nightHours, sell } from "./testing/go-live.js";
import { createHourTestClock, type HourTestClock } from "./testing/hour-test-clock.js";
import { mintMasterKey } from "./testing/master-key.js";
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
const EMAIL = {
  ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
  ...{ user: "till", password: "p@ss:\u00f1", from: "owner@example.test" },
};
function pageVenue(page: Omit<VenueRequest, "admin"> & { admin: unknown }): GoLiveRequest["venue"] {
  const { admin, ...venue } = page;
  void admin;
  return venue;
}
let root: string;
let clock: HourTestClock;
let waits: number[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "go-live-build-"));
  await copyMigrationsRoot(join(root, "migrations"));
  clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
  waits = [];
  agency.accepts = agency.saves = true;
  agency.series = [];
  agency.code = null;
  agency.during = async () => {};
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

async function liveDeps(
  practice: LiveBuildDeps["practice"],
  stateDir: string,
  over: Partial<LiveBuildDeps> = {},
): Promise<LiveBuildDeps> {
  const [node] = await practice.venue.select({ id: nodes.id }).from(nodes);
  return {
    ...{ practice, practiceNodeId: node!.id, environment: {}, build: "test", log: () => {} },
    ring: loadKeyRing({ WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64") }),
    config: {
      stateDir,
      migrationsRoot: join(root, "migrations"),
      managementOrigin: "https://localhost",
    },
    nameWait: createNameWait(clock.monotonic),
    turns: createTurns(),
    timeServiceSynchronised: async () => true,
    now: () => new Date(clock.wall()),
    testClock: clock,
    wait: async (ms) => {
      waits.push(ms);
      clock.advance(ms);
    },
    ...over,
  };
}
const asked = (personId: string, over: Partial<GoLiveRequest> = {}): GoLiveRequest => ({
  ...{ personId, sessionId: SESSIONS.ann, venue: pageVenue(practiceRequest()) },
  ...{ email: EMAIL, ...over },
});
const { signal } = new AbortController();

const count = async (db: Database, table: string) =>
  Number((await db.execute<{ n: number }>(sql.raw(`select count(*) n from ${table}`))).rows[0]!.n);

it("a practice box in use builds a live restaurant beside itself, and after a hand swap it starts as production and sells the first record of a new chain", async () => {
  const stateDir = join(root, "state");
  const venueDir = join(stateDir, "venue");
  await mkdir(stateDir);
  const [port] = await freePorts(1);
  const env = {
    ...{ WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: venueDir },
    ...{ WAITRON_MIGRATIONS_DIR: join(root, "migrations"), WAITRON_HTTP_LANDING_PORT: "0" },
    ...{ WAITRON_HTTP_HOST: "127.0.0.1", WAITRON_HTTP_PORT: String(port) },
    WAITRON_MANAGEMENT_RP_ID: "localhost",
    WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
  };
  vi.spyOn(process, "kill").mockReturnValue(true);
  const seams = { boxHost: synchronisedBoxHost() };
  const start = async () => startServer(await loadBoxEnv(env, stateDir), env, seams);
  let server: StartedServer | undefined;
  try {
    server = await start();
    const { via, close } = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
    const base = `https://127.0.0.1:${port}`;
    const health = async () => (await fetch(`${base}/health`, via)).status;
    const made = await fetch(`${base}/setup-api/provision`, {
      ...{ ...via, method: "POST", headers: { "Content-Type": "application/json" } },
      body: JSON.stringify({ mode: "prepare", venue: setupPage, email: EMAIL }),
    });
    expect(made.status, await made.text()).toBe(200);
    await server.close();
    server = undefined;
    const practice = await openVenueDatabase(venueDir);
    const boxRing = loadKeyRing(await loadBoxEnv({}, stateDir));
    await saveSynthetic(practice.venue, boxRing);
    await sell(practice.venue, "preproduction");
    const [person] = await practice.venue.select({ id: persons.id }).from(persons);
    server = await start();

    const during: number[] = [];
    const deps = await liveDeps(practice, stateDir, {
      ring: boxRing,
      environment: await loadBoxEnv(env, stateDir),
      wait: async (ms) => {
        during.push(await health());
        clock.advance(ms);
      },
    });
    const prepared = await prepareLive(
      deps,
      asked(person!.id, { venue: pageVenue(setupPage) }),
      signal,
    );
    const live = await prepared.finish();
    expect(during).toEqual([200]);
    expect(await health()).toBe(200);
    expect(await count(practice.venue, "sales")).toBe(1);

    await practice.close();
    await server.close();
    server = undefined;
    // Live's own setup record stays behind: a start would take it for a setup to finish.
    for (const name of (await readdir(live.folder)).filter((name) => name !== "flows")) {
      if (existsSync(join(stateDir, name))) await rename(join(stateDir, name), join(root, name));
      await rename(join(live.folder, name), join(stateDir, name));
    }
    server = await start();
    expect(await health()).toBe(200);
    await server.close();
    server = undefined;
    await close();
    const after = await openVenueDatabase(venueDir);
    try {
      expect(await readDeploymentEnvironment(after.venue)).toBe("production");
      expect(await count(after.venue, "sales")).toBe(0);
      expect(await count(after.venue, "verifactu_records")).toBe(0);
      await sell(after.venue, "production");
      expect(await recordStarts(after.venue)).toEqual([{ nodeId: live.nodeId, first: true }]);
    } finally {
      await after.close();
    }
  } finally {
    await server?.close();
  }
}, 180_000);

const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const LEFT = ["sales", "verifactu_records", "payments", "refunds"];

/** `fullPractice`, and a refund. No server runs, so a test may write to it. */
async function practiceInUse(over: Partial<LiveBuildDeps> = {}) {
  const practice = await fullPractice(source);
  await saveSynthetic(source.db, ring);
  const [sale] = await source.db.select({ id: sales.id }).from(sales);
  const cash = { saleId: sale!.id, method: "cash", amount: 1000, settledAt: "2026-12-20" } as const;
  const [tender] = await source.db.insert(tenders).values(cash).returning({ id: tenders.id });
  await seedCompletedCashRefund(source.db, {
    ...{ saleId: sale!.id, tenderId: tender!.id, nodeId: practice.cfg.nodeId },
    personId: practice.administrator,
  });
  const files = { venue: source.db, node: source.node };
  const deps = await liveDeps(files, join(root, "state"), { ring, ...over });
  const prepare = (request?: Partial<GoLiveRequest>) =>
    prepareLive(deps, asked(practice.administrator, request), signal);
  const slotDeps = { ...deps, practice: source.db };
  const discard = () => discardLive({ ...slotDeps, stateDir: join(root, "state") });
  return { ...practice, prepare, slotDeps, discard };
}
const duringWait = (change: () => Promise<unknown>) => ({
  wait: async (ms: number) => {
    clock.advance(ms);
    await change();
  },
});
async function inLive<T>(live: BuiltLive, read: (db: Database) => T | Promise<T>): Promise<T> {
  const opened = await openVenueDatabase(join(live.folder, "venue"));
  try {
    return await read(opened.venue);
  } finally {
    await opened.close();
  }
}

it("practice with sales, invoices and refunds gives a live restaurant with none of them, a new box id and new series", async () => {
  const practice = await practiceInUse();
  for (const table of LEFT) expect(await count(source.db, table), table).toBeGreaterThan(0);
  const live = await (await practice.prepare()).finish();
  await inLive(live, async (db) => {
    for (const table of LEFT) expect(await count(db, table), table).toBe(0);
    expect(rowsIn(db, "devices").map(({ id }) => id)).toContain(TILLS.bar);
    expect(rowsIn(db, "nodes").map(({ id }) => id)).toEqual([live.nodeId]);
    expect(live.nodeId).not.toBe(practice.cfg.nodeId);
    const series = rowsIn(db, "invoice_series");
    const keys = (rows: Record<string, unknown>[]) => rows.flatMap(({ id, code }) => [id, code]);
    const old = keys(rowsIn(source.db, "invoice_series"));
    expect(keys(series).filter((key) => old.includes(key))).toEqual([]);
  });
});

it("the box keeps the first four characters of its id, and the person keeps theirs and stays signed in", async () => {
  const practice = await practiceInUse();
  const live = await (await practice.prepare()).finish();
  expect(live.nodeId.slice(0, 4)).toBe(practice.cfg.nodeId.slice(0, 4));
  await inLive(live, (db) => {
    const person = (from: Database) =>
      rowsIn(from, "persons").find(({ id }) => id === practice.administrator)!;
    expect(person(db).display_name).toBe(person(source.db).display_name);
    expect(rowsIn(db, "dashboard_sessions").map(({ id }) => id)).toEqual([SESSIONS.ann]);
  });
});

it("a price changed during the wait is in live; a sale made during the wait is in practice only", async () => {
  const practice = await practiceInUse({
    wait: async (ms) => {
      clock.advance(ms);
      await source.db.update(products).set({ unitPrice: 250 });
      await sell(source.db, "preproduction");
    },
  });
  const flan = { name: "Flan", categoryId: null, pricingUnit: "each", unitPrice: "2.00" } as const;
  await withTransaction(source.db, (tx) => createProduct(tx, flan));
  const before = await count(source.db, "sales");
  const live = await (await practice.prepare()).finish();
  expect(await count(source.db, "sales")).toBe(before + 1);
  await inLive(live, async (db) => {
    expect(rowsIn(db, "products").map(({ unit_price }) => unit_price)).toEqual([250]);
    expect(await count(db, "sales")).toBe(0);
  });
});

it("just after midnight at the venue, an absence that ended the day before stays behind", async () => {
  clock = createHourTestClock(Date.parse("2027-06-30T22:30:00Z"));
  const practice = await practiceInUse();
  const personId = practice.administrator;
  const away = { personId, kind: "holiday", startsOn: "2027-06-01" } as const;
  const ends = ["2027-06-30", "2027-07-01"];
  await source.db.insert(absences).values(ends.map((endsOn) => ({ ...away, endsOn })));
  const live = await (await practice.prepare()).finish();
  await inLive(live, (db) =>
    expect(rowsIn(db, "absences").map(({ ends_on }) => ends_on)).toEqual(["2027-07-01"]),
  );
});

it("the disk host is asked for exactly one slot to be added, and for none to be removed", async () => {
  const slots: unknown[] = [];
  const practice = await practiceInUse({
    writeDiskMasterKey: async (boxId, _key, retire, current) => {
      slots.push({ boxId, retire, current });
    },
  });
  const live = await (await practice.prepare()).finish();
  // Practice's key beside live's box id could make the host remove practice's slot, once it holds two.
  expect(slots).toEqual([{ boxId: live.nodeId, retire: false, current: "fresh-setup" }]);
});

/** `practiceInUse` with a master key, its disk key file and a `backup.env` for it, changed by
 * `held`. `slots` is what the disk host is asked to add from the disk key file. */
async function practiceWithKey(
  held: Partial<BackupKeyRecord> = {},
  over: Partial<LiveBuildDeps> = {},
) {
  const slots: unknown[] = [];
  const practice = await practiceInUse({
    writeDiskMasterSlot: async ({ boxId, masterKeyId, retire, currentMasterKeyId }) => {
      if (!retire) slots.push({ boxId, masterKeyId, current: currentMasterKeyId });
    },
    ...over,
  });
  const bytes = makeMasterKey();
  const keyId = diskKeyId(bytes);
  const stateDir = join(root, "state");
  await mintMasterKey(source.db, { bytes });
  await saveDiskRoot(stateDir, bytes);
  await writeBackupKey(stateDir, {
    ...{ key: backupKey(bytes, 1).toString("base64url"), keyNumber: 1 },
    ...{ masterKeyId: keyId, masterKeyDay: "2026-12-20", ...held },
  });
  return { ...practice, keyId, slots };
}

it("with practice's master key, the disk host is asked to add one slot, as a fresh setup asks", async () => {
  const practice = await practiceWithKey();
  const live = await (await practice.prepare()).finish();
  expect(practice.slots).toEqual([
    { boxId: live.nodeId, masterKeyId: practice.keyId, current: "fresh-setup" },
  ]);
});

it.each<[string, Partial<BackupKeyRecord>]>([
  ["was not made from its current master key", { masterKeyId: "0123456789abcdef" }],
  ["is too short", { key: "short" }],
])("live gets a new master key when practice's backup key %s", async (_why, held) => {
  const practice = await practiceWithKey(held);
  const live = await (await practice.prepare()).finish();
  expect(practice.slots).toEqual([]);
  await inLive(live, async (db) => {
    const keys = await readMasterKeyPublicKeys(db);
    expect(keys).toHaveLength(1);
    expect(await readMasterKeyPublicKeys(source.db)).not.toContainEqual(keys[0]);
    const { doc } = await readSettings(db, RECOVERY_PACK_SETTINGS);
    expect(doc.pending).toBe(true);
    expect(doc).not.toHaveProperty("carriedKey");
  });
});

it.each<[string, Partial<BackupKeyRecord>]>([
  ["practice's master key", {}],
  ["a new master key", { key: "short" }],
])("live's slot for %s waits for the host to finish removing an old one", async (_key, held) => {
  const host = diskHost();
  let busy = false;
  // The real host refuses a second request while it answers one.
  const alone = async (answer: () => Promise<unknown>) => {
    if (busy) throw new AppError("box_host.busy", {});
    busy = true;
    await answer().finally(() => (busy = false));
  };
  const queue = createTurns();
  let endRemoval = () => {};
  const practice = await practiceWithKey(held, {
    writeDiskMasterKey: (...asked) => alone(() => host.writeDiskMasterKey(...asked)),
    writeDiskMasterSlot: (slot) => alone(() => host.writeDiskMasterSlot(slot)),
    turns: (body) => {
      const turn = queue(body);
      endRemoval();
      return turn;
    },
  });
  const { practiceNodeId: boxId } = practice.slotDeps;
  const kept = `${boxId}/${practice.keyId}`;
  host.slots.push(kept);
  const prepared = await practice.prepare();
  host.slots.push("old");
  const ended = new Promise<void>((resolve) => (endRemoval = resolve));
  const keep = { boxId, masterKeyId: practice.keyId, diskKey: null, currentMasterKeyId: null };
  const removal = queue(() =>
    alone(async () => {
      await ended;
      await host.writeDiskMasterSlot({ ...keep, retire: true });
    }),
  );
  const live = await prepared.finish();
  await removal;
  expect(host.slots).toEqual([kept, expect.stringMatching(`^${live.nodeId}/`)]);
});

const refused = (reason: string) => ({ code: "go_live.refused", params: { reason } });

it("a refused tax agency test ends before any wait, with the test's own answer", async () => {
  const practice = await practiceInUse();
  agency.accepts = false;
  await expect(practice.prepare()).rejects.toMatchObject({
    code: "go_live.refused",
    params: { reason: "fiscal_test", status: "rejected", rejectionCodes: [] },
  });
  expect(waits).toEqual([]);
  expect((await stat(join(root, "state/scratch"))).mode & 0o777).toBe(0o700);
  const venueDir = join(root, "state/scratch/go-live/venue");
  expect(existsSync(venueDir)).toBe(true);
  // There while anything in this process has the database open.
  expect(existsSync(join(venueDir, VENUE_HOLDER_FILE))).toBe(false);
});

it("cancelled during the wait, the run ends", async () => {
  const practice = await practiceInUse();
  const { wait, ...slotDeps } = practice.slotDeps;
  const deps = { ...slotDeps, practice: { venue: source.db, node: source.node } };
  const request = asked(practice.administrator);
  await expect(prepareLive(deps, request, AbortSignal.abort())).rejects.toThrow(/aborted/);
  expect(agency.series).toEqual([]);
  const between = new AbortController();
  const cancelAfter: typeof wait = (ms, signal) => wait!(ms, signal).finally(() => between.abort());
  const first = prepareLive({ ...deps, wait: cancelAfter }, request, between.signal);
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  // With the real wait.
  const during = new AbortController();
  const timeServiceSynchronised = () => Promise.resolve(true).finally(() => during.abort());
  const second = prepareLive({ ...deps, timeServiceSynchronised }, request, during.signal);
  await expect(second).rejects.toMatchObject({ name: "AbortError" });
});

it.each(["scratch", "scratch/go-live"])("%s is a link: refused with nothing made", async (link) => {
  const practice = await practiceInUse();
  const [path, elsewhere] = [join(root, "state", link), join(root, "elsewhere")];
  await mkdir(elsewhere);
  await mkdir(dirname(path), { recursive: true });
  await symlink(elsewhere, path);
  await expect(practice.prepare()).rejects.toMatchObject(refused("work_folder"));
  expect(await readdir(elsewhere)).toEqual([]);
  expect((await lstat(path)).isSymbolicLink()).toBe(true);
});

it("an old scratch/go-live that cannot be deleted: refused with nothing made", async () => {
  const practice = await practiceInUse();
  const old = join(root, "state", "scratch", "go-live");
  await mkdir(join(old, "kept", "inside"), { recursive: true });
  await chmod(join(old, "kept"), 0o500);
  try {
    await expect(practice.prepare()).rejects.toMatchObject(refused("work_folder"));
    expect(await readdir(old)).toEqual(["kept"]);
  } finally {
    await chmod(join(old, "kept"), 0o700);
  }
});

it("the folder starts empty and is readable by its owner only", async () => {
  const practice = await practiceInUse();
  const folder = join(root, "state", "scratch", "go-live");
  await mkdir(join(folder, "old"), { recursive: true });
  const prepared = await practice.prepare();
  await prepared.close();
  expect(prepared.folder).toBe(folder);
  expect((await stat(folder)).mode & 0o777).toBe(0o700);
  expect(await readdir(folder)).not.toContain("old");
});

it.each<[string, string, (person: string) => Promise<unknown>]>([
  [
    "with no email",
    "person_no_email",
    async () => source.db.update(persons).set({ email: null, emailFolded: null }),
  ],
  [
    "who is suspended",
    "person_not_allowed",
    async () => source.db.update(persons).set({ status: "suspended" }),
  ],
  [
    "who is no longer an administrator",
    "person_not_allowed",
    async (person) => source.db.delete(personRoles).where(eq(personRoles.personId, person)),
  ],
])("a person %s is refused", async (_name, reason, change) => {
  const practice = await practiceInUse();
  await change(practice.administrator);
  await expect(practice.prepare()).rejects.toMatchObject(refused(reason));
  expect(waits).toEqual([]);
});

it("a person who is not there is refused", async () => {
  const practice = await practiceInUse();
  await expect(practice.prepare({ personId: randomUUID() })).rejects.toMatchObject(
    refused("person_not_allowed"),
  );
});

const UNTYPED = { email: undefined };
const ofVenue = (over: Partial<GoLiveRequest["venue"]>) => ({
  venue: { ...pageVenue(practiceRequest()), ...over },
});

async function saveCertificate(notAfter?: Date) {
  const issued = { organizationIdentifier: "VATES-B12345674", notAfter };
  const { pfx, passphrase, fingerprint } = makeAuthority().issue(issued);
  const value = { pfxBase64: pfx.toString("base64"), passphrase, certKind: "representante" };
  const saved = { purpose: "fiscal.aeat", value, personId: null } as const;
  await withTransaction(source.db, (tx) => putCredential(tx, ring, saved));
  return { value, fingerprint };
}
const saveMail = (mail: { url: string; from: string }) =>
  withTransaction(source.db, (tx) => saveSmtpSettings(tx, ring, mail, null));

/** `practiceInUse` with a real certificate for its tax ID and a mail login. */
async function practiceWithLogins(change?: () => Promise<unknown>, notAfter?: Date) {
  const practice = await practiceInUse(change && duringWait(change));
  await saveMail(parseEmailSettings(EMAIL));
  return { ...practice, ...(await saveCertificate(notAfter)) };
}

it("with the same tax ID nothing is asked again: live opens practice's certificate and records its installation", async () => {
  const corrected = parseEmailSettings({ ...EMAIL, server: "new.example.test" });
  const practice = await practiceWithLogins(() => saveMail(corrected));
  const prepared = await practice.prepare({ ...UNTYPED, ...ofVenue({ taxId: " b12345674 " }) });
  const live = await prepared.finish();
  await inLive(live, async (db) => {
    const purpose = "fiscal.aeat";
    const held = await withTransaction(db, (tx) => tryGetCredential(tx, ring, { purpose }));
    const mail = await withTransaction(db, (tx) => readSavedSmtp(tx, ring));
    expect(held!.pfxBase64 === practice.value.pfxBase64).toBe(true);
    expect(mail!.url === corrected.url && mail!.from === corrected.from).toBe(true);
    const installed = rowsIn(db, "verifactu_certificates");
    expect(installed.map((row) => [row.node_id, row.source, row.fingerprint])).toEqual([
      [live.nodeId, "setup", practice.fingerprint],
    ]);
  });
});

it("a certificate replaced in practice during the wait is refused: the test was made with the other", async () => {
  const practice = await practiceWithLogins(() => saveCertificate());
  const prepared = await practice.prepare(UNTYPED);
  await expect(prepared.finish()).rejects.toMatchObject({ code: "setup.fiscal_test_required" });
  await prepared.close();
});

it("with another tax ID practice's certificate is never opened", async () => {
  const practice = await practiceWithLogins();
  await source.db
    .update(venueCredentials)
    .set({ ciphertext: new Uint8Array(32) })
    .where(eq(venueCredentials.purpose, "fiscal.aeat"));
  await expect(practice.prepare(UNTYPED)).rejects.toMatchObject({
    code: "credentials.decrypt_failed",
  });
  const other = { ...UNTYPED, ...ofVenue({ taxId: "89890001K" }) };
  await expect(practice.prepare(other)).rejects.toMatchObject({
    code: "setup.provisioning_secret_required",
  });
});

it("an expired certificate in practice is refused as setup refuses it", async () => {
  const practice = await practiceWithLogins(undefined, new Date("2026-10-16T12:00:00Z"));
  await expect(practice.prepare(UNTYPED)).rejects.toMatchObject({
    code: "setup.certificate_refused",
    params: { reason: "expired" },
  });
  expect(waits).toEqual([]);
});

it("a certificate in practice that is not valid yet is refused before any wait", async () => {
  const practice = await practiceInUse();
  const { pfx, passphrase } = makeAuthority().issue({
    organizationIdentifier: "VATES-B12345674",
    notBefore: new Date("2099-01-01T00:00:00Z"),
    notAfter: new Date("2100-01-01T00:00:00Z"),
  });
  await saveSynthetic(source.db, ring, { pfxBase64: pfx.toString("base64"), passphrase });
  await expect(practice.prepare()).rejects.toMatchObject({
    code: "setup.certificate_refused",
    params: { reason: "not_yet_valid" },
  });
  expect(waits).toEqual([]);
});

const NOT_ACCEPTED = "fiscal.certificate_not_accepted";
/** Practice with an installed certificate, which the tax agency's test answers with `code`. */
async function certificateTested(code: string) {
  const { certificate, provisioningSecret } = ALL_MODULES.find(
    ({ name }) => name === "fiscal-verifactu",
  )!.fiscal!;
  const practice = await practiceInUse({ certificate });
  const { nodeId } = practice.cfg;
  const install = async () => {
    const { value, fingerprint } = await saveCertificate();
    await provisioningSecret!.seal({ db: source.db, ring, nodeId }, value);
    return fingerprint;
  };
  await install();
  agency.accepts = false;
  agency.code = code;
  const card = async () => {
    const { db } = source;
    const seat = { db, ring, nodeId, authorize: async () => {}, nameOf: async () => null };
    return (await certificate!.read(seat, new Date(clock.wall()))).installed;
  };
  return { ...practice, install, card };
}

it("the tax agency does not accept practice's certificate: its card says since when", async () => {
  const practice = await certificateTested(NOT_ACCEPTED);
  await expect(practice.prepare()).rejects.toMatchObject({
    params: { reason: "fiscal_test", rejectionCodes: [NOT_ACCEPTED] },
  });
  const notAcceptedAt = new Date(clock.wall()).toISOString();
  expect(await practice.card()).toMatchObject({ notAcceptedAt });
  agency.code = "1161";
  await expect(practice.prepare()).rejects.toThrow();
  expect(await practice.card()).not.toHaveProperty("notAcceptedAt");
  agency.code = NOT_ACCEPTED;
  await expect(practice.prepare()).rejects.toThrow();
  expect(await practice.card()).toMatchObject({ notAcceptedAt });
  agency.accepts = true;
  await (await practice.prepare()).close();
  expect(await practice.card()).not.toHaveProperty("notAcceptedAt");
});

it.each<[string, string, ((install: () => Promise<string>) => Promise<unknown>)?]>([
  ["the answer is another code", "4112"],
  ["the tax agency does not answer", NOT_ACCEPTED, () => Promise.reject(new Error())],
  ["another is installed during the test", NOT_ACCEPTED, (install) => install()],
])("the installed certificate is not marked when %s", async (_when, code, during) => {
  const practice = await certificateTested(code);
  let replaced: string | undefined;
  agency.during = async () => (replaced = (await during?.(practice.install)) as string);
  await expect(practice.prepare()).rejects.toMatchObject({
    params: { reason: "fiscal_test" },
  });
  const [newest] = rowsIn(source.db, "verifactu_certificates").slice(-1);
  if (replaced !== undefined) expect(newest!.fingerprint).toBe(replaced);
  expect(await practice.card()).not.toHaveProperty("notAcceptedAt");
});

it("refuses a missing certificate before any wait", async () => {
  const practice = await practiceWithLogins();
  await source.db.delete(venueCredentials).where(eq(venueCredentials.purpose, "fiscal.aeat"));
  await expect(practice.prepare(UNTYPED)).rejects.toMatchObject({
    code: "setup.provisioning_secret_required",
  });
  expect(waits).toEqual([]);
});

it("finishes Go live without a typed or saved mail server", async () => {
  const practice = await practiceWithLogins();
  await source.db.delete(venueCredentials).where(eq(venueCredentials.purpose, "email.smtp"));
  const live = await (await practice.prepare(UNTYPED)).finish();
  await inLive(live, async (db) => {
    expect(await withTransaction(db, (tx) => readSavedSmtp(tx, ring))).toBeNull();
  });
});

it("refuses partial mail settings before waiting even with a saved login", async () => {
  const practice = await practiceWithLogins();
  await expect(practice.prepare({ email: { ...EMAIL, password: "" } })).rejects.toMatchObject({
    code: "email.settings_invalid",
  });
  expect(waits).toEqual([]);
});

it("a tax agency test that does not apply does not end the run", async () => {
  const practice = await practiceInUse();
  const london = { country: "GB", fiscalTerritory: "GB-vat", timeZone: "Europe/London" };
  const prepared = await practice.prepare(ofVenue(london));
  await prepared.close();
  expect(prepared.nodeId).toMatch(/^[0-9a-f-]{36}$/);
});

const unconvertible = { code: "setup.import_hours", params: { date: "2035-12-31" } };

it("hours that cannot be converted are refused before any wait", async () => {
  const practice = await practiceInUse();
  await nightHours(source.db, "2035-12-31");
  const request = ofVenue({ dayCutover: "03:00" });
  await expect(practice.prepare(request)).rejects.toMatchObject(unconvertible);
  expect(waits).toEqual([]);
});

it("hours changed during the wait so that they cannot be converted are refused in the copy", async () => {
  const practice = await practiceInUse(duringWait(() => nightHours(source.db, "2035-12-31")));
  const prepared = await practice.prepare(ofVenue({ dayCutover: "03:00" }));
  await expect(prepared.finish()).rejects.toMatchObject(unconvertible);
  await prepared.close();
});

it("a live restaurant that fails a check is not handed over", async () => {
  const practice = await practiceInUse();
  const prepared = await practice.prepare();
  agency.saves = false;
  const refusal = { code: "go_live.check_failed", params: { check: "certificate" } };
  await expect(prepared.finish()).rejects.toMatchObject(refusal);
  await prepared.close();
});

const nameIn = async (folder: string) =>
  /"installationIdentity":"(\w+)"/.exec(
    await readFile(join(folder, "flows/setup/record.json"), "utf8"),
  )![1];

it("two boxes for one tax number: the second's page is opened just after the first has its name; the names differ", async () => {
  const { administrator } = await practiceInUse();
  /** A box whose page was opened ten minutes ago, and perhaps again now. */
  const box = async (at: number, name: string, openedAgain = false) => {
    clock = createHourTestClock(at - 600_000);
    const deps = await liveDeps({ venue: source.db, node: source.node }, join(root, name));
    deps.nameWait.restart();
    clock.advance(600_000);
    if (openedAgain) deps.nameWait.restart();
    const prepared = await prepareLive(deps, asked(administrator), signal);
    await prepared.close();
    return nameIn(prepared.folder);
  };
  const first = await box(clock.wall(), "first");
  expect(await box(clock.wall(), "second", true)).not.toBe(first);
});

it.each([
  ["at once: it does not wait", false],
  ["with the page asked again: it waits and takes another name", true],
])("a failed run is tried again %s, under another test invoice number", async (_, openedAgain) => {
  const practice = await practiceInUse();
  practice.slotDeps.nameWait.restart();
  clock.advance(600_000);
  const failed = await practice.prepare();
  const first = await nameIn(failed.folder);
  agency.saves = false;
  await expect(failed.finish()).rejects.toMatchObject({ code: "go_live.check_failed" });
  await failed.close();
  await practice.discard();
  agency.saves = true;
  waits = [];
  if (openedAgain) practice.slotDeps.nameWait.restart();
  const again = await practice.prepare();
  await again.close();
  if (openedAgain) {
    expect(waits).not.toEqual([]);
    expect(await nameIn(again.folder)).not.toBe(first);
  } else expect(waits).toEqual([]);
  expect(agency.series).toHaveLength(2);
  // The part before the dash: what follows it names the minute, which may have turned.
  const [test, next] = agency.series.map((code) => code.split("-")[0]);
  expect(next).not.toBe(test);
});

it("after a discard the host has practice's slot only", async () => {
  const host = diskHost();
  const practice = await practiceInUse(host);
  const kept = await confirmMasterKey(practice.slotDeps, host);
  const live = await (await practice.prepare()).finish();
  expect(host.slots).toEqual([kept, expect.stringContaining(live.nodeId)]);
  await practice.discard();
  expect(host.slots).toEqual([kept]);
  expect(existsSync(live.folder)).toBe(false);
});

it("a new master key being confirmed while a new try removes a leftover slot keeps its slot", async () => {
  const host = diskHost("leftover");
  const practice = await practiceInUse(host);
  await confirmMasterKey(practice.slotDeps, host);
  let trying: ReturnType<typeof practice.prepare>;
  const kept = await confirmMasterKey(practice.slotDeps, host, async () => {
    trying = practice.prepare();
    // Long enough for a clean-up that takes no turn to name the old key.
    await sleep(100);
  });
  await (await trying!).close();
  expect(host.slots).toEqual([kept]);
});

it("the host does not answer: a new try is refused and nothing is made", async () => {
  const writeDiskMasterSlot = () => Promise.reject(new AppError("box_host.busy", {}));
  const practice = await practiceInUse({ writeDiskMasterSlot });
  await confirmMasterKey(practice.slotDeps, diskHost());
  await expect(practice.prepare()).rejects.toMatchObject({ code: "box_host.busy" });
  expect(existsSync(join(root, "state"))).toBe(false);
});

it("nothing of practice's Cloud connection is in live's files", async () => {
  const practice = await practiceInUse();
  const { cloudVenueId, streamId, preparation } = (await readVenueSettings(source.db)).doc;
  const { venueId, installationId, origin } = preparation!;
  const connection = { privateKey: "practice cloud key", requestId: randomUUID(), code: "pair me" };
  const waiting = randomUUID();
  const state = join(root, "state");
  await mkdir(join(state, "cloud/snapshots"), { recursive: true });
  await writeFile(join(state, "cloud/connection.json"), JSON.stringify(connection));
  await writeFile(join(state, "cloud/snapshots/waiting"), waiting);
  const [main] = source.db.all<{ file: string }>(sql`pragma database_list`);
  await cp(dirname(main!.file), join(state, "venue"), { recursive: true });
  const words = [cloudVenueId!, streamId!, venueId, installationId, origin, waiting];
  words.push(...Object.values(connection));
  const foundIn = async (folder: string) => {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile());
    const read = files.map(({ parentPath, name }) => readFile(join(parentPath, name), "latin1"));
    const texts = await Promise.all(read);
    return words.filter((word) => texts.some((text) => text.includes(word)));
  };
  expect(await foundIn(state)).toEqual(words);
  const live = await (await practice.prepare()).finish();
  expect(await foundIn(live.folder)).toEqual([]);
});

it("keeps the signed Live request beside the restaurant that will complete it", async () => {
  const practice = await practiceInUse();
  const prepared = await practice.prepare();
  const cloud = await connectedStart(prepared.nodeId, practice.administrator);
  const request = { ...(await cloud.start()), origin: "https://cloud.example.test" };
  const live = await prepared.finish(request);
  const saved = await inLive(live, async (db) => (await readVenueSettings(db)).doc.preparation);
  expect(saved).toMatchObject({
    nodeId: live.nodeId,
    installationId: cloud.registration.installationId,
    venueId: cloud.registration.venueId,
    origin: request.origin,
    remoteAccess: request.remoteAccessEnabled,
  });
  const file = join(live.folder, "cloud/connection.json");
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual(request);
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  await cloud.unchanged();
});
