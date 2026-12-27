import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { writePairLinkTx } from "@waitron/credentials";
import {
  billPayments,
  CORE_MIGRATIONS,
  dayCutoverChanges,
  invoiceSeries,
  nodes,
  openVenueDatabase,
  personRoles,
  persons,
  readNodeMembership,
  refunds,
  saveVenueFields,
  taxpayer,
  withNodeTransaction,
  withTransaction,
  writeNodeMembership,
  type Database,
} from "@waitron/db";
import { seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { MembershipNode } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  beginHandoverOperationTx,
  box,
  readNodeModeRow,
  recordHandoverRestrictionTx,
} from "@waitron/node-db";
import { payments, type CardProviderContribution, type cardReaders } from "@waitron/payments";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { request as setupPage } from "../test/first-fiscal.js";
import { markJoined } from "./box-tls-install.js";
import { loadBoxEnv } from "./box-env.js";
import type { CloudConnectionStatus } from "./cloud-client.js";
import { loadConfig } from "./config.js";
import {
  assertDetailsUnchanged,
  assertMayGoLive,
  moneyOpen,
  readDetails,
  type GoLiveRefusalDeps,
} from "./go-live-refusals.js";
import { writeModuleConfig } from "./module-config.js";
import type { PaymentsApiDeps } from "./payments-api-deps.js";
import { mountPaymentsReaderCheckRoutes } from "./payments-reader-check-routes.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { copyMigrationsRoot, httpsVia } from "./testing/boot-harness.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { ring } from "./testing/full-practice.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { practiceVenue } from "./testing/practice-export.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { useTestProducer } from "./testing/test-producer.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);
useTestProducer();
const { startServer, httpPort } = ephemeralServerFixture();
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
  if (list) await chart(1, "serving-primary", "evicted");
  const venueDir = join(root, "venue");
  await mkdir(venueDir);
  await writeFile(join(venueDir, "venue.db"), "x".repeat(1000));
  await writeFile(join(venueDir, "venue.db-wal"), "x".repeat(500));
  deps = {
    practice: { venue: suite.db, node: suite.node },
    practiceNodeId: nodeId,
    config: { stateDir: root, venueDir, devMode: false, onboardingIntent: "prepare" },
    timeServiceSynchronised: async () => true,
    cloud: connection({}),
    now: () => new Date(),
    release: { bundled: true, version: "1.2.3" },
    statfs: freeSpace(START_FREE_SPACE_FLOOR + 1500),
  };
}
const chart = (term: number, own: MembershipNode["standing"], second: MembershipNode["standing"]) =>
  writeNodeMembership(
    suite.db,
    signedMembershipDoc(term, {
      signerNodeId: nodeId,
      nodes: [
        { nodeId, contactUrl: "https://box.test", standing: own },
        { nodeId: other, contactUrl: "https://spare.test", standing: second },
      ],
    }),
  );
async function file(name: string) {
  await mkdir(dirname(join(root, name)), { recursive: true });
  await writeFile(join(root, name), "{}");
}
const outcome = (asked: Promise<void>) =>
  asked.then(
    () => "may go live",
    ({ code, params }) => (code === "go_live.refused" ? params.reason : code),
  );
const answer = (over: Partial<GoLiveRefusalDeps> = {}) =>
  outcome(assertMayGoLive({ ...deps, ...over }, person));
const configured = (over: Partial<GoLiveRefusalDeps["config"]>) => ({
  config: { ...deps.config, ...over },
});

it("a box whose second box was removed properly may go live", async () => {
  await preparationBox();
  expect(await answer()).toBe("may go live");
});

const unreleased = { release: { bundled: true, version: null } } as const;
const full = { statfs: freeSpace(START_FREE_SPACE_FLOOR + 1499) };
const unsynchronised = { timeServiceSynchronised: async () => false };
const paired = { state: "complete" } as const;
const installation = { state: "revoked" } as CloudConnectionStatus["installation"];
it.each<[string, string, () => Partial<GoLiveRefusalDeps>]>([
  ["a Demo box", "not_preparation", () => configured({ onboardingIntent: "demo" })],
  ["a live box", "not_preparation", () => configured({ onboardingIntent: "live" })],
  ["a development box", "not_preparation", () => configured({ devMode: true })],
  ["a build without a release number", "server.unreleased_build", () => unreleased],
  ["a time service not synchronised", "time_not_synchronised", () => unsynchronised],
  ["a Cloud connection", "cloud_connected", () => ({ cloud: connection(paired) })],
  [
    "a Cloud connection that ended",
    "may go live",
    () => ({ cloud: connection({ ...paired, installation }) }),
  ],
  ["one byte short of room", "space_low", () => full],
])("%s: %s", async (_, expected, over) => {
  await preparationBox();
  expect(await answer(over())).toBe(expected);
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
const boxCases: [string, string, () => Promise<unknown>][] = [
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
  [
    "with an open handover",
    "another_box",
    () =>
      onNode((tx) =>
        beginHandoverOperationTx(tx, {
          ...{ nodeId, operationId: randomUUID(), role: "destination", scenario: "emergency" },
          ...{ sourceNodeId: other, destinationNodeId: nodeId, binding: {}, fingerprint: "f" },
          ...{ state: "return_pending", waitingReason: null },
        }),
      ),
  ],
  [
    "with another box on its list",
    "another_box",
    () => chart(2, "serving-primary", "serving-secondary"),
  ],
  ["its list does not name as main", "another_box", () => chart(2, "sell-only", "evicted")],
  ["with an unfinished reset", "change_unfinished", () => file("reset-request.json")],
];
it.each(
  boxCases.flatMap(([box, ...row]) => [
    [box, ...row, true] as const,
    [`${box}, with no role stored`, ...row, false] as const,
  ]),
)("refuses a box %s (%s)", async (_, reason, arrange, role) => {
  await preparationBox({ role });
  await arrange();
  expect(await answer()).toBe(reason);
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
async function billPayment(db: Database, by: string, state: "pending" | "received") {
  const [row] = await db
    .insert(billPayments)
    .values({
      ...{ workingOrderId: (await seedWorkingOrder(db)).id, submissionId: randomUUID() },
      ...{ fingerprint: "f", kind: "contribution", method: "card", applied: 1000, state },
      ...{ ...operator(by), receivedAt: state === "received" ? "2026-12-20" : null },
    })
    .returning();
  return row!;
}
async function payment(provider: string, state: "attempting" | "initiated", withBill = true) {
  const bill = withBill ? await billPayment(suite.db, person, "pending") : undefined;
  await suite.db.insert(payments).values({
    ...{ workingOrderId: bill?.workingOrderId ?? (await seedWorkingOrder(suite.db)).id, state },
    ...{ provider, paymentRef: "1", source: "operator_script", amount: 1000 },
    billPaymentId: bill?.id,
  });
}
const refund = async (provider: string) =>
  suite.db.insert(refunds).values({
    ...{ billPaymentId: (await billPayment(suite.db, person, "received")).id, nodeId },
    ...{ submissionId: randomUUID(), fingerprint: "f", appliedAmount: 1000, reason: "Cold" },
    ...{ ...operator(person), authorizedBy: person, method: "card", state: "pending" },
    ...{ provider, providerPaymentRef: "1" },
  });
it.each<[string, string, () => Promise<unknown>]>([
  ["a real payment left open", "money_open", () => payment("sumup", "attempting")],
  ["a real one of a whole order", "money_open", () => payment("sumup", "attempting", false)],
  ["an initiated payment", "money_open", () => payment("stripe", "initiated", false)],
  ["a pending real refund", "money_open", () => refund("sumup")],
  [
    "a bill payment alone, beside a simulated one",
    "money_open",
    async () => {
      await payment("simulator", "attempting");
      await billPayment(suite.db, person, "pending");
    },
  ],
  ["a simulated payment left open", "may go live", () => payment("simulator", "attempting")],
  ["a pending simulated refund", "may go live", () => refund("simulator")],
])("with %s: %s", async (_, expected, arrange) => {
  await preparationBox();
  await arrange();
  expect(await answer()).toBe(expected);
});
it("with no payments table, a pending bill payment still counts", async () => {
  const { db } = withoutPayments;
  expect(await moneyOpen(db)).toBe(false);
  await billPayment(db, await seedPerson(db), "pending");
  expect(await moneyOpen(db)).toBe(true);
});

it.each<[string, string, () => Promise<unknown>]>([
  ["suspended", "person_not_allowed", () => suite.db.update(persons).set({ status: "suspended" })],
  ["no longer an administrator", "person_not_allowed", () => suite.db.delete(personRoles)],
  [
    "left without an email",
    "person_no_email",
    () => suite.db.update(persons).set({ email: null, emailFolded: null }),
  ],
])("a person %s since the first look is refused at the second (%s)", async (_, reason, change) => {
  await preparationBox();
  expect(await answer()).toBe("may go live");
  await change();
  expect(await answer()).toBe(reason);
});

const switchBookings = (on: boolean) =>
  writeModuleConfig(suite.db, { overrides: new Map([["bookings", on]]) }, null);
const inVenue = (fields: Parameters<typeof saveVenueFields>[1]) =>
  withTransaction(suite.db, (tx) => saveVenueFields(tx, fields, null));
const newDayStart = { effectiveBusinessDay: "2026-12-01", dayCutover: "05:00:00" };
it.each<[string, string, () => Promise<unknown>]>([
  ["nothing", "may go live", async () => {}],
  [
    "the legal name",
    "details_changed",
    () => suite.db.update(taxpayer).set({ legalName: "Casa Nueva SL" }),
  ],
  ["the address", "details_changed", () => inVenue({ addressLine1: "Calle Menor 2" })],
  ["the tax ID", "details_changed", () => suite.db.update(taxpayer).set({ taxId: "B87654321" })],
  [
    "the start of day",
    "details_changed",
    () => suite.db.insert(dayCutoverChanges).values(newDayStart),
  ],
  [
    "the series",
    "details_changed",
    async () => {
      const standard = eq(invoiceSeries.purpose, "standard");
      await suite.db.update(invoiceSeries).set({ retiredAt: new Date() }).where(standard);
      await suite.db.insert(invoiceSeries).values({ nodeId, code: "Z", purpose: "standard" });
    },
  ],
  ["a module, switched off", "details_changed", () => switchBookings(false)],
  ["a module, left on", "may go live", () => switchBookings(true)],
])("with %s changed in practice during the wait: %s", async (_, expected, change) => {
  await preparationBox();
  const before = await readDetails(deps);
  await change();
  expect(await outcome(assertDetailsUnchanged(deps, before))).toBe(expected);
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

it("a box as setup leaves it may go live", async () => {
  const stateDir = join(root, "state");
  await mkdir(stateDir);
  await copyMigrationsRoot(join(root, "migrations"));
  const env = {
    ...{ WAITRON_STATE_DIR: stateDir, WAITRON_MIGRATIONS_DIR: join(root, "migrations") },
    ...{ WAITRON_HTTP_HOST: "127.0.0.1", WAITRON_HTTP_PORT: "3000" },
    WAITRON_HTTP_LANDING_PORT: "0",
  };
  const restart = vi.fn();
  const start = async () =>
    startServer(await loadBoxEnv(env, stateDir), env, { restart, boxHost: synchronisedBoxHost() });
  const setup = await start();
  const { via, close } = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
  try {
    const made = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/provision`, {
      ...{ ...via, method: "POST", headers: { "Content-Type": "application/json" } },
      body: JSON.stringify({
        ...{ mode: "prepare", venue: setupPage },
        email: {
          ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
          ...{ user: "till", password: "secret", from: "owner@example.test" },
        },
      }),
    });
    expect(made.status, await made.text()).toBe(200);
    await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
  } finally {
    await close();
    await setup.close();
  }
  await (await start()).close();

  const config = loadConfig(await loadBoxEnv(env, stateDir), "/unused", "/unused");
  const practice = await openVenueDatabase(config.venueDir);
  try {
    const [own] = await practice.venue.select({ id: nodes.id }).from(nodes);
    expect(await readNodeModeRow(practice.node, own!.id)).toBeNull();
    expect((await readNodeMembership(practice.venue))!.body.nodes).toHaveLength(1);
    const [admin] = await practice.venue
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.status, "active"));
    person = admin!.id;
    deps = {
      ...{ practice, practiceNodeId: own!.id, config, cloud: connection({}) },
      ...{ timeServiceSynchronised: async () => true, now: () => new Date() },
      statfs: freeSpace(2 ** 40),
    };
    expect(await answer()).toBe("may go live");
  } finally {
    await practice.close();
  }
}, 60_000);
