import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  devices,
  deviceProfiles,
  drawerEntries,
  drawerOpens,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  sales,
  saleLines,
  saleSettlements,
  tenders,
  refunds,
  printJobs,
  withTransaction,
  floorZones,
  withFoldedPersonChanges,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDeviceProfiles, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { deviceProfileAdmissionRoles, persons, tillSessions } from "@waitron/identity";
import { payments } from "@waitron/payments";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { SumUpCloudProvider, sumupClient } from "@waitron/payments-sumup";
import type { SumUpClient, SumUpTransaction } from "@waitron/payments-sumup";
import { decimal } from "@waitron/shared";
import { setProfileServiceAccess } from "@waitron/venue-service";
import {
  billlessSale,
  collect,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { systemClock } from "./till-backend.js";
import { fingerprint } from "./parties.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import type { TenderRefundRequest } from "./tender-refund-types.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
let sequence: number;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
  sequence = 900_000;
});

const ask = (tenderId: string, patch: Partial<TenderRefundRequest> = {}): TenderRefundRequest => ({
  submissionId: randomUUID(),
  tenderId,
  appliedAmount: "2.00",
  tipAmount: "0.00",
  reason: "Goodwill",
  ...patch,
});
const create = (saleId: string, body: unknown, cookie = venue.supervisorTill) =>
  send(venue.app, cookie, "POST", `/api/transactions/${saleId}/refunds`, body);
const list = (saleId: string, cookie = venue.cookie) =>
  send(venue.app, cookie, "GET", `/api/transactions/${saleId}/refundable-tenders`);
const status = (id: string, cookie = venue.cookie) =>
  send(venue.app, cookie, "GET", `/api/tender-refunds/${id}`);
const retry = (id: string, body: unknown = {}, cookie = venue.supervisorTill) =>
  send(venue.app, cookie, "POST", `/api/tender-refunds/${id}/retry`, body);
async function profile() {
  return (await store.db.select().from(devices).where(eq(devices.id, venue.deviceId)))[0]!
    .deviceProfileId;
}
// Two days back is an earlier trading day whatever the venue's changeover.
const EARLIER_DAY = () => new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString();
async function target(
  method: "cash" | "card" = "cash",
  manual = false,
  settledAt = new Date().toISOString(),
) {
  const saleId = randomUUID(),
    tenderId = randomUUID(),
    orderId = randomUUID();
  await inTx(venue, async (tx) => {
    await seedWorkingOrder(tx, {
      id: orderId,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      orderNumber: ++sequence,
    });
    await tx.insert(sales).values({
      id: saleId,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      seriesId: venue.seriesId,
      invoiceNumber: ++sequence,
      issuedAt: new Date().toISOString(),
      issuedOffsetMinutes: 0,
      total: 1000,
      vatBreakdown: [],
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      fiscalBackend: "none",
      fiscalState: "not_applicable",
      workingOrderId: orderId,
    });
    await tx.insert(tenders).values({ id: tenderId, saleId, method, amount: 1000, settledAt });
    await tx.insert(saleSettlements).values({ saleId, settledAt });
    if (method === "card")
      await tx.insert(payments).values({
        saleId,
        source: "device",
        deviceId: venue.deviceId,
        provider: manual ? "manual" : "fake",
        paymentRef: randomUUID(),
        state: "captured",
        amount: 1000,
        workingOrderId: orderId,
      });
  });
  return { saleId, tenderId };
}
async function originalFacts() {
  return inTx(venue, async (tx) => ({
    sales: await tx.select().from(sales),
    lines: await tx.select().from(saleLines),
    tenders: await tx.select().from(tenders),
    settlements: await tx.select().from(saleSettlements),
    fiscal: (await tx.execute(sql`select * from verifactu_records order by id`)).rows,
  }));
}
async function effects() {
  return inTx(venue, async (tx) => ({
    refunds: await tx.select().from(refunds),
    drawers: await tx.select().from(drawerOpens),
    prints: await tx.select().from(printJobs),
  }));
}
async function pendingCard() {
  const t = await target("card");
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
  const result = await create(t.saleId, ask(t.tenderId));
  expect(result.status).toBe(200);
  expect(result.json.state).toBe("pending");
  return { ...t, refundId: result.json.id as string };
}

/** A seated party's €22.00 of Croquettes and House salad, paid in cash, then the Croquettes cancelled
 * keeping the charge with the Refund tick: a filed receipt naming no customer whose cancel still owes
 * €10.00. */
async function paidWithCancelOwed() {
  const party = await seatedWith(venue, "Croquettes", "House salad");
  expect((await collect(venue, party.tabId, "22.00")).status).toBe(200);
  await inTx(venue, (tx) =>
    cancelItemForTest(tx, venue.cfg, party.tabId, 1, "1", venue.supervisorId, undefined, {
      outcome: "keep_charge",
      refundHandoff: true,
    }),
  );
  const [sale] = await store.db.select().from(sales).where(eq(sales.workingOrderId, party.tabId));
  return sale!.id;
}

it("reads refundable money for admitted staff, completes cash once and preserves the filed invoice", async () => {
  const saleId = await paidWithCancelOwed();
  const [tender] = await store.db.select().from(tenders).where(eq(tenders.saleId, saleId));
  const before = await originalFacts(),
    prior = await effects();
  expect(before.fiscal.some((row) => row.sale_id === saleId)).toBe(true);
  const available = await list(saleId.toUpperCase());
  expect(available).toMatchObject({
    status: 200,
    json: [
      {
        tenderId: tender!.id,
        method: "cash",
        appliedRemaining: "22.00",
        tipRemaining: "0.00",
        pendingRefundId: null,
      },
    ],
  });
  const req = ask(tender!.id);
  const selects = vi.spyOn(store.db, "select");
  let paid: Awaited<ReturnType<typeof create>>;
  try {
    paid = await create(saleId.toUpperCase(), req);
    expect(
      selects.mock.calls.filter(
        ([fields]) => fields !== undefined && "hasCashDrawer" in fields && "capabilities" in fields,
      ),
    ).toHaveLength(1);
  } finally {
    selects.mockRestore();
  }
  expect(paid).toMatchObject({
    status: 200,
    json: {
      saleId,
      tenderId: tender!.id,
      state: "completed",
      appliedAmount: "2.00",
      tipAmount: "0.00",
    },
  });
  const id = paid.json.id as string,
    after = await effects();
  expect(after.refunds).toHaveLength(prior.refunds.length + 1);
  expect(after.drawers).toHaveLength(prior.drawers.length + 1);
  expect(after.prints.filter((row) => row.kind === "drawer")).toHaveLength(
    prior.prints.filter((row) => row.kind === "drawer").length + 1,
  );
  expect(await status(id.toUpperCase())).toEqual(paid);
  expect(await create(saleId, req)).toEqual(paid);
  expect(await retry(id)).toEqual(paid);
  expect(
    await store.db.select().from(drawerEntries).where(eq(drawerEntries.refundId, id)),
  ).toMatchObject([{ kind: "cash_refund", amount: -200, deviceId: venue.deviceId }]);
  expect(await effects()).toEqual(after);
  expect(await originalFacts()).toEqual(before);
  expect(await list(saleId)).toMatchObject({ status: 200, json: [{ appliedRemaining: "20.00" }] });
});

it("refuses a refund on a filed receipt whose lines store no price including VAT, moving no money and filing nothing", async () => {
  const saleId = await billlessSale(venue);
  const [tender] = await store.db.select().from(tenders).where(eq(tenders.saleId, saleId));
  const before = { ...(await effects()), facts: await originalFacts() };
  expect(before.facts.fiscal.some((row) => row.sale_id === saleId)).toBe(true);
  expect(await create(saleId, ask(tender!.id))).toEqual({
    status: 409,
    json: { code: "sale.correction_history_unusable", params: {} },
  });
  expect({ ...(await effects()), facts: await originalFacts() }).toEqual(before);
});

it("requires sale.refund or a valid approving PIN without restricting staff reads", async () => {
  const t = await target("cash", false, EARLIER_DAY());
  const req = ask(t.tenderId);
  expect((await list(t.saleId)).status).toBe(200);
  expect(await create(t.saleId, req, venue.cookie)).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted" },
  });
  expect(
    await create(
      t.saleId,
      { ...req, override: { personId: venue.adminId, pin: "0000" } },
      venue.cookie,
    ),
  ).toMatchObject({ status: 401, json: { code: "pin.invalid" } });
  expect((await effects()).refunds).toHaveLength(0);
  expect(
    await create(
      t.saleId,
      { ...req, override: { personId: venue.adminId, pin: "1234" } },
      venue.cookie,
    ),
  ).toMatchObject({ status: 200, json: { state: "completed" } });
});

it("connected retries keep the original reservation and key and look up before sending", async () => {
  const t = await pendingCard(),
    before = await originalFacts();
  expect(await list(t.saleId)).toMatchObject({
    status: 200,
    json: [{ pendingRefundId: t.refundId, appliedRemaining: "8.00" }],
  });
  expect(venue.card.refundCalls).toHaveLength(1);
  venue.card.scriptLookups({ kind: "none" });
  expect(await retry(t.refundId.toUpperCase())).toMatchObject({
    status: 200,
    json: { id: t.refundId, state: "completed" },
  });
  expect(venue.card.lookupCalls).toHaveLength(1);
  expect(venue.card.refundCalls.map((call) => call.idempotencyKey)).toEqual([
    `tr_${t.refundId}`,
    `tr_${t.refundId}`,
  ]);
  expect((await effects()).refunds).toHaveLength(1);
  expect((await effects()).drawers).toHaveLength(0);
  expect(await originalFacts()).toEqual(before);
});

it.each(["missing", "ended", "device", "deleted", "retired", "admission", "suspended"] as const)(
  "refuses %s session/device/profile access on list, create, status and retry",
  async (kind) => {
    const t = await pendingCard();
    const profileId = await profile();
    let cookie = venue.supervisorTill;
    let code = "device.unauthorized",
      http = 401;
    if (kind === "missing") {
      cookie = "";
      code = "session.required";
    }
    if (kind === "ended") {
      await store.db.update(tillSessions).set({ endedAt: new Date().toISOString() });
      code = "session.required";
    }
    if (kind === "device")
      await store.db.update(devices).set({ active: false }).where(eq(devices.id, venue.deviceId));
    if (kind === "deleted")
      await store.db
        .update(devices)
        .set({ active: false, deletedAt: new Date().toISOString() })
        .where(eq(devices.id, venue.deviceId));
    if (kind === "retired")
      await store.db
        .update(deviceProfiles)
        .set({ retiredAt: new Date().toISOString() })
        .where(eq(deviceProfiles.id, profileId));
    if (kind === "admission") {
      await store.db
        .delete(deviceProfileAdmissionRoles)
        .where(eq(deviceProfileAdmissionRoles.deviceProfileId, profileId));
      code = "device_profile.not_admitted";
      http = 403;
    }
    if (kind === "suspended") {
      await store.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, venue.supervisorId));
      code = "device_profile.not_admitted";
      http = 403;
    }
    const before = await effects();
    for (const answer of [
      await list(t.saleId, cookie),
      await create(t.saleId, ask(t.tenderId), cookie),
      await status(t.refundId, cookie),
      await retry(t.refundId, {}, cookie),
    ])
      expect(answer).toMatchObject({ status: http, json: { code } });
    expect(venue.card.refundCalls).toHaveLength(1);
    expect(venue.card.lookupCalls).toHaveLength(0);
    expect(await effects()).toEqual(before);
  },
);

async function serveZones(allowedZoneIds: string[]) {
  const profileId = await profile();
  await inTx(venue, async (tx) => {
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.zoneId));
    await setProfileServiceAccess(tx, profileId, {
      departmentId: zone!.departmentId,
      allowedZoneIds,
      startingZoneId: venue.zoneId,
    });
  });
}

it("checks the sale's zone on all four routes and a corrected invoice's zone on the list and create routes, and serves the reads and retry once allowed", async () => {
  const t = await pendingCard();
  const [own] = await store.db
    .select({ orderId: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, t.saleId));
  const [counter] = await store.db
    .select()
    .from(floorZones)
    .where(eq(floorZones.id, venue.counterZone));
  await store.db
    .update(workingOrders)
    .set({
      departmentId: counter!.departmentId,
      zoneId: venue.counterZone,
      serviceMode: "ticket_then_pay",
    })
    .where(eq(workingOrders.id, own!.orderId!));
  const order = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, order, "3.00")).status).toBe(200);
  const [original] = await store.db.select().from(sales).where(eq(sales.workingOrderId, order));
  const corrective = await inTx(venue, (tx) =>
    insertCorrective(tx, original!.id, { total: "-1.00" }),
  );
  await serveZones([venue.zoneId]);
  const before = await effects();
  for (const answer of [
    await list(t.saleId),
    await create(t.saleId, ask(t.tenderId)),
    await status(t.refundId),
    await retry(t.refundId),
    await list(corrective),
    await create(corrective, ask(t.tenderId)),
  ])
    expect(answer).toMatchObject({ status: 403, json: { code: "service_zone.not_allowed" } });
  expect(await effects()).toEqual(before);
  expect(venue.card.refundCalls).toHaveLength(1);
  expect(venue.card.lookupCalls).toHaveLength(0);
  await serveZones([venue.zoneId, venue.counterZone]);
  expect((await list(t.saleId)).status).toBe(200);
  expect((await status(t.refundId)).status).toBe(200);
  expect((await retry(t.refundId)).status).toBe(200);
  expect(await list(corrective)).toMatchObject({ status: 200, json: [] });
});

it.each(["cash", "manual", "connected"] as const)(
  "%s creation and retry require the tender's current capability",
  async (kind) => {
    const t = await target(kind === "cash" ? "cash" : "card", kind === "manual");
    const id = randomUUID(),
      manual = kind === "manual";
    await store.db.insert(refunds).values({
      id,
      saleId: t.saleId,
      tenderId: t.tenderId,
      submissionId: randomUUID(),
      fingerprint: "existing",
      appliedAmount: 100,
      reason: "Return",
      requestedBy: venue.supervisorId,
      authorizedBy: venue.supervisorId,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      method: kind === "cash" ? "cash" : "card",
      manual,
      state: "completed",
      completedAt: new Date().toISOString(),
      ...(kind === "connected"
        ? {
            provider: "fake",
            providerPaymentRef: (
              await store.db.select().from(payments).where(eq(payments.saleId, t.saleId))
            )[0]!.paymentRef,
          }
        : {}),
    });
    const profileId = await profile();
    await store.db
      .update(deviceProfiles)
      .set({ capabilities: [] })
      .where(eq(deviceProfiles.id, profileId));
    const before = await effects();
    const code = kind === "cash" ? "device.cash_not_allowed" : "device.forbidden_action";
    for (const answer of [
      await create(
        t.saleId,
        ask(t.tenderId, {
          manualConfirmed: manual,
          override: { personId: venue.adminId, pin: "1234" },
        }),
      ),
      await retry(id),
    ])
      expect(answer).toMatchObject({ status: 403, json: { code } });
    expect(await effects()).toEqual(before);
  },
);

it.each([null, [], "bad", 42].map((body) => ({ body })))(
  "refuses a nonobject create/retry body $body",
  async ({ body }) => {
    const t = await pendingCard(),
      before = await effects();
    for (const answer of [await create(t.saleId, body), await retry(t.refundId, body)])
      expect(answer).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "body" } },
      });
    expect(await effects()).toEqual(before);
  },
);
it.each(["manualConfirmed", "override"])(
  "refuses explicit null %s before any refund",
  async (field) => {
    const t = await target();
    expect(await create(t.saleId, { ...ask(t.tenderId), [field]: null })).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
    expect((await effects()).refunds).toHaveLength(0);
  },
);
it.each([true, "true", null])("ignores a leftover cashConfirmed %j", async (leftover) => {
  const t = await target(),
    body = ask(t.tenderId);
  const first = await create(t.saleId, { ...body, cashConfirmed: leftover });
  expect(first, JSON.stringify(first.json)).toMatchObject({ status: 200 });
  const id = (first.json as { id: string }).id;
  const [row] = await store.db.select().from(refunds).where(eq(refunds.id, id));
  expect(row!.fingerprint).toBe(
    fingerprint({
      saleId: t.saleId,
      tenderId: t.tenderId,
      appliedAmount: "2.00",
      tipAmount: "0.00",
      reason: "Goodwill",
      manualConfirmed: false,
    }),
  );
  const again = await create(t.saleId, body);
  expect(again).toMatchObject({ status: 200, json: { id } });
  expect((await effects()).refunds).toHaveLength(1);
});
it("returns domain not-found responses for malformed and unknown path identities", async () => {
  for (const id of ["bad", randomUUID()]) {
    for (const answer of [await list(id), await create(id, ask(randomUUID()))])
      expect(answer).toMatchObject({ status: 404, json: { code: "sale.not_found" } });
    for (const answer of [await status(id), await retry(id)])
      expect(answer).toMatchObject({ status: 404, json: { code: "tender.refund_not_found" } });
  }
});
it("requires manual-terminal confirmation and an approving PIN without asking a provider", async () => {
  const profileId = await profile(),
    [p] = await store.db.select().from(deviceProfiles).where(eq(deviceProfiles.id, profileId));
  await store.db
    .update(deviceProfiles)
    .set({ capabilities: [...(p!.capabilities as string[]), "hand-keyed-card-payment"] })
    .where(eq(deviceProfiles.id, profileId));
  const t = await target("card", true),
    req = ask(t.tenderId, { manualConfirmed: true });
  const unrefused = await effects();
  expect(await create(t.saleId, req, venue.cookie)).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
  });
  expect(await effects()).toEqual(unrefused);
  const result = await create(t.saleId, {
    ...req,
    override: { personId: venue.adminId, pin: "1234" },
  });
  expect(result).toMatchObject({ status: 200, json: { state: "completed" } });
  expect(venue.card.refundCalls).toHaveLength(0);
  expect((await effects()).drawers).toHaveLength(0);
  const before = await effects();
  expect(
    await retry(result.json.id as string, { override: { personId: venue.adminId, pin: "1234" } }),
  ).toEqual(result);
  expect(await effects()).toEqual(before);
});

it.each(["list", "status"] as const)(
  "%s reads are passive and require no payment capability",
  async (route) => {
    const t = await target();
    const saved = await create(t.saleId, ask(t.tenderId));
    expect(saved.status).toBe(200);
    const profileId = await profile(),
      seen = "2020-01-01T00:00:00.000Z";
    await store.db
      .update(deviceProfiles)
      .set({ capabilities: [] })
      .where(eq(deviceProfiles.id, profileId));
    await store.db.update(devices).set({ lastSeenAt: seen }).where(eq(devices.id, venue.deviceId));
    expect(
      (await (route === "list" ? list(t.saleId) : status(saved.json.id as string))).status,
    ).toBe(200);
    expect(
      (await store.db.select().from(devices).where(eq(devices.id, venue.deviceId)))[0]!.lastSeenAt,
    ).toBe(seen);
  },
);

it.each(["list", "status"] as const)(
  "%s rechecks the session and profile after queued writes",
  async (route) => {
    const t = await target();
    const saved = await create(t.saleId, ask(t.tenderId));
    expect(saved.status).toBe(200);
    const lock = store.db.withWriteLock.bind(store.db);
    let calls = 0;
    const spy = vi.spyOn(store.db, "withWriteLock").mockImplementation(async (body) => {
      calls += 1;
      if (calls === 2)
        await withTransaction(store.db, (tx) =>
          tx.update(tillSessions).set({ endedAt: new Date().toISOString() }),
        );
      return lock(body);
    });
    try {
      const answer = await (route === "list" ? list(t.saleId) : status(saved.json.id as string));
      expect(answer).toMatchObject({ status: 401, json: { code: "session.required" } });
      expect(calls).toBe(3);
    } finally {
      spy.mockRestore();
    }
  },
);

it.each([
  ["its event", "completed"],
  ["no event", "pending"],
  ["no answer", "pending"],
] as const)(
  "a retry of a SumUp refund whose answer was lost, SumUp then showing %s, leaves it %s and sends no second refund",
  async (found, state) => {
    // SumUp's own reading and lookup over a transaction whose refund events the case writes.
    const events: NonNullable<SumUpTransaction["refundEvents"]> = [];
    let reached = true;
    const sumup = new SumUpCloudProvider({
      captureAlerts,
      db: venue.db,
      incidents: () => Promise.resolve(true),
      client: {
        findTransaction: () =>
          reached
            ? Promise.resolve({
                id: "t",
                status: "SUCCESSFUL",
                amount: decimal("10.00"),
                refundEvents: [...events],
              })
            : Promise.reject(new TypeError("fetch failed")),
      } as unknown as SumUpClient,
    });
    venue.card.existingRefundRefs = (ref) => sumup.existingRefundRefs(ref);
    venue.card.refundResendWindowMs = sumup.refundResendWindowMs;
    vi.spyOn(venue.card, "lookupRefund").mockImplementation((query) => sumup.lookupRefund(query));
    const t = await pendingCard();
    if (found === "its event")
      events.push({
        id: "sumup-refund-1",
        status: "REFUNDED",
        amount: decimal("2.00"),
        timestamp: new Date().toISOString(),
      });
    reached = found !== "no answer";
    for (let press = 0; press < 2; press++)
      expect(await retry(t.refundId)).toMatchObject({
        status: 200,
        json: { id: t.refundId, state },
      });
    expect(venue.card.refundCalls).toHaveLength(1);
    expect((await effects()).refunds).toHaveLength(1);
    expect(await list(t.saleId)).toMatchObject({ json: [{ appliedRemaining: "8.00" }] });
  },
);

/** SumUp's real client and provider over a server that answers looks as `look` says. The 10.00
 * payment had `returned` given back in SumUp's app, and each refund sent here adds its event. */
function sumupServer(returned: string) {
  const event = (id: number, amount: number) => ({
    id,
    event_type: "REFUND",
    status: "REFUNDED",
    amount,
    timestamp: new Date().toISOString(),
  });
  const events = [event(1, Number(returned))];
  const answered = async (url: string) =>
    Response.json({
      id: new URL(url).searchParams.get("id"),
      status: "SUCCESSFUL",
      amount: 10,
      currency: "EUR",
      transaction_events: events,
    });
  const server = { look: answered as (url: string, signal: AbortSignal) => Promise<Response> };
  const sent: number[] = [];
  const provider = new SumUpCloudProvider({
    captureAlerts,
    db: venue.db,
    incidents: () => Promise.resolve(true),
    client: sumupClient({
      apiKey: "key",
      merchantCode: "M",
      timeoutMs: 100,
      fetch: async (url, init) => {
        if (init?.method !== "POST") return server.look(String(url), init!.signal!);
        const { amount } = JSON.parse(String(init.body)) as { amount: number };
        sent.push(amount);
        events.push(event(100 + sent.length, amount / 100));
        return Response.json({}, { status: 201 });
      },
    }),
  });
  venue.card.refundResendWindowMs = provider.refundResendWindowMs;
  venue.card.existingRefundRefs = (ref) => provider.existingRefundRefs(ref);
  venue.card.sendRefund = (request) => provider.sendRefund(request);
  venue.card.lookupRefund = (query) => provider.lookupRefund(query);
  Object.assign(venue.card, {
    lookupCompletedRefunds: (ref: string) => provider.lookupCompletedRefunds(ref),
  });
  return { sent, server, answered };
}
const recover = () =>
  recoverTenderRefunds({
    ...venue,
    admission: testTradingAdmission(),
    clock: systemClock(),
    refundProviderFor: async () => venue.card,
  });

it.each([
  ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
  [
    "a time-out",
    (_url: string, signal: AbortSignal) =>
      new Promise<Response>((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason as Error)),
      ),
  ],
  ["a 503", async () => new Response("", { status: 503 })],
  ["a 429", async () => Response.json({}, { status: 429 })],
  ["a page that is not JSON", async () => new Response("<html>")],
  ["no list of events", async () => Response.json({ id: "t", status: "SUCCESSFUL", amount: 10 })],
  ["a 404", async () => new Response("", { status: 404 })],
  [
    "a refund it cannot read",
    async () =>
      Response.json({ status: "SUCCESSFUL", amount: 10, events: [{ event_type: "REFUND" }] }),
  ],
] as const)(
  "sends nothing when the look at SumUp gets %s, then sends once when two people try again",
  async (_name, noAnswer) => {
    const { sent, server, answered } = sumupServer("3.00");
    server.look = noAnswer;
    const t = await target("card");
    const refund = await create(t.saleId, ask(t.tenderId, { appliedAmount: "3.00" }));
    expect(refund).toMatchObject({ status: 200, json: { state: "pending" } });
    expect(sent).toEqual([]);
    const id = refund.json.id as string;
    await recover();
    expect(await retry(id)).toMatchObject({ status: 200, json: { id, state: "pending" } });
    expect((await effects()).refunds).toMatchObject([
      { state: "pending", sentAt: null, sendCount: 0, refsBeforeSend: null },
    ]);
    expect(await list(t.saleId)).toMatchObject({ json: [{ pendingRefundId: id }] });
    expect(sent).toEqual([]);

    server.look = answered;
    await recover();
    expect(sent).toEqual([]);
    const both = await Promise.all([retry(id), retry(id)]);
    expect(both.map(({ json }) => json.state).sort()).toEqual(["completed", "pending"]);
    expect(await retry(id)).toMatchObject({ json: { id, state: "completed" } });
    expect(sent).toEqual([300]);
    expect((await effects()).refunds).toMatchObject([
      { state: "completed", sendCount: 1, refsBeforeSend: ["1"], providerRefundRef: "101" },
    ]);
  },
);

it("sends nothing when SumUp lists a refund and then does not say how much came back", async () => {
  const { sent, server, answered } = sumupServer("3.00");
  let looks = 0;
  server.look = async (url) =>
    ++looks === 1 ? answered(url) : Promise.reject(new TypeError("fetch failed"));
  const t = await target("card");
  const refund = await create(t.saleId, ask(t.tenderId, { appliedAmount: "3.00" }));
  expect(refund).toMatchObject({ status: 200, json: { state: "pending" } });
  expect(looks).toBe(2);
  expect(sent).toEqual([]);
  server.look = answered;
  await recover();
  expect(await retry(refund.json.id as string)).toMatchObject({ json: { state: "completed" } });
  expect(sent).toEqual([300]);
});

it("finds the payment returned in full once SumUp answers, and sends nothing", async () => {
  const { sent, server, answered } = sumupServer("10.00");
  server.look = () => Promise.reject(new TypeError("fetch failed"));
  const t = await target("card");
  const refund = await create(t.saleId, ask(t.tenderId, { appliedAmount: "10.00" }));
  expect(refund).toMatchObject({ json: { state: "pending" } });
  server.look = answered;
  expect(await retry(refund.json.id as string)).toMatchObject({
    json: { state: "failed", returned: "10.00" },
  });
  expect(sent).toEqual([]);
});

it("competing retry requests cannot send while another resolver owns the attempt", async () => {
  const t = await pendingCard();
  venue.card.scriptLookups({ kind: "none" });
  const release = venue.card.holdNextRefund();
  const first = retry(t.refundId);
  try {
    await vi.waitFor(() => expect(venue.card.refundCalls).toHaveLength(2));
    expect(await retry(t.refundId)).toMatchObject({
      status: 200,
      json: { id: t.refundId, state: "pending" },
    });
    expect(venue.card.refundCalls).toHaveLength(2);
    expect(venue.card.lookupCalls).toHaveLength(1);
  } finally {
    release();
    await first;
  }
  expect(await status(t.refundId)).toMatchObject({ status: 200, json: { state: "completed" } });
});

it("retains a lost-answer submission and refuses a changed or competing request", async () => {
  const t = await target("card"),
    req = ask(t.tenderId);
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
  const pending = await create(t.saleId, req);
  expect(pending).toMatchObject({ status: 200, json: { state: "pending" } });
  venue.card.scriptLookups({ kind: "unreachable" });
  expect(await create(t.saleId, req)).toEqual(pending);
  expect(await create(t.saleId, { ...req, reason: "Changed" })).toMatchObject({
    status: 409,
    json: { code: "submission.id_reused" },
  });
  expect(await create(t.saleId, ask(t.tenderId))).toMatchObject({
    status: 409,
    json: { code: "tender.refund_in_progress" },
  });
  expect(venue.card.refundCalls).toHaveLength(1);
  expect((await effects()).refunds).toHaveLength(1);
});

it.each(["", "{broken"])(
  "refuses malformed raw JSON %j as body on create and retry",
  async (body) => {
    const t = await pendingCard();
    for (const path of [
      `/api/transactions/${t.saleId}/refunds`,
      `/api/tender-refunds/${t.refundId}/retry`,
    ]) {
      const response = await venue.app.request(path, {
        method: "POST",
        headers: { cookie: venue.supervisorTill, "Content-Type": "application/json" },
        body,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "body" } },
      });
    }
    expect(venue.card.refundCalls).toHaveLength(1);
  },
);

it("does not expose a refund command or its reads on a shared kitchen display", async () => {
  const t = await pendingCard();
  const [shared] = await seedDeviceProfiles(store.db, {
    name: "Kitchen",
    formFactor: "kds",
    capabilities: ["integrated-card-payment"],
  });
  await store.db
    .update(devices)
    .set({ deviceProfileId: shared!.id })
    .where(eq(devices.id, venue.deviceId));
  const before = await effects();
  for (const answer of [
    await list(t.saleId),
    await create(t.saleId, ask(t.tenderId)),
    await status(t.refundId),
    await retry(t.refundId),
  ])
    expect(answer).toMatchObject({ status: 401, json: { code: "session.required" } });
  expect(await effects()).toEqual(before);
  expect(venue.card.refundCalls).toHaveLength(1);
  expect(venue.card.lookupCalls).toHaveLength(0);
});
/** A €5.00 correction of `saleId`, open, or discarded by the operator. */
async function seededCorrection(saleId: string, state: "open" | "discarded" = "open") {
  const [correction] = await inTx(venue, (tx) =>
    tx
      .insert(invoiceCorrections)
      .values({
        originalSaleId: saleId,
        submissionId: randomUUID(),
        fingerprint: "seeded",
        gross: 500,
        reason: "Overcooked",
        requestedBy: venue.operatorId,
        authorizedBy: venue.operatorId,
        viaOverride: false,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        state,
        ...(state === "open"
          ? {}
          : { endedAt: new Date().toISOString(), endedBy: venue.operatorId }),
      })
      .returning({ id: invoiceCorrections.id }),
  );
  return correction!.id;
}
it("refuses a refund with 409 while the ticket has an unfinished correction, naming it", async () => {
  const t = await target();
  const correctionId = await seededCorrection(t.saleId);

  expect(await create(t.saleId, ask(t.tenderId))).toEqual({
    status: 409,
    json: {
      code: "invoice_correction.already_open",
      params: { saleId: t.saleId, correctionId },
    },
  });
  expect((await effects()).refunds).toHaveLength(0);
});
it("refuses a reader refund as a correction's leg on a ticket with no filed record, sending nothing", async () => {
  const t = await target("card");
  const correctionId = await seededCorrection(t.saleId);

  expect(await create(t.saleId, { ...ask(t.tenderId), invoiceCorrectionId: correctionId })).toEqual(
    {
      status: 409,
      json: { code: "sale.correction_not_admitted", params: { reason: "missing" } },
    },
  );
  expect((await effects()).refunds).toHaveLength(0);
  expect(await inTx(venue, (tx) => tx.select().from(invoiceCorrectionRefunds))).toEqual([]);
  expect(venue.card.refundCalls).toHaveLength(0);
});
it("refuses a reader refund over what the correction has left with 409, naming what is left", async () => {
  const t = await target("card");
  const correctionId = await seededCorrection(t.saleId);

  expect(
    await create(t.saleId, {
      ...ask(t.tenderId, { appliedAmount: "5.01" }),
      invoiceCorrectionId: correctionId,
    }),
  ).toEqual({
    status: 409,
    json: { code: "invoice_correction.leg_too_large", params: { correctionId, left: "5.00" } },
  });
  expect((await effects()).refunds).toHaveLength(0);
  expect(venue.card.refundCalls).toHaveLength(0);
});
it("refuses a refund naming a correction that does not exist with 404", async () => {
  const t = await target("card");
  const correctionId = randomUUID();

  expect(await create(t.saleId, { ...ask(t.tenderId), invoiceCorrectionId: correctionId })).toEqual(
    { status: 404, json: { code: "invoice_correction.not_found", params: { correctionId } } },
  );
  expect((await effects()).refunds).toHaveLength(0);
});
it("refuses a refund naming a discarded correction with 409", async () => {
  const t = await target("card");
  const correctionId = await seededCorrection(t.saleId, "discarded");

  expect(await create(t.saleId, { ...ask(t.tenderId), invoiceCorrectionId: correctionId })).toEqual(
    {
      status: 409,
      json: {
        code: "invoice_correction.not_open",
        params: { correctionId, state: "discarded" },
      },
    },
  );
  expect((await effects()).refunds).toHaveLength(0);
});
it.each(["bad", 42, null])("refuses a malformed invoiceCorrectionId %j", async (value) => {
  const t = await target();
  expect(await create(t.saleId, { ...ask(t.tenderId), invoiceCorrectionId: value })).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "invoiceCorrectionId" } },
  });
  expect((await effects()).refunds).toHaveLength(0);
});
it("records the requesting session's device, including when it differs from the invoice's device", async () => {
  const t = await target("cash", false, EARLIER_DAY());
  const result = await create(
    t.saleId,
    ask(t.tenderId, { override: { personId: venue.adminId, pin: "1234" } }),
    venue.cookie2,
  );
  expect(result).toMatchObject({ status: 200, json: { state: "completed" } });
  const saved = await effects();
  expect(saved.refunds).toHaveLength(1);
  expect(saved.refunds[0]).toMatchObject({
    source: "device",
    deviceId: venue.device2Id,
    requestedBy: venue.operatorId,
    authorizedBy: venue.adminId,
  });
  expect(saved.drawers).toHaveLength(1);
  expect(saved.drawers[0]).toMatchObject({
    deviceId: venue.device2Id,
    tenderRefundId: result.json.id,
  });
});
it.each([
  { field: "appliedAmount", value: "2.001" },
  { field: "appliedAmount", value: "-2.00" },
  { field: "appliedAmount", value: 2 },
  { field: "tipAmount", value: null },
  { field: "reason", value: " " },
  { field: "reason", value: 5 },
  { field: "submissionId", value: "bad" },
  { field: "tenderId", value: null },
  { field: "manualConfirmed", value: [true] },
])("refuses invalid $field=$value without a refund or provider call", async ({ field, value }) => {
  const t = await target();
  expect(await create(t.saleId, { ...ask(t.tenderId), [field]: value })).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field } },
  });
  expect((await effects()).refunds).toHaveLength(0);
  expect(venue.card.refundCalls).toHaveLength(0);
});
