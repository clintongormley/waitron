import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { putCredential, writePairLinkTx } from "@waitron/credentials";
import {
  billPayments,
  CORE_MIGRATIONS,
  dayCutoverChanges,
  invoiceSeries,
  nodes,
  refunds,
  saveSettings,
  saveVenueFields,
  taxpayer,
  tenders,
  withNodeTransaction,
  withTransaction,
  writeNodeMembership,
  type Database,
} from "@waitron/db";
import { seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { verifactuIdentities } from "@waitron/fiscal-verifactu";
import type { MembershipNode } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { box, recordHandoverRestrictionTx } from "@waitron/node-db";
import {
  payments,
  PAYMENTS_SETTINGS,
  readPaymentsSettings,
  type CardProviderContribution,
  type cardReaders,
} from "@waitron/payments";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { markJoined } from "./box-tls-install.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection, type CloudConnectionStatus } from "./cloud-client.js";
import {
  assertDetailsUnchanged,
  assertMayGoLive,
  moneyOpen,
  readDetails,
  stripeOn,
  type GoLiveRefusalDeps,
} from "./go-live-refusals.js";
import { writeModuleConfig } from "./module-config.js";
import type { PaymentsApiDeps } from "./payments-api-deps.js";
import { mountPaymentsReaderCheckRoutes } from "./payments-reader-check-routes.js";
import { pausedParts } from "./safe-mode.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { freshFiscalIds, insertFiscalSale } from "./testing/fiscal-fixtures.js";
import { ring } from "./testing/full-practice.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { practiceVenue } from "./testing/practice-export.js";
import { confineTo } from "./testing/session-holding.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const withoutPayments = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const other = randomUUID();
const connection = (over: Partial<CloudConnectionStatus>) => ({
  status: async () => ({ state: "not_connected", code: "", ...over }) as CloudConnectionStatus,
});
const freeSpace = (bytes: number) => async () => ({ bavail: bytes, frsize: 1 });
let root: string;
let nodeId: string;
let person: string;
let deps: GoLiveRefusalDeps;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "go-live-refusals-")));
});
afterEach(() => rm(root, { recursive: true, force: true }));

/** A Preparation box that sells alone, whose second box was removed and is still on its list. */
async function preparationBox({ role = true, list = true } = {}) {
  person = (await practiceVenue(suite)).administrator;
  nodeId = (await suite.db.select({ id: nodes.id }).from(nodes))[0]!.id;
  if (role)
    await suite.node
      .insert(box)
      .values({ nodeId, mode: "primary", singletonRole: "primary", roleChangedAt: new Date() });
  if (list) await chart(1, "evicted");
  const venueDir = join(root, "venue");
  await mkdir(venueDir);
  await writeFile(join(venueDir, "venue.db"), "x".repeat(1000));
  await writeFile(join(venueDir, "venue.db-wal"), "x".repeat(500));
  deps = {
    practice: { venue: suite.db, node: suite.node },
    practiceNodeId: nodeId,
    // An empty value is unset.
    baseEnv: { WAITRON_NODE_ID: "" },
    config: { stateDir: root, venueDir, devMode: false, onboardingIntent: "prepare" },
    timeServiceSynchronised: async () => true,
    cloud: connection({}),
    now: () => new Date(),
    release: { bundled: true, version: "1.2.3" },
    statfs: freeSpace(START_FREE_SPACE_FLOOR + 1500),
    leftovers: async () => ({ bytes: 700 }),
  };
}
const chart = (term: number, second: MembershipNode["standing"]) =>
  writeNodeMembership(
    suite.db,
    signedMembershipDoc(term, {
      signerNodeId: nodeId,
      nodes: [
        { nodeId, contactUrl: "https://box.test", standing: "serving-primary" },
        { nodeId: other, contactUrl: "https://spare.test", standing: second },
      ],
    }),
  );
async function file(name: string) {
  await mkdir(dirname(join(root, name)), { recursive: true });
  await writeFile(join(root, name), "{}");
}
const outcome = (asked: Promise<unknown>) =>
  asked.then(
    () => "may go live",
    ({ code, params }) => (code === "go_live.refused" ? params.reason : code),
  );
/** What the refusal says beside its reason, or undefined when there is none. */
const said = (asked: Promise<unknown>) =>
  asked.then(
    () => undefined,
    ({ params: { reason, ...details } }) => [reason, details],
  );
const answer = (over: Partial<GoLiveRefusalDeps> = {}) =>
  outcome(assertMayGoLive({ ...deps, ...over }, person));
it("refuses somebody who may manage the boxes but is no Administrator", async () => {
  await preparationBox();
  await confineTo(suite.db, person, ["node.manage"]);
  expect(await said(assertMayGoLive(deps, person))).toEqual([
    "person_not_allowed",
    { person: "Alice" },
  ]);
  expect(await said(assertMayGoLive(deps, other))).toEqual([
    "person_not_allowed",
    { person: null },
  ]);
});

const configured = (over: Partial<GoLiveRefusalDeps["config"]>) => ({
  config: { ...deps.config, ...over },
});

it("a box whose second box was removed properly may go live", async () => {
  await preparationBox();
  expect(await answer()).toBe("may go live");
});

const twoDisks = {
  ...fs,
  rename: async (from: string, to: string) => {
    if (from.startsWith(join(root, "venue"))) throw Object.assign(new Error(), { code: "EXDEV" });
    await fs.rename(from, to);
  },
};
const unreleased = { release: { bundled: true, version: null } } as const;
const fixed = { WAITRON_ENV: "preproduction" };
const full = { statfs: freeSpace(START_FREE_SPACE_FLOOR + 1499) };
const unsynchronised = { timeServiceSynchronised: async () => false };
const paired = { state: "complete" } as const;
const installation = { state: "revoked" } as CloudConnectionStatus["installation"];
it.each<[string, string, () => Partial<GoLiveRefusalDeps>]>([
  ["a Demo box", "not_preparation", () => configured({ onboardingIntent: "demo" })],
  ["a live box", "not_preparation", () => configured({ onboardingIntent: "live" })],
  ["a development box", "not_preparation", () => configured({ devMode: true })],
  ["a build without a release number", "server.unreleased_build", () => unreleased],
  ["a host that sets the environment", "environment_fixed", () => ({ baseEnv: fixed })],
  ["a time service not synchronised", "time_not_synchronised", () => unsynchronised],
  ["a Cloud connection", "cloud.registration_conflict", () => ({ cloud: connection(paired) })],
  [
    "waiting for the first Cloud lease",
    "cloud.unavailable",
    () => ({
      cloud: connection({ ...paired, installation: { ...installation!, state: "pending" } }),
    }),
  ],
  [
    "a Cloud outage",
    "cloud.unavailable",
    () => ({
      cloud: connection({ ...paired, installation: { ...installation!, state: "unavailable" } }),
    }),
  ],
  [
    "a Cloud connection that ended",
    "may go live",
    () => ({ cloud: connection({ ...paired, installation }) }),
  ],
  [
    "an expired Cloud demo",
    "cloud.registration_conflict",
    () => ({ cloud: connection({ ...paired, demo: true, installation }) }),
  ],
  ["one byte short of room", "space_low", () => full],
  ["the venue folder on another disk", "venue_folder", () => ({ moveIo: twoDisks })],
])("%s: %s", async (_, expected, over) => {
  await preparationBox();
  expect(await answer(over())).toBe(expected);
});

it.each([
  [700, async () => ({ bytes: 700 })],
  [null, () => Promise.reject(new Error("unreadable"))],
])("too little room says that %s bytes can be freed", async (freeable, leftovers) => {
  await preparationBox();
  const short = assertMayGoLive({ ...deps, ...full, leftovers }, person);
  expect(await said(short)).toEqual(["space_low", { freeable }]);
});

it("refuses an active production registration on a practice box", async () => {
  await preparationBox();
  const f = await installationFixture(undefined, { environment: "production" });
  onTestFinished(() => f.close());
  await f.client.refresh();
  expect((await f.client.status()).installation?.state).toBe("active");
  expect(await answer({ cloud: f.client })).toBe("cloud.registration_conflict");
});

it("refuses a connection by code until it is finished", async () => {
  await preparationBox();
  const f = await installationFixture(undefined, { unpaired: true });
  onTestFinished(() => f.close());
  await f.client.start();
  expect((await f.client.status()).state).toBe("awaiting_cloud");
  expect(await answer({ cloud: f.client })).toBe("cloud_unfinished");
  f.approve();
  expect((await f.client.check()).state).toBe("awaiting_local");
  expect(await answer({ cloud: f.client })).toBe("cloud_unfinished");
});

it("Go live rechecks an old stop without restoring access, and remembers a replacement", async () => {
  await preparationBox();
  const f = await installationFixture(undefined, { startupRenewal: true });
  try {
    f.revoke();
    await f.client.refresh();
    const before = f.requests.length;
    f.offline();
    expect(await answer({ cloud: f.client })).toBe("cloud.unavailable");
    expect((await f.client.status()).installation?.state).toBe("revoked");
    f.online();
    expect(await answer({ cloud: f.client })).toBe("may go live");
    const stopped = await f.client.status();
    expect(stopped.installation?.state).toBe("revoked");
    expect(stopped.installation).not.toHaveProperty("wentLive");
    f.replaceByLiveBox();
    expect(await answer({ cloud: f.client })).toBe("live_on_another_box");
    f.offline();
    const restarted = createCloudConnection(f.options);
    expect(await answer({ cloud: restarted })).toBe("live_on_another_box");
    expect((await restarted.status()).installation).toMatchObject({
      state: "revoked",
      wentLive: true,
    });
    expect(f.requests.slice(before).map((request) => request[2])).toEqual([
      "renew",
      "renew",
      "renew",
    ]);
  } finally {
    await f.close();
  }
});

it("Go live refuses an unexpected lease for a stopped connection and keeps it stopped", async () => {
  await preparationBox();
  const f = await installationFixture(undefined, { startupRenewal: true });
  try {
    f.revoke();
    await f.client.refresh();
    f.acceptAgain();
    expect(await answer({ cloud: f.client })).toBe("cloud.unavailable");
    expect((await f.client.status()).installation?.state).toBe("revoked");
  } finally {
    await f.close();
  }
});

const onNode = (write: Parameters<typeof withNodeTransaction<unknown>>[1]) =>
  withNodeTransaction(suite.node, write);
const restriction = { operationId: null, kind: "superseded", membershipTerm: 1 } as const;
const pair = {
  role: "streams",
  state: "pending",
  ...{ peerNodeId: other, peerPublicKey: "pub" },
  ...{ storeUrl: "https://spare.test:7443", venueId: "venue" },
  ...{ accessKeyId: "spare-access-key", secretAccessKey: "spare-secret-key" },
} as const;
it.each<[string, string, () => Promise<unknown>]>([
  ["a newer box replaced", "another_box", () => file("replaced.json")],
  ["that handed over", "another_box", () => writeRelinquishmentMark(root, nodeId)],
  [
    "under a handover's restriction",
    "another_box",
    () =>
      onNode((tx) =>
        recordHandoverRestrictionTx(tx, { ...restriction, nodeId, successorNodeId: other }),
      ),
  ],
  ["with a pair", "another_box", () => onNode((tx) => writePairLinkTx(tx, ring, nodeId, pair))],
  ["with another box on its list", "another_box", () => chart(2, "serving-secondary")],
  ["with an unfinished reset", "change_unfinished", () => file("reset-request.json")],
])("refuses a box %s (%s)", async (_, reason, arrange) => {
  await preparationBox({ role: false });
  await arrange();
  expect(await answer()).toBe(reason);
});
it("refuses a box with a pair that is stored as the main one", async () => {
  await preparationBox();
  await onNode((tx) => writePairLinkTx(tx, ring, nodeId, pair));
  expect(await answer()).toBe("another_box");
});
it("refuses a box that is not the main one", async () => {
  await preparationBox();
  await suite.node.update(box).set({ singletonRole: "secondary" });
  expect(await answer()).toBe("another_box");
});
it.each([
  { list: true, role: true, joined: true, expected: "may go live" },
  { list: true, role: false, joined: true, expected: "another_box" },
  { list: false, role: true, joined: true, expected: "another_box" },
  { list: false, role: true, joined: false, expected: "may go live" },
  { list: false, role: false, joined: false, expected: "may go live" },
])("list $list, role $role, joined another box $joined: $expected", async (given) => {
  await preparationBox(given);
  if (given.joined) await markJoined(root, other);
  expect(await answer()).toBe(given.expected);
});

it("refuses while a new start of the business day is waiting, and not once it has begun", async () => {
  await preparationBox();
  const change = { effectiveBusinessDay: "2027-02-01", dayCutover: "05:00:00" };
  await suite.db.insert(dayCutoverChanges).values(change);
  const at = (day: string) => answer({ now: () => new Date(`${day}T12:00:00Z`) });
  expect(await at("2027-01-31")).toBe("business_day_waiting");
  expect(await at("2027-02-01")).toBe("may go live");
});

const operator = (requestedBy: string) => ({ requestedBy, source: "operator_script" }) as const;
async function billPayment(
  db: Database,
  by: string,
  state: "pending" | "received",
  order: Parameters<typeof seedWorkingOrder>[1] = {},
) {
  const [row] = await db
    .insert(billPayments)
    .values({
      ...{ workingOrderId: (await seedWorkingOrder(db, order)).id, submissionId: randomUUID() },
      ...{ fingerprint: "f", kind: "contribution", method: "card", applied: 1000, tip: 200, state },
      ...{ ...operator(by), receivedAt: state === "received" ? "2026-12-20" : null },
    })
    .returning();
  return row!;
}
async function payment(
  provider: string,
  state: "attempting" | "initiated",
  withBill = true,
  paymentRef = "1",
) {
  const bill = withBill ? await billPayment(suite.db, person, "pending") : undefined;
  await suite.db.insert(payments).values({
    ...{ workingOrderId: bill?.workingOrderId ?? (await seedWorkingOrder(suite.db)).id, state },
    ...{ provider, paymentRef, source: "operator_script", amount: 1300 },
    billPaymentId: bill?.id,
  });
}
const refund = async (provider: string) =>
  suite.db.insert(refunds).values({
    ...{ billPaymentId: (await billPayment(suite.db, person, "received")).id, nodeId },
    ...{ submissionId: randomUUID(), fingerprint: "f", appliedAmount: 1000, reason: "Cold" },
    tipAmount: 50,
    ...{ ...operator(person), authorizedBy: person, method: "card", state: "pending" },
    ...{ provider, providerPaymentRef: "1" },
  });
/** A pending refund of a receipt, whose order has a name. */
async function receiptRefund() {
  const [series] = await suite.db.select().from(invoiceSeries);
  const [sif] = await suite.db.select().from(verifactuIdentities);
  const ids = freshFiscalIds({ nodeId, seriesId: series!.id, sifId: sif!.id });
  const { saleId } = ids;
  await insertFiscalSale(suite.db, ids, (await seedWorkingOrder(suite.db, TERRACE)).id);
  const paid = { saleId, method: "card", amount: 1000, settledAt: "2026-12-20" } as const;
  const [tender] = await suite.db.insert(tenders).values(paid).returning();
  await suite.db.insert(refunds).values({
    ...{ saleId, tenderId: tender!.id, nodeId, submissionId: randomUUID(), fingerprint: "f" },
    ...{ appliedAmount: 1000, reason: "Cold", ...operator(person), authorizedBy: person },
    ...{ method: "card", state: "pending", provider: "sumup", providerPaymentRef: "2" },
  });
}
const TERRACE = { label: "Terrace 4" };
const one = (kind: string, amount: string, place: string | number) => ({
  ...{ kind, count: 1, amount, place },
});
it.each<[string, object | undefined, () => Promise<unknown>]>([
  ["a payment and its bill", one("payment", "13.00", 1), () => payment("sumup", "attempting")],
  [
    "a real one of a whole order",
    one("payment", "13.00", 1),
    () => payment("sumup", "attempting", false),
  ],
  ["an initiated payment", one("payment", "13.00", 1), () => payment("stripe", "initiated", false)],
  [
    "a bill payment at a table",
    one("payment", "12.00", "Terrace 4"),
    () => billPayment(suite.db, person, "pending", TERRACE),
  ],
  [
    "two payments",
    { kind: "payment", count: 2 },
    async () => {
      await payment("sumup", "attempting");
      await payment("sumup", "attempting", false, "2");
    },
  ],
  ["a pending real refund", one("refund", "10.50", 1), () => refund("sumup")],
  ["a pending refund of a receipt", one("refund", "10.00", "Terrace 4"), receiptRefund],
  [
    "a payment and two refunds",
    one("payment", "13.00", 3),
    async () => {
      await refund("sumup");
      await receiptRefund();
      await payment("sumup", "attempting");
    },
  ],
  [
    "a bill payment alone, beside a simulated one",
    one("payment", "12.00", 2),
    async () => {
      await payment("simulator", "attempting");
      await billPayment(suite.db, person, "pending");
    },
  ],
  ["a simulated payment left open", undefined, () => payment("simulator", "attempting")],
  ["a pending simulated refund", undefined, () => refund("simulator")],
])("with %s: %o", async (_, expected, arrange) => {
  await preparationBox();
  await arrange();
  const refusal = expected && ["money_open", expected];
  expect(await said(assertMayGoLive(deps, person))).toEqual(refusal);
});
it("with no payments table, a pending bill payment still counts", async () => {
  const { db } = withoutPayments;
  expect(await moneyOpen(db)).toBeNull();
  await billPayment(db, await seedPerson(db), "pending");
  expect(await moneyOpen(db)).toEqual(one("payment", "12.00", 1));
});

const switchBookings = (on: boolean) =>
  writeModuleConfig(suite.db, { overrides: new Map([["bookings", on]]) }, null);
it.each(["payments", "bookings", "orders", "cloud"] as const)(
  "refuses while safe mode holds %s off",
  async (part) => {
    await preparationBox();
    expect(await answer({ paused: pausedParts([part], root, suite.db).read })).toBe("safe_mode");
  },
);
it("may go live once the only part safe mode held off is switched off in Modules", async () => {
  await preparationBox();
  const paused = pausedParts(["bookings"], root, suite.db).read;
  expect(await answer({ paused })).toBe("safe_mode");
  await switchBookings(false);
  expect(await answer({ paused })).toBe("may go live");
});
const inVenue = (fields: Parameters<typeof saveVenueFields>[1]) =>
  withTransaction(suite.db, (tx) => saveVenueFields(tx, fields, null));
const newDayStart = { effectiveBusinessDay: "2026-12-01", dayCutover: "05:00:00" };
const legalName = "Casa Nueva SL";
const newTaxpayer = (over: Partial<typeof taxpayer.$inferInsert>) =>
  suite.db.update(taxpayer).set(over);
const moved = {
  ...{ addressLine1: "Calle Menor 2", addressLine2: "Bajo", postalCode: "41001" },
  ...{ city: "Sevilla", province: "Sevilla" },
};
it.each<[string, string | null | undefined, () => PromiseLike<unknown>]>([
  ["nothing", undefined, async () => {}],
  ["the legal name", "legal_name", () => newTaxpayer({ legalName })],
  ["the address", "address", () => inVenue({ addressLine1: "Calle Menor 2" })],
  ["the whole address", "address", () => inVenue(moved)],
  ["the registered address", "address", () => newTaxpayer({ taxpayerDomicile: "Calle Menor 2" })],
  ["the tax ID", "tax_id", () => newTaxpayer({ taxId: "B87654321" })],
  ["the name and the tax ID", null, () => newTaxpayer({ legalName, taxId: "B87654321" })],
  [
    "the name and a module",
    null,
    async () => {
      await newTaxpayer({ legalName });
      await switchBookings(false);
    },
  ],
  ["the start of day", null, () => suite.db.insert(dayCutoverChanges).values(newDayStart)],
  [
    "the series",
    null,
    async () => {
      const standard = eq(invoiceSeries.purpose, "standard");
      await suite.db.update(invoiceSeries).set({ retiredAt: new Date() }).where(standard);
      await suite.db.insert(invoiceSeries).values({ nodeId, code: "Z", purpose: "standard" });
    },
  ],
  ["a module, switched off", null, () => switchBookings(false)],
  ["a module, left on", undefined, () => switchBookings(true)],
])("with %s changed in practice during the wait: %s", async (_, field, change) => {
  await preparationBox();
  const before = await readDetails(deps);
  await change();
  const refusal = field === undefined ? undefined : ["details_changed", { field }];
  expect(await said(assertDetailsUnchanged(deps, before))).toEqual(refusal);
});

it("a new start of the business day saved between two reads of practice never faults the request", async () => {
  await preparationBox();
  const before = await readDetails(deps);
  const read = suite.db.withReadTransaction;
  const change = { effectiveBusinessDay: "2099-01-01", dayCutover: "05:00:00" };
  const reads = vi.spyOn(suite.db, "withReadTransaction").mockImplementationOnce(async (body) => {
    const found = await read(body);
    await suite.db.insert(dayCutoverChanges).values(change);
    return found;
  });
  onTestFinished(() => reads.mockRestore());
  expect(await readDetails(deps)).toEqual(before);
  await expect(readDetails(deps)).rejects.toMatchObject({
    code: "go_live.refused",
    params: { reason: "business_day_waiting" },
  });
});

it.each([
  { login: false, switchedOff: null, expected: false },
  { login: true, switchedOff: null, expected: true },
  { login: true, switchedOff: "Stripe", expected: false },
  { login: true, switchedOff: "payments", expected: false },
])("Stripe with login $login, switched off $switchedOff: $expected", async (given) => {
  await preparationBox();
  const value = { secretKey: "k", webhookSecret: "w", successUrl: "s", cancelUrl: "c" };
  const login = { purpose: "payments.stripe", value, personId: null } as const;
  if (given.login) await withTransaction(suite.db, (tx) => putCredential(tx, ring, login));
  if (given.switchedOff === "payments")
    await writeModuleConfig(suite.db, { overrides: new Map([["payments", false]]) }, null);
  if (given.switchedOff === "Stripe")
    await withTransaction(suite.db, async (tx) => {
      const { doc, revision } = await readPaymentsSettings(tx);
      const off = { ...doc, providers: { ...doc.providers, stripe: false } };
      const saved = { doc: off, expectedRevision: revision, personId: null };
      await saveSettings(tx, PAYMENTS_SETTINGS, saved);
    });
  expect(await stripeOn(suite.db)).toBe(given.expected);
});

/** The reader check's own routes on practice's database, with a provider the test answers for. */
function readerCheck(refund: "confirmed" | "not_confirmed") {
  let charged!: () => void;
  let refunded!: () => void;
  const charge = new Promise<void>((resolve) => (charged = resolve));
  const refunding = new Promise<void>((resolve) => (refunded = resolve));
  const sent: string[] = [];
  const check: CardProviderContribution["readers"]["check"] = async (_, given) => {
    await given.admitMoney();
    sent.push("charge");
    await charge;
    given.onCharged!();
    await given.admitMoney();
    sent.push("refund");
    await refunding;
    return { charge: "confirmed", refund, reference: "1" };
  };
  const reader = { provider: "sumup", providerRef: "1", disabledAt: null, unpairedAt: null };
  const app = new Hono();
  const routeDeps = {
    ...{ db: suite.db, cfg: { nodeId }, admission: testTradingAdmission(), isPrimary: () => true },
    ...{ onboardingIntent: "prepare", environment: "preproduction" },
    clock: { now: () => ({ instant: new Date() }) },
    providers: [{ providerId: "sumup", readers: { check } }],
  } as unknown as PaymentsApiDeps;
  mountPaymentsReaderCheckRoutes(app, routeDeps, () => {}, {
    gated: (_, fn) => withTransaction(suite.db, fn),
    runtimeDeps: () => ({}) as never,
    requireEnabled: async () => {},
    requireReader: async () => reader as typeof cardReaders.$inferSelect,
    requireConnected: async () => {},
    refuseWhileUnpairing: () => {},
    refuseUntilRecordable: async () => {},
  });
  const route = `/management-api/payments/readers/${randomUUID()}/check`;
  const headers = { cookie: `${MANAGEMENT_COOKIE}=${randomUUID()}` };
  const body = JSON.stringify({ confirmed: true });
  return {
    ...{ sent, charged, refunded },
    start: () => app.request(route, { method: "POST", headers, body }),
    status: async () => (await app.request(route, { headers })).json(),
  };
}
it.each(["confirmed", "not_confirmed"] as const)(
  "a reader check begun after the first look refuses until its refund ends %s",
  async (refund) => {
    await preparationBox();
    const check = readerCheck(refund);
    expect(await answer()).toBe("may go live");
    expect((await check.start()).status).toBe(202);
    await expect.poll(() => check.sent).toEqual(["charge"]);
    expect(await answer()).toBe("reader_test");
    check.charged();
    await expect.poll(() => check.sent).toEqual(["charge", "refund"]);
    expect(await check.status()).toMatchObject({ state: "running", charged: true });
    expect(await answer()).toBe("reader_test");
    check.refunded();
    await expect.poll(check.status).toMatchObject({ state: "finished", refund });
    expect(await answer()).toBe("may go live");
  },
);
