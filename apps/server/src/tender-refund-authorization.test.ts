import { workingOrders } from "@waitron/db";
import { staffRoles, personStaffRoles, withFoldedPersonChanges } from "@waitron/db";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  deviceProfiles,
  devices,
  floorZones,
  invoiceSeries,
  saleSettlements,
  sales,
  refunds,
  tenders,
  withTransaction,
} from "@waitron/db";
import {
  seedDevice,
  seedDeviceProfiles,
  seedNode,
  seedVenue,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createPinThrottle,
  deviceProfileAdmissionRoles,
  hashPin,
  hashSessionToken,
  persons,
  tillSessions,
  type PinAttempts,
} from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { AppError, deviceOrigin } from "@waitron/shared";
import { departments, setProfileServiceAccess } from "@waitron/venue-service";
import { withTenderRefundAuthorization } from "./tender-refund-authorization.js";
import { reserveTenderRefund } from "./tender-refund-reservation.js";
import { confineTo } from "./testing/session-holding.js";
import { noRecordFiscal } from "./testing/no-record-fiscal.js";
import type { DeviceRequestConfig } from "./trading-context.js";

import type { TenderRefundRequest } from "./tender-refund-types.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
  whileChangingOnLockRequest,
} from "./testing/watched-scrypt.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

const AT = "2026-10-16T09:00:00.000Z";
// The box's trusted clock reads the next trading day, so a tender settled at AT was received on an
// earlier day unless a case moves the clock.
const NEXT_DAY = new Date(Date.parse(AT) + 24 * 60 * 60_000);
let now: Date;
const clock = { now: () => ({ instant: now }) };
const PIN = "4567";
const PIN_HASH = hashPin(PIN);
const CAPS = ["take-cash", "hand-keyed-card-payment", "integrated-card-payment"];
const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let cfg: DeviceRequestConfig;
let profileId: string;
let personId: string;
let managerId: string;
let sessionId: string;
let attempts: PinAttempts;
let seriesId: string;
let departmentId: string;
let zones: string[];
let counter: number;

beforeEach(async () => {
  const db = store.db;
  await seedVenue(db, {
    name: "Returns",
    invoiceLocales: ["en-GB"],
  });
  const nodeId = await seedNode(db);
  const device = await seedDevice(db, { capabilities: CAPS });
  profileId = device.profileId;
  cfg = {
    nodeId,
    origin: deviceOrigin(device.deviceId),
    locale: "en-GB",
    simplifiedInvoiceLimit: null,
  };
  const people = await seedPersons(db, [
    { displayName: "Requester", role: "supervisor", pinHash: PIN_HASH },
    { displayName: "Approver", role: "manager", pinHash: PIN_HASH },
  ]);
  personId = people[0]!.id;
  managerId = people[1]!.id;
  const [session] = await db
    .insert(tillSessions)
    .values({
      personId,
      deviceId: device.deviceId,
      tokenHash: hashSessionToken(randomUUID()),
    })
    .returning();
  sessionId = session!.id;
  attempts = { throttle: createPinThrottle(), slot: `override:${device.deviceId}` };
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code: "TR", purpose: "standard" })
    .returning();
  seriesId = series!.id;
  const [department] = await db
    .insert(departments)
    .values({ name: "Dining", tradingName: "Dining" })
    .returning();
  departmentId = department!.id;
  zones = (
    await db
      .insert(floorZones)
      .values([
        { orderStart: "table", name: "Inside", departmentId },
        { orderStart: "table", name: "Outside", departmentId },
      ])
      .returning()
  ).map((row) => row.id);
  counter = 0;
  now = NEXT_DAY;
});
afterEach(async () => {
  await watchedOrder();
  vi.restoreAllMocks();
});

async function target(
  method: "cash" | "card" = "cash",
  provider = "fake",
  zoneId: string | null = zones[0]!,
  tipAmount = 0,
) {
  const db = store.db;
  const orderId = randomUUID();
  await seedWorkingOrder(db, {
    id: orderId,
    source: "device",
    deviceId: cfg.origin.deviceId,
    nodeId: cfg.nodeId,
    orderNumber: ++counter,
  });
  if (zoneId !== null)
    await db
      .update(workingOrders)
      .set({
        departmentId,
        zoneId,
        serviceMode: "ticket_then_pay",
      })
      .where(eq(workingOrders.id, orderId));
  const [sale] = await db
    .insert(sales)
    .values({
      source: "device",
      deviceId: cfg.origin.deviceId,
      nodeId: cfg.nodeId,
      seriesId,
      invoiceNumber: counter,
      workingOrderId: orderId,
      issuedAt: AT,
      issuedOffsetMinutes: 0,
      total: 1000,
      vatBreakdown: [],
      locale: "en-GB",
      invoiceLocales: ["en-GB"],
      fiscalBackend: "none",
      fiscalState: "not_applicable",
    })
    .returning();
  const [tender] = await db
    .insert(tenders)
    .values({ saleId: sale!.id, method, amount: 1000 + tipAmount, tipAmount, settledAt: AT })
    .returning();
  await db.insert(saleSettlements).values({ saleId: sale!.id, settledAt: AT });
  if (method === "card")
    await db.insert(payments).values({
      saleId: sale!.id,
      workingOrderId: orderId,
      source: "device",
      deviceId: cfg.origin.deviceId,
      provider,
      paymentRef: randomUUID(),
      state: "captured",
      amount: 1000,
    });
  return { saleId: sale!.id, tenderId: tender!.id, orderId };
}
type Target = Awaited<ReturnType<typeof target>>;
function request(tenderId: string, patch: Partial<TenderRefundRequest> = {}): TenderRefundRequest {
  return {
    submissionId: randomUUID(),
    tenderId,
    appliedAmount: "2.00",
    tipAmount: "0.00",
    reason: "Goodwill",
    ...patch,
  };
}
const operator = () => ({ personId, sessionId, attempts });
const override = () => ({ personId: managerId, pin: PIN });
async function reserve(
  t: Target,
  req = request(t.tenderId),
  config = cfg,
  op = operator(),
  cancelledBy?: string,
) {
  return withTenderRefundAuthorization(
    store.db,
    clock,
    config,
    t.saleId,
    req,
    op,
    async (tx, authorize) => {
      const authorization = await authorize(cancelledBy);
      const held = await reserveTenderRefund(
        tx,
        config,
        t.saleId,
        req,
        { requestedBy: op.personId, authorizedBy: authorization.authorizedBy },
        AT,
        noRecordFiscal(store.db, config.origin.deviceId, AT),
      );
      return { ...held, authorization };
    },
  );
}
const rows = () => store.db.select().from(refunds);
async function refused(
  t: Target,
  code: string,
  req = request(t.tenderId),
  config = cfg,
  op = operator(),
) {
  await expect(reserve(t, req, config, op)).rejects.toMatchObject({ code });
  expect(await rows()).toEqual([]);
}
const role = (value: "staff" | "supervisor") => setBuiltInRoleForTest(store.db, personId, value);
const capabilities = (value: string[]) =>
  store.db
    .update(deviceProfiles)
    .set({ capabilities: value })
    .where(eq(deviceProfiles.id, profileId));
async function scope(allowed: string[]) {
  await withTransaction(store.db, (tx) =>
    setProfileServiceAccess(tx, profileId, {
      departmentId,
      allowedZoneIds: allowed,
      startingZoneId: allowed[0]!,
    }),
  );
}

describe("settled-tender refund authorization before reservation", () => {
  it("does not reserve after the session ended", async () => {
    const t = await target();
    await store.db.update(tillSessions).set({ endedAt: AT }).where(eq(tillSessions.id, sessionId));
    await refused(t, "session.required");
  });
  it("records the operator's own authority before a cash reservation", async () => {
    const t = await target();
    const originals = await store.db.select().from(sales);
    const paid = await store.db.select().from(tenders);
    expect(await reserve(t)).toMatchObject({
      authorization: { authorizedBy: personId, viaOverride: false },
      refund: { state: "pending", requestedBy: personId, authorizedBy: personId },
    });
    expect(await store.db.select().from(sales)).toEqual(originals);
    expect(await store.db.select().from(tenders)).toEqual(paid);
  });
  it.each(["session", "person", "device"] as const)(
    "rejects a mismatched %s identity",
    async (part) => {
      const t = await target();
      const op = {
        ...operator(),
        ...(part === "session"
          ? { sessionId: randomUUID() }
          : part === "person"
            ? { personId: managerId }
            : {}),
      };
      const config =
        part === "device"
          ? {
              ...cfg,
              origin: deviceOrigin((await seedDevice(store.db)).deviceId),
            }
          : cfg;
      await refused(t, "session.required", request(t.tenderId), config, op);
    },
  );
  it.each(["disabled", "deleted"] as const)("rejects a %s device", async (kind) => {
    const t = await target();
    await store.db
      .update(devices)
      .set({ active: false, ...(kind === "deleted" && { deletedAt: AT }) })
      .where(eq(devices.id, cfg.origin.deviceId));
    await refused(t, "device.unauthorized");
  });
  it("rejects a retired profile", async () => {
    const t = await target();
    await store.db
      .update(deviceProfiles)
      .set({ retiredAt: AT })
      .where(eq(deviceProfiles.id, profileId));
    await refused(t, "device.unauthorized");
  });
  it.each(["suspended", "pending"] as const)(
    "rejects a %s operator with a surviving session",
    async (status) => {
      const t = await target();
      await store.db
        .update(persons)
        .set(withFoldedPersonChanges({ status }))
        .where(eq(persons.id, personId));
      await refused(t, "device_profile.not_admitted");
    },
  );
  it("rechecks the current profile's operator admission", async () => {
    const t = await target();
    await store.db
      .delete(deviceProfileAdmissionRoles)
      .where(eq(deviceProfileAdmissionRoles.deviceProfileId, profileId));
    await refused(t, "device_profile.not_admitted");
  });
  it("ignores an unused wrong PIN for an operator with sale.refund", async () => {
    const t = await target();
    for (let n = 0; n < 4; n++) attempts.throttle.recordFailure(attempts.slot, managerId);
    watchDerivationsAndLock(store.db, "wrong");
    const result = await reserve(
      t,
      request(t.tenderId, { override: { personId: managerId, pin: "wrong" } }),
    );
    expect(result.refund.authorizedBy).toBe(personId);
    expect(watchedDerivationCount()).toBe(0);
    expect(await watchedOrder()).toEqual([]);
    expect(attempts.throttle.wouldRefuse(attempts.slot, managerId)).toBe(true);
  });
  it.each(["wrong", "suspended", "no-permission"] as const)(
    "rejects a %s approving PIN without a reservation",
    async (kind) => {
      const t = await target();
      await role("staff");
      if (kind === "suspended")
        await store.db
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, managerId));
      else if (kind === "no-permission") await setBuiltInRoleForTest(store.db, managerId, "staff");
      await refused(
        t,
        kind === "no-permission" ? "authorization.not_permitted" : "pin.invalid",
        request(t.tenderId, {
          override: { personId: managerId, pin: kind === "wrong" ? "wrong" : PIN },
        }),
      );
    },
  );
  it("enforces the shared PIN throttle", async () => {
    const t = await target();
    await role("staff");
    for (let n = 0; n < 4; n++) attempts.throttle.recordFailure(attempts.slot, managerId);
    await refused(t, "pin.throttled", request(t.tenderId, { override: override() }));
  });
  it.each(["cash", "manual", "connected"] as const)(
    "requires the current device's %s tender capability",
    async (kind) => {
      const t = await target(
        kind === "cash" ? "cash" : "card",
        kind === "manual" ? "manual" : "fake",
      );
      const cap =
        kind === "cash"
          ? "take-cash"
          : kind === "manual"
            ? "hand-keyed-card-payment"
            : "integrated-card-payment";
      await capabilities(CAPS.filter((entry) => entry !== cap));
      await refused(
        t,
        kind === "cash" ? "device.cash_not_allowed" : "device.forbidden_action",
        request(t.tenderId, { manualConfirmed: true, override: override() }),
      );
    },
  );
  it("does not turn a shared kitchen display into a refund terminal", async () => {
    const t = await target();
    const [shared] = await seedDeviceProfiles(store.db, {
      name: "Shared display",
      formFactor: "kds",
      capabilities: CAPS,
    });
    await store.db
      .update(devices)
      .set({ deviceProfileId: shared!.id })
      .where(eq(devices.id, cfg.origin.deviceId));
    await refused(t, "device.forbidden_action");
  });
  it("a standalone terminal's refund needs no PIN from an operator with sale.refund", async () => {
    const t = await target("card", "manual");
    expect(await reserve(t, request(t.tenderId, { manualConfirmed: true }))).toMatchObject({
      refund: { authorizedBy: personId, manual: true },
      authorization: { viaOverride: false },
    });
  });
  it("a standalone terminal cannot use saved cancellation authority instead of a fresh PIN", async () => {
    const t = await target("card", "manual");
    await role("staff");
    await expect(
      reserve(t, request(t.tenderId, { manualConfirmed: true }), cfg, operator(), managerId),
    ).rejects.toMatchObject({ code: "authorization.not_permitted" });
    expect(await rows()).toEqual([]);
  });
  it("saved cancellation authority does not rescue an explicitly unqualified approving PIN", async () => {
    const t = await target();
    await role("staff");
    await expect(
      reserve(
        t,
        request(t.tenderId, { override: { personId, pin: PIN } }),
        cfg,
        operator(),
        managerId,
      ),
    ).rejects.toMatchObject({ code: "authorization.not_permitted" });
    expect(await rows()).toEqual([]);
  });
  it("a standalone terminal needs handover confirmation", async () => {
    const t = await target("card", "manual");
    await refused(t, "management.request_invalid", request(t.tenderId, { override: override() }));
  });
  it.each(["wrong", "suspended", "no-permission"] as const)(
    "a standalone-terminal confirmer with %s credentials cannot approve",
    async (kind) => {
      const t = await target("card", "manual");
      await role("staff");
      if (kind === "suspended")
        await store.db
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, managerId));
      else if (kind === "no-permission") await setBuiltInRoleForTest(store.db, managerId, "staff");
      await refused(
        t,
        kind === "no-permission" ? "authorization.not_permitted" : "pin.invalid",
        request(t.tenderId, {
          manualConfirmed: true,
          override: { personId: managerId, pin: kind === "wrong" ? "wrong" : PIN },
        }),
      );
    },
  );
  it("a fallback standalone-terminal PIN is not checked a second time", async () => {
    const t = await target("card", "manual");
    await role("staff");
    watchDerivationsAndLock(store.db, PIN, () =>
      withTransaction(store.db, async (tx) => {
        await tx
          .update(persons)
          .set(withFoldedPersonChanges({ locale: "es" }))
          .where(eq(persons.id, managerId));
      }),
    );
    expect(
      (await reserve(t, request(t.tenderId, { manualConfirmed: true, override: override() })))
        .refund.authorizedBy,
    ).toBe(managerId);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
  });
  it("a connected refund does not require a PIN for an authorized operator", async () => {
    const t = await target("card");
    expect((await reserve(t)).refund).toMatchObject({
      authorizedBy: personId,
      manual: false,
      provider: "fake",
    });
  });
  it("rejects a disallowed original sale zone", async () => {
    const t = await target("cash", "fake", zones[1]!);
    await scope([zones[0]!]);
    await refused(t, "service_zone.not_allowed");
  });
  it("allows a permitted zone and a genuinely zone-less source", async () => {
    await scope([zones[0]!]);
    expect((await reserve(await target())).refund.state).toBe("pending");
    expect((await reserve(await target("cash", "fake", null))).refund.state).toBe("pending");
  });
  it("rechecks the device binding when waiting for the transaction", async () => {
    const t = await target();
    await expect(
      whileChangingOnLockRequest(
        store.db,
        async (tx) => {
          await tx
            .update(devices)
            .set({ active: false })
            .where(eq(devices.id, cfg.origin.deviceId));
        },
        () => reserve(t),
      ),
    ).rejects.toMatchObject({ code: "device.unauthorized" });
    expect(await rows()).toEqual([]);
  });
  it("rechecks the zone scope while the PIN is derived", async () => {
    const t = await target("cash", "fake", zones[1]!);
    await role("staff");
    watchDerivationsAndLock(store.db, PIN, () => scope([zones[0]!]));
    await refused(t, "service_zone.not_allowed", request(t.tenderId, { override: override() }));
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
  });
  it("rolls authorization and reservation back when the remaining command fails", async () => {
    const t = await target();
    await expect(
      withTenderRefundAuthorization(
        store.db,
        clock,
        cfg,
        t.saleId,
        request(t.tenderId),
        operator(),
        async (tx, authorize) => {
          const authorization = await authorize();
          await reserveTenderRefund(
            tx,
            cfg,
            t.saleId,
            request(t.tenderId),
            { requestedBy: personId, authorizedBy: authorization.authorizedBy },
            AT,
            noRecordFiscal(store.db, cfg.origin.deviceId, AT),
          );
          throw new AppError("payment.provider_unknown", { providerId: "unavailable" });
        },
      ),
    ).rejects.toMatchObject({ code: "payment.provider_unknown" });
    expect(await rows()).toEqual([]);
  });
  it("does not require an approver to sign in on the requesting profile", async () => {
    const t = await target();
    await role("staff");
    await store.db
      .delete(deviceProfileAdmissionRoles)
      .where(eq(deviceProfileAdmissionRoles.deviceProfileId, profileId));
    const [job] = await store.db.insert(staffRoles).values({ name: "Refund operator" }).returning();
    await store.db.insert(personStaffRoles).values({ personId, staffRoleId: job!.id });
    await store.db
      .insert(deviceProfileAdmissionRoles)
      .values({ deviceProfileId: profileId, staffRoleId: job!.id });
    expect(
      (await reserve(t, request(t.tenderId, { override: override() }))).refund.authorizedBy,
    ).toBe(managerId);
  });
  it("shares the PIN attempt turn across simultaneous refund requests", async () => {
    const t = await target();
    await role("staff");
    for (let n = 0; n < 3; n++) attempts.throttle.recordFailure(attempts.slot, managerId);
    watchDerivationsAndLock(store.db, "wrong");
    const results = await Promise.allSettled(
      [1, 2].map(() =>
        reserve(t, request(t.tenderId, { override: { personId: managerId, pin: "wrong" } })),
      ),
    );
    expect(results).toEqual([
      { status: "rejected", reason: expect.objectContaining({ code: "pin.invalid" }) },
      { status: "rejected", reason: expect.objectContaining({ code: "pin.throttled" }) },
    ]);
    expect(watchedDerivationCount()).toBe(1);
    expect(await watchedOrder()).toEqual([]);
    expect(await rows()).toEqual([]);
  });
  it.each(["session", "operator", "approver", "permission", "profile"] as const)(
    "rechecks %s authority after the PIN check",
    async (change) => {
      const t = await target();
      await role("staff");
      watchDerivationsAndLock(store.db, PIN, () =>
        withTransaction(store.db, async (tx) => {
          if (change === "session")
            await tx
              .update(tillSessions)
              .set({ endedAt: AT })
              .where(eq(tillSessions.id, sessionId));
          if (change === "operator")
            await tx
              .update(persons)
              .set(withFoldedPersonChanges({ status: "suspended" }))
              .where(eq(persons.id, personId));
          if (change === "approver")
            await tx
              .update(persons)
              .set(withFoldedPersonChanges({ status: "suspended" }))
              .where(eq(persons.id, managerId));
          if (change === "permission") await setBuiltInRoleForTest(tx, managerId, "staff");
          if (change === "profile") {
            const [replacement] = await seedDeviceProfiles(tx, {
              name: "Cash refused",
              formFactor: "pos",
              capabilities: [],
            });
            await tx
              .update(devices)
              .set({ deviceProfileId: replacement!.id })
              .where(eq(devices.id, cfg.origin.deviceId));
          }
        }),
      );
      const codes = {
        session: "session.required",
        operator: "device_profile.not_admitted",
        approver: "pin.invalid",
        permission: "authorization.not_permitted",
        profile: "device.cash_not_allowed",
      };
      await refused(t, codes[change], request(t.tenderId, { override: override() }));
      const order = await watchedOrder();
      expect(order.slice(0, 2)).toEqual(["writer", "derived"]);
    },
  );
  it("reads the current source zone after a PIN check", async () => {
    const t = await target();
    await role("staff");
    await scope([zones[0]!]);
    watchDerivationsAndLock(store.db, PIN, () =>
      withTransaction(store.db, async (tx) => {
        await tx
          .update(workingOrders)
          .set({ zoneId: zones[1]! })
          .where(eq(workingOrders.id, t.orderId));
      }),
    );
    await refused(t, "service_zone.not_allowed", request(t.tenderId, { override: override() }));
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
  });
  it("rechecks authority on a fully refunded cash replay", async () => {
    const t = await target();
    const req = request(t.tenderId, { appliedAmount: "10.00" });
    const original = await reserve(t, req);
    await store.db
      .update(refunds)
      .set({ state: "completed", completedAt: AT })
      .where(eq(refunds.id, original.refund.id));
    expect(await reserve(t, req)).toMatchObject({
      replayed: true,
      refund: { id: original.refund.id, state: "completed" },
    });
    await role("staff");
    await expect(reserve(t, req)).rejects.toMatchObject({ code: "authorization.not_permitted" });
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({
      id: original.refund.id,
      state: "completed",
      appliedAmount: 1000,
    });
  });
});

describe("who may refund a settled tender", () => {
  it("derives no key for an approver's PIN sent with a card refund the person may make themselves", async () => {
    const t = await target("card");
    await role("staff");
    watchDerivationsAndLock(store.db, PIN);
    const result = await reserve(t, request(t.tenderId, { override: override() }));
    expect(result.refund.authorizedBy).toBe(personId);
    expect(watchedDerivationCount()).toBe(0);
  });
  it("checks an approver's PIN ahead of the write lock for a person holding sale.refund but not payment.take", async () => {
    const t = await target("card");
    await confineTo(store.db, personId, ["sale.refund"]);
    watchDerivationsAndLock(store.db, PIN, () =>
      withTransaction(store.db, async (tx) => {
        await tx
          .update(persons)
          .set(withFoldedPersonChanges({ locale: "es" }))
          .where(eq(persons.id, managerId));
      }),
    );
    const result = await reserve(t, request(t.tenderId, { override: override() }));
    expect(result.refund.authorizedBy).toBe(managerId);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
  });
  it("lets a person who takes payments refund yesterday's card payment to the card, with no PIN", async () => {
    const t = await target("card");
    await role("staff");
    expect(await reserve(t)).toMatchObject({
      authorization: { authorizedBy: personId, viaOverride: false },
      refund: { method: "card", requestedBy: personId, authorizedBy: personId },
    });
  });
  it("refuses to refund in cash an earlier day's cash payment, with no PIN, to a person without the cash permission", async () => {
    const t = await target();
    await role("staff");
    await expect(reserve(t)).rejects.toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    expect(await rows()).toEqual([]);
  });
  it("refunds in cash an earlier day's cash payment on a holder's PIN, naming the holder", async () => {
    const t = await target();
    await role("staff");
    expect(await reserve(t, request(t.tenderId, { override: override() }))).toMatchObject({
      authorization: { authorizedBy: managerId, viaOverride: true },
      refund: { method: "cash", requestedBy: personId, authorizedBy: managerId },
    });
  });
  it("requires a holder's PIN only for the part that returns today's cash tip", async () => {
    now = new Date(Date.parse(AT) + 60 * 60_000);
    const t = await target("cash", "fake", zones[0]!, 100);
    await role("staff");
    const req = request(t.tenderId, { appliedAmount: "0.00", tipAmount: "1.00" });
    await expect(reserve(t, req)).rejects.toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    expect(await rows()).toEqual([]);
    const meal = await target("cash", "fake", zones[0]!, 100);
    expect(await reserve(meal)).toMatchObject({ refund: { authorizedBy: personId } });
    expect(await reserve(t, { ...req, override: override() })).toMatchObject({
      refund: { authorizedBy: managerId, requestedBy: personId },
    });
  });
  it("judges a cash payment's trading day on the box's trusted clock, not the computer's", async () => {
    now = new Date(Date.parse(AT) + 60 * 60_000);
    const t = await target();
    await role("staff");
    expect(await reserve(t)).toMatchObject({
      refund: { method: "cash", authorizedBy: personId },
    });
  });
});
