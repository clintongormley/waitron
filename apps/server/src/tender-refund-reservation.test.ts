import { returnedCollection } from "./testing/returned-collection.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq, isNotNull, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  handoverActivations,
  handoverPaymentDifferences,
  refunds,
  billPayments,
  invoiceSeries,
  saleSettlements,
  sales,
  saleVoids,
  tenders,
  withTransaction,
} from "@waitron/db";
import {
  seedPerson,
  seedDevice,
  seedNode,
  seedVenue,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { PAYMENTS_MIGRATIONS, payments } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { deviceOrigin } from "@waitron/shared";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TenderRefundReservationRequest } from "./tender-refund-types.js";
import { reserveTenderRefund } from "./tender-refund-reservation.js";
import { noRecordFiscal } from "./testing/no-record-fiscal.js";

const AT = "2026-10-16T08:00:00.000Z";
const ACTOR = {
  requestedBy: "cccccccc-0000-4000-8000-000000000001",
  authorizedBy: "cccccccc-0000-4000-8000-000000000002",
};
const store = useVenueDb({
  migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS],
  resetPerTest: true,
});
let cfg: DeviceRequestConfig;
let seriesId: string;
let orderId: string;
let number: number;
beforeEach(async () => {
  const db = store.db;
  await seedVenue(db, {
    name: "Refund venue",
    invoiceLocales: ["en-GB"],
  });

  await seedActors(db);
  const nodeId = await seedNode(db);
  const { deviceId } = await seedDevice(db);
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code: "TR", purpose: "standard" })
    .returning();
  seriesId = series!.id;
  const order = await seedWorkingOrder(db, { source: "device", deviceId, nodeId, orderNumber: 1 });
  orderId = order.id;
  cfg = {
    nodeId,
    origin: deviceOrigin(deviceId),
    locale: "en-GB",
    simplifiedInvoiceLimit: null,
  };
  number = 0;
});

async function seedActors(db: typeof store.db) {
  await seedPerson(db, { id: ACTOR.requestedBy, displayName: "Refund operator" });
  await seedPerson(db, { id: ACTOR.authorizedBy, displayName: "Refund authorizer" });
}

async function paid(
  method: typeof tenders.$inferInsert.method = "cash",
  options: {
    bill?: boolean;
    provider?: string;
    state?: typeof payments.$inferInsert.state;
    saleId?: string;
    settle?: boolean;
    total?: number;
    netApplied?: number;
    collection?: boolean;
    captured?: number;
  } = {},
) {
  const sale =
    options.saleId === undefined
      ? (
          await store.db
            .insert(sales)
            .values({
              workingOrderId: options.collection ? orderId : null,
              source: "device",
              deviceId: cfg.origin.deviceId,
              nodeId: cfg.nodeId,
              seriesId,
              invoiceNumber: ++number,
              issuedAt: AT,
              issuedOffsetMinutes: 0,
              total: options.total ?? options.netApplied ?? 1000,
              vatBreakdown: [],
              locale: "en-GB",
              invoiceLocales: ["en-GB"],
              fiscalBackend: options.collection ? "verifactu" : "none",
              fiscalState: options.collection ? "recorded" : "not_applicable",
            })
            .returning()
        )[0]!
      : { id: options.saleId };
  let billPaymentId: string | null = null;
  if (options.bill) {
    const [billPayment] = await store.db
      .insert(billPayments)
      .values({
        workingOrderId: orderId,
        submissionId: randomUUID(),
        fingerprint: "paid",
        kind: "contribution",
        method: method as "cash" | "card",
        applied: 1000,
        tip: 100,
        state: "received",
        source: "device",
        deviceId: cfg.origin.deviceId,
        requestedBy: ACTOR.requestedBy,
        receivedAt: AT,
      })
      .returning();
    billPaymentId = billPayment!.id;
  }
  const [tender] = await store.db
    .insert(tenders)
    .values({
      saleId: sale!.id,
      method,
      amount: (options.netApplied ?? 1000) + (options.collection ? 0 : 100),
      tipAmount: options.collection ? 0 : 100,
      settledAt: AT,
      billPaymentId,
    })
    .returning();
  if (options.saleId === undefined && options.settle !== false)
    await store.db.insert(saleSettlements).values({ saleId: sale!.id, settledAt: AT });
  const capture =
    method !== "card"
      ? undefined
      : (
          await store.db
            .insert(payments)
            .values({
              saleId: sale!.id,
              billPaymentId,
              workingOrderId: orderId,
              source: "device",
              deviceId: cfg.origin.deviceId,
              provider: options.provider ?? "fake",
              paymentRef: randomUUID(),
              externalRef: randomUUID(),
              state: options.state ?? "captured",
              amount: options.captured ?? 1100,
              cardLast4: "0042",
            })
            .returning()
        )[0]!;
  return { saleId: sale!.id, tenderId: tender!.id, billPaymentId, capture };
}
function request(
  tenderId: string,
  patch: Partial<TenderRefundReservationRequest> = {},
): TenderRefundReservationRequest {
  return {
    submissionId: randomUUID(),
    tenderId,
    appliedAmount: "2.00",
    tipAmount: "0.00",
    reason: "Goodwill",
    ...patch,
  };
}
const reserve = (saleId: string, req: TenderRefundReservationRequest, config = cfg) =>
  withTransaction(store.db, (tx) =>
    reserveTenderRefund(
      tx,
      config,
      saleId,
      req,
      ACTOR,
      AT,
      noRecordFiscal(store.db, cfg.origin.deviceId, AT),
    ),
  );
const rows = () => store.db.select().from(refunds).where(isNotNull(refunds.saleId));
async function prior(
  target: Awaited<ReturnType<typeof paid>>,
  patch: Partial<typeof refunds.$inferInsert> = {},
) {
  return (
    await store.db
      .insert(refunds)
      .values({
        saleId: target.saleId,
        tenderId: target.tenderId,
        submissionId: randomUUID(),
        fingerprint: "older",
        appliedAmount: 300,
        tipAmount: 0,
        reason: "Older return",
        ...ACTOR,
        source: "device",
        deviceId: cfg.origin.deviceId,
        nodeId: cfg.nodeId,
        method: target.capture === undefined ? "cash" : "card",
        provider: target.capture?.provider,
        providerPaymentRef: target.capture?.paymentRef,
        state: "completed",
        createdAt: AT,
        completedAt: AT,
        ...patch,
      })
      .returning()
  )[0]!;
}

describe("settled-tender reservation inside the caller's transaction", () => {
  it("can reserve all the retained receipt after its earlier provider refund", async () => {
    const target = await paid("card", { bill: true, captured: 1500, state: "partially_refunded" });
    await store.db.insert(paymentRefunds).values({
      paymentId: target.capture!.id,
      providerRefundRef: "before-retention",
      amount: 400,
      state: "succeeded",
    });
    const result = await reserve(
      target.saleId,
      request(target.tenderId, { appliedAmount: "10.00", tipAmount: "1.00" }),
    );
    expect(result).toMatchObject({
      refund: { state: "pending", appliedAmount: 1000, tipAmount: 100 },
    });
    expect(await rows()).toMatchObject([{ appliedAmount: 1000, tipAmount: 100 }]);
  });

  it("stores cents and provenance without changing the invoice, tender, settlement or provider rows", async () => {
    const target = await paid();
    const snapshot = {
      sales: await store.db.select().from(sales),
      tenders: await store.db.select().from(tenders),
      settlements: await store.db.select().from(saleSettlements),
      captures: await store.db.select().from(payments),
    };
    const req = request(target.tenderId);
    const result = await reserve(target.saleId, req);
    expect(result.replayed).toBe(false);
    expect(result.refund).toMatchObject({
      saleId: target.saleId,
      tenderId: target.tenderId,
      submissionId: req.submissionId,
      appliedAmount: 200,
      tipAmount: 0,
      reason: "Goodwill",
      ...ACTOR,
      source: "device",
      deviceId: cfg.origin.deviceId,
      nodeId: cfg.nodeId,
      method: "cash",
      manual: false,
      provider: null,
      providerPaymentRef: null,
      state: "pending",
      createdAt: AT,
      completedAt: null,
      sentAt: null,
      sendCount: 0,
    });
    expect(result.refund.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.refund.fingerprint).not.toBe("");
    expect(await rows()).toEqual([result.refund]);
    expect(await store.db.select().from(sales)).toEqual(snapshot.sales);
    expect(await store.db.select().from(tenders)).toEqual(snapshot.tenders);
    expect(await store.db.select().from(saleSettlements)).toEqual(snapshot.settlements);
    expect(await store.db.select().from(payments)).toEqual(snapshot.captures);
  });

  it("replays normalized amounts/reason without storing credentials or reserving twice", async () => {
    const target = await paid();
    const req = request(target.tenderId, {
      appliedAmount: "02",
      reason: "  Goodwill  ",
      override: { personId: ACTOR.authorizedBy, pin: "4321" },
    });
    const first = await reserve(target.saleId, req);
    const second = await reserve(target.saleId, {
      ...req,
      appliedAmount: "2.0",
      reason: "Goodwill",
      override: { personId: ACTOR.requestedBy, pin: "9999" },
    });
    expect(second).toEqual({ refund: first.refund, replayed: true });
    expect(first.refund).not.toHaveProperty("override");
    expect(first.refund).not.toHaveProperty("pin");
    expect(await rows()).toHaveLength(1);
  });

  it.each([
    { appliedAmount: "3.00" },
    { tipAmount: "1.00" },
    { reason: "Different" },
    { manualConfirmed: true },
  ])("refuses reused submission identity with changed request %j", async (patch) => {
    const target = await paid();
    const req = request(target.tenderId);
    await reserve(target.saleId, req);
    await expect(reserve(target.saleId, { ...req, ...patch })).rejects.toMatchObject({
      code: "submission.id_reused",
    });
    expect(await rows()).toHaveLength(1);
  });

  it("does not replay a submission against a different tender", async () => {
    const target = await paid("cash", { settle: false, total: 2000 });
    const [other] = await store.db
      .insert(tenders)
      .values({ saleId: target.saleId, method: "cash", amount: 1000, settledAt: AT })
      .returning();
    await store.db.insert(saleSettlements).values({ saleId: target.saleId, settledAt: AT });
    const req = request(target.tenderId);
    await reserve(target.saleId, req);
    await expect(reserve(target.saleId, { ...req, tenderId: other!.id })).rejects.toMatchObject({
      code: "submission.id_reused",
    });
  });

  it("replays a terminal attempt without making a new reservation", async () => {
    const target = await paid();
    const req = request(target.tenderId);
    const first = await reserve(target.saleId, req);
    await store.db
      .update(refunds)
      .set({ state: "failed", failedAt: AT })
      .where(eq(refunds.id, first.refund.id));
    expect((await reserve(target.saleId, req)).refund.state).toBe("failed");
    expect(await rows()).toHaveLength(1);
  });

  it("canonicalizes submission and tender UUIDs before replay matching", async () => {
    const target = await paid();
    const req = request(target.tenderId);
    const first = await reserve(target.saleId, req);
    expect(
      await reserve(target.saleId, {
        ...req,
        submissionId: req.submissionId.toUpperCase(),
        tenderId: req.tenderId.toUpperCase(),
      }),
    ).toEqual({ refund: first.refund, replayed: true });
  });

  it("keeps the same submission key independent across different sales", async () => {
    const first = await paid();
    const second = await paid();
    const req = request(first.tenderId);
    const a = await reserve(first.saleId, req);
    const b = await reserve(second.saleId, { ...req, tenderId: second.tenderId });
    expect(a.refund.id).not.toBe(b.refund.id);
    expect(await rows()).toHaveLength(2);
  });

  it("replays a completed attempt without consuming the remaining balance", async () => {
    const target = await paid();
    const req = request(target.tenderId);
    const first = await reserve(target.saleId, req);
    await store.db
      .update(refunds)
      .set({ state: "completed", completedAt: AT })
      .where(eq(refunds.id, first.refund.id));
    const replay = await reserve(target.saleId, req);
    expect(replay.replayed).toBe(true);
    expect(replay.refund).toMatchObject({
      id: first.refund.id,
      state: "completed",
      appliedAmount: 200,
    });
    expect(await rows()).toHaveLength(1);
  });

  it("serializes competing submissions and refuses the second even if some money remains", async () => {
    const target = await paid();
    const answers = await Promise.allSettled([
      reserve(target.saleId, request(target.tenderId)),
      reserve(target.saleId, request(target.tenderId)),
    ]);
    expect(answers.filter((answer) => answer.status === "fulfilled")).toHaveLength(1);
    expect(answers.find((answer) => answer.status === "rejected")).toMatchObject({
      reason: { code: "tender.refund_in_progress" },
    });
    expect(await rows()).toHaveLength(1);
  });

  it("rolls the reservation back with the caller's failed transaction", async () => {
    const target = await paid();
    await expect(
      withTransaction(store.db, async (tx) => {
        await reserveTenderRefund(
          tx,
          cfg,
          target.saleId,
          request(target.tenderId),
          ACTOR,
          AT,
          noRecordFiscal(store.db, cfg.origin.deviceId, AT),
        );
        throw new Error("caller failed");
      }),
    ).rejects.toThrow("caller failed");
    expect(await rows()).toEqual([]);
  });

  it.each([
    ["appliedAmount", "-1"],
    ["appliedAmount", "1.001"],
    ["appliedAmount", "1e2"],
    ["appliedAmount", "1000000000000.00"],
    ["appliedAmount", null],
    ["appliedAmount", ["2"]],
    ["tipAmount", "-0.01"],
    ["tipAmount", "0.001"],
    ["reason", "  "],
    ["reason", "x".repeat(501)],
    ["submissionId", "same"],
    ["tenderId", "missing"],
    ["manualConfirmed", "true"],
  ])("refuses malformed %s before writing", async (field, value) => {
    const target = await paid();
    await expect(
      reserve(target.saleId, {
        ...request(target.tenderId),
        [field]: value,
      } as TenderRefundReservationRequest),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field } });
    expect(await rows()).toEqual([]);
  });

  it("refuses a zero total", async () => {
    const target = await paid();
    await expect(
      reserve(target.saleId, request(target.tenderId, { appliedAmount: "0" })),
    ).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "appliedAmount" },
    });
  });
  it("refuses a combined amount beyond the money bound", async () => {
    const target = await paid();
    await expect(
      reserve(
        target.saleId,
        request(target.tenderId, { appliedAmount: "999999999999.99", tipAmount: "0.01" }),
      ),
    ).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "appliedAmount" },
    });
  });

  it("reserves a cash refund with no confirmation", async () => {
    const target = await paid();
    const req = request(target.tenderId);
    expect(req).not.toHaveProperty("cashConfirmed");
    const result = await reserve(target.saleId, req);
    expect(result.replayed).toBe(false);
    expect(await rows()).toHaveLength(1);
  });

  it.each(["unpaid", "voided", "unsupported", "wrong-tender"])(
    "refuses %s sales/tenders",
    async (kind) => {
      const target = await paid(kind === "unsupported" ? "voucher" : "cash", {
        settle: kind !== "unpaid",
      });
      if (kind === "voided")
        await store.db
          .insert(saleVoids)
          .values({ saleId: target.saleId, reason: "Void", voidedAt: AT });
      const req = request(kind === "wrong-tender" ? randomUUID() : target.tenderId);
      await expect(reserve(target.saleId, req)).rejects.toMatchObject({
        code: "tender.refund_unavailable",
      });
      expect(await rows()).toEqual([]);
    },
  );

  it.each([
    { appliedAmount: "10.01" },
    { appliedAmount: "5.00", tipAmount: "1.00" },
    { appliedAmount: "9.99", tipAmount: "0.01" },
    { appliedAmount: "10.00", tipAmount: "1.01" },
  ])("enforces applied and tip ceilings %j", async (patch) => {
    const target = await paid();
    await expect(reserve(target.saleId, request(target.tenderId, patch))).rejects.toMatchObject({
      code: "tender.refund_exceeds_payment",
      params: { tenderId: target.tenderId, applied: "10.00", tip: "1.00" },
    });
    expect(await rows()).toEqual([]);
  });

  it.each([
    ["part of", "0.50", 50],
    ["the whole of", "1.00", 100],
  ])("permits the full applied remainder with %s its tip", async (_, tip, tipAmount) => {
    const target = await paid();
    await prior(target);
    const result = await reserve(
      target.saleId,
      request(target.tenderId, { appliedAmount: "7.00", tipAmount: tip }),
    );
    expect(result.refund).toMatchObject({ appliedAmount: 700, tipAmount });
  });
  it("permits returning a tip after all applied money was returned", async () => {
    const target = await paid();
    await prior(target, { appliedAmount: 1000 });
    expect(
      (
        await reserve(
          target.saleId,
          request(target.tenderId, { appliedAmount: "0.00", tipAmount: "1.00" }),
        )
      ).refund,
    ).toMatchObject({ appliedAmount: 0, tipAmount: 100 });
  });
  it("does not spend completed reservations and releases failed reservations", async () => {
    const target = await paid();
    await prior(target, { appliedAmount: 800 });
    await prior(target, { appliedAmount: 200, state: "failed", completedAt: null, failedAt: AT });
    await expect(
      reserve(target.saleId, request(target.tenderId, { appliedAmount: "2.01" })),
    ).rejects.toMatchObject({ code: "tender.refund_exceeds_payment" });
    expect((await reserve(target.saleId, request(target.tenderId))).refund.appliedAmount).toBe(200);
  });

  it.each([false, true])(
    "reserves the original direct/bill-linked capture (bill=%s)",
    async (bill) => {
      const target = await paid("card", { bill });
      const answer = await reserve(target.saleId, request(target.tenderId));
      expect(answer.refund).toMatchObject({
        method: "card",
        manual: false,
        provider: "fake",
        providerPaymentRef: target.capture!.paymentRef,
        state: "pending",
        sentAt: null,
        sendCount: 0,
      });
      expect(await store.db.select().from(paymentRefunds)).toEqual([]);
    },
  );

  it("reserves independent mixed-card tenders through their bill-payment associations", async () => {
    const first = await paid("card", { bill: true, settle: false, total: 2000 });
    const second = await paid("card", { bill: true, saleId: first.saleId });
    await store.db.insert(saleSettlements).values({ saleId: first.saleId, settledAt: AT });
    const a = await reserve(first.saleId, request(first.tenderId));
    const b = await reserve(first.saleId, request(second.tenderId));
    expect(a.refund.providerPaymentRef).toBe(first.capture!.paymentRef);
    expect(b.refund.providerPaymentRef).toBe(second.capture!.paymentRef);
  });

  it("refuses a capture already reserved by another tender's pending row", async () => {
    const target = await paid("card");
    const other = await paid("card");
    await prior(other, {
      state: "pending",
      completedAt: null,
      providerPaymentRef: target.capture!.paymentRef,
    });
    await expect(reserve(target.saleId, request(target.tenderId))).rejects.toMatchObject({
      code: "tender.refund_in_progress",
    });
    expect(await rows()).toHaveLength(1);
  });

  it("does not double-subtract completed ledger returns mirrored by provider evidence", async () => {
    const target = await paid("card", { state: "partially_refunded" });
    await prior(target, { providerRefundRef: "already-returned" });
    await store.db.insert(paymentRefunds).values({
      paymentId: target.capture!.id,
      amount: 300,
      state: "succeeded",
      providerRefundRef: "already-returned",
    });
    const before = await store.db.select().from(payments);
    const refund = await reserve(
      target.saleId,
      request(target.tenderId, { appliedAmount: "7.00", tipAmount: "1.00" }),
    );
    expect(refund.refund).toMatchObject({ appliedAmount: 700, tipAmount: 100 });
    expect(await store.db.select().from(payments)).toEqual(before);
    expect(await store.db.select().from(paymentRefunds)).toHaveLength(1);
  });

  it("does not subtract pre-invoice returns already netted into the original bill tender", async () => {
    const target = await paid("card", { bill: true, state: "partially_refunded", netApplied: 700 });
    await store.db.insert(refunds).values({
      billPaymentId: target.billPaymentId!,
      ...billRefundFields(store.db, cfg.nodeId, target.billPaymentId!),
      submissionId: randomUUID(),
      fingerprint: "old",
      appliedAmount: 300,
      tipAmount: 0,
      reason: "Before invoice",
      ...ACTOR,
      source: "device",
      deviceId: cfg.origin.deviceId,
      state: "completed",
      completedAt: AT,
      providerRefundRef: "preinvoice",
    });
    await store.db.insert(paymentRefunds).values({
      paymentId: target.capture!.id,
      amount: 300,
      state: "succeeded",
      providerRefundRef: "preinvoice",
    });
    const before = await store.db.select().from(billPayments);
    const refund = await reserve(
      target.saleId,
      request(target.tenderId, { appliedAmount: "7.00", tipAmount: "1.00" }),
    );
    expect(refund.refund).toMatchObject({ appliedAmount: 700, tipAmount: 100 });
    expect(await store.db.select().from(billPayments)).toEqual(before);
    expect(await rows()).toHaveLength(1);
  });

  it("refuses direct card capture ambiguity", async () => {
    const target = await paid("card");
    const capture = target.capture!;
    await store.db.insert(payments).values({
      ...capture,
      id: randomUUID(),
      paymentRef: randomUUID(),
      externalRef: randomUUID(),
    });
    await expect(reserve(target.saleId, request(target.tenderId))).rejects.toMatchObject({
      code: "tender.refund_unavailable",
    });
    expect(await rows()).toEqual([]);
  });
  it("refuses a direct capture with a different original amount", async () => {
    const target = await paid("card");
    await store.db
      .update(payments)
      .set({ amount: 1200 })
      .where(eq(payments.id, target.capture!.id));
    await expect(reserve(target.saleId, request(target.tenderId))).rejects.toMatchObject({
      code: "tender.refund_unavailable",
    });
  });
  it("uses provider evidence to limit the remaining card money", async () => {
    const target = await paid("card");
    await store.db.insert(paymentRefunds).values({
      paymentId: target.capture!.id,
      amount: 900,
      state: "succeeded",
      authorizedBy: ACTOR.authorizedBy,
      providerRefundRef: "outside-return",
    });
    await expect(
      reserve(target.saleId, request(target.tenderId, { appliedAmount: "1.01" })),
    ).rejects.toMatchObject({ code: "tender.refund_exceeds_payment" });
    expect(
      (await reserve(target.saleId, request(target.tenderId, { appliedAmount: "1.00" }))).refund
        .appliedAmount,
    ).toBe(100);
  });

  it("requires explicit manual-terminal confirmation and records no connected provider target", async () => {
    const target = await paid("card", { provider: "manual" });
    await expect(reserve(target.saleId, request(target.tenderId))).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "manualConfirmed" },
    });
    const answer = await reserve(
      target.saleId,
      request(target.tenderId, { manualConfirmed: true }),
    );
    expect(answer.refund).toMatchObject({
      manual: true,
      provider: null,
      providerPaymentRef: null,
      state: "pending",
    });
    expect(await store.db.select().from(paymentRefunds)).toEqual([]);
  });

  it("refuses a pending pre-invoice refund on the same capture", async () => {
    const target = await paid("card", { bill: true });
    await store.db.insert(refunds).values({
      billPaymentId: target.billPaymentId!,
      ...billRefundFields(store.db, cfg.nodeId, target.billPaymentId!),
      submissionId: randomUUID(),
      fingerprint: "older",
      appliedAmount: 100,
      tipAmount: 0,
      reason: "Older",
      ...ACTOR,
      source: "device",
      deviceId: cfg.origin.deviceId,
      state: "pending",
    });
    await expect(reserve(target.saleId, request(target.tenderId))).rejects.toMatchObject({
      code: "tender.refund_in_progress",
    });
    expect(await rows()).toEqual([]);
  });
});

describe("cash reservation without the optional payments module", () => {
  const cashOnly = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: true });
  it("reserves cash in a database with no provider tables", async () => {
    const db = cashOnly.db;
    await seedVenue(db, {
      name: "Cash venue",
      invoiceLocales: ["en-GB"],
    });
    await seedActors(db);
    const cashNodeId = await seedNode(db);
    const { deviceId } = await seedDevice(db);
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId: cashNodeId, code: "CASH", purpose: "standard" })
      .returning();
    const [sale] = await db
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId: cashNodeId,
        seriesId: series!.id,
        invoiceNumber: 1,
        issuedAt: AT,
        issuedOffsetMinutes: 0,
        total: 500,
        vatBreakdown: [],
        locale: "en-GB",
        invoiceLocales: ["en-GB"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
      })
      .returning();
    const [tender] = await db
      .insert(tenders)
      .values({ saleId: sale!.id, method: "cash", amount: 500, settledAt: AT })
      .returning();
    await db.insert(saleSettlements).values({ saleId: sale!.id, settledAt: AT });
    const answer = await withTransaction(db, (tx) =>
      reserveTenderRefund(
        tx,
        { ...cfg, nodeId: cashNodeId, origin: deviceOrigin(deviceId) },
        sale!.id,
        request(tender!.id),
        ACTOR,
        AT,
        noRecordFiscal(db, cfg.origin.deviceId, AT),
      ),
    );
    expect(answer.refund).toMatchObject({
      saleId: sale!.id,
      tenderId: tender!.id,
      method: "cash",
      appliedAmount: 200,
      state: "pending",
      provider: null,
    });
    expect(await db.select().from(refunds)).toEqual([answer.refund]);
  });
});

it.each([
  { scenario: "controlled", local: false, state: "failed" },
  { scenario: "emergency", local: true, state: "failed" },
  { scenario: "emergency", local: false, state: "failed" },
  { scenario: "controlled", local: false, state: "completed" },
  { scenario: "emergency", local: true, state: "completed" },
  { scenario: "emergency", local: false, state: "completed" },
] as const)(
  "refunds what is left beside a $state refund after $scenario takeover (local $local)",
  async ({ scenario, local, state }) => {
    const target = await paid("card");
    const sourceNodeId = await seedNode(store.db);
    await prior(target, {
      nodeId: local ? cfg.nodeId : sourceNodeId,
      state,
      sentAt: AT,
      sendCount: 1,
      failedAt: state === "failed" ? AT : null,
      completedAt: state === "completed" ? AT : null,
    });
    await store.db.insert(handoverActivations).values({
      operationId: randomUUID(),
      scenario,
      sourceNodeId,
      destinationNodeId: cfg.nodeId,
      evidence: {
        purpose:
          scenario === "emergency"
            ? "waitron.handover.declaration.v1"
            : "waitron.handover.relinquishment.v1",
        body: {},
        signerNodeId: scenario === "emergency" ? cfg.nodeId : sourceNodeId,
        signature: "signature",
      },
      personId: ACTOR.authorizedBy,
      activatedAt: AT,
    });
    await expect(reserve(target.saleId, request(target.tenderId))).resolves.toMatchObject({
      refund: { state: "pending" },
    });
  },
);

describe("a refund the old box recorded before an emergency switch", () => {
  const SENT = "2026-10-16T08:00:01.000Z";
  const IN_COPY = "2026-10-16T08:00:02.000Z";
  const SWITCHED = "2026-10-16T09:00:00.000Z";
  const LATER = "2026-10-16T10:00:00.000Z";
  const MADE = { state: "completed", failedAt: null, completedAt: LATER } as const;
  const DECLINED = {
    state: "failed",
    completedAt: null,
    sentAt: SENT,
    sendCount: 1,
    failedAt: LATER,
    providerStatus: "failed",
  } as const;

  // A manager's word of no, given here, with no answer from the card company.
  const DENIED = {
    providerStatus: null,
    attestedBy: ACTOR.authorizedBy,
    attestationNote: "By phone",
  } as const;

  const NEVER_SENT = { sentAt: null, sendCount: 0, providerStatus: null } as const;

  const switchFrom = (source: string, at: string) =>
    returnedCollection(store.db, source, cfg.nodeId, ACTOR.authorizedBy, at);

  const ways: Partial<TenderRefundReservationRequest>[] = [
    {},
    { cashInstead: true },
    { outside: true },
  ];
  // The last pair is an old box whose clock ran ahead, or one still sending after the switch.
  const times = [
    { failedAt: LATER, sentAt: SENT },
    { failedAt: IN_COPY, sentAt: SENT },
    { failedAt: LATER, sentAt: LATER },
  ];
  it.each(times.flatMap((time) => ways.map((way) => ({ ...time, ...way }))))(
    "is no obstacle once the card company declines it: %j",
    async ({ failedAt, sentAt, ...way }) => {
      const target = await paid("card");
      const source = await seedNode(store.db);
      await switchFrom(source, SWITCHED);
      await prior(target, { nodeId: source, ...DECLINED, failedAt, sentAt });
      await expect(reserve(target.saleId, request(target.tenderId, way))).resolves.toMatchObject({
        refund: { state: "pending", appliedAmount: 200 },
      });
    },
  );

  describe.each([
    ["failed without being sent", NEVER_SENT],
    ["was refused outright, once", { providerStatus: null }],
  ] as const)("is no obstacle when it %s", (_name, patch) => {
    it.each(ways)("reserves %j", async (way) => {
      const target = await paid("card");
      const source = await seedNode(store.db);
      await switchFrom(source, SWITCHED);
      await prior(target, { nodeId: source, ...DECLINED, ...patch });
      await expect(reserve(target.saleId, request(target.tenderId, way))).resolves.toMatchObject({
        refund: { state: "pending", appliedAmount: 200 },
      });
    });
  });

  it.each([
    ["no answer came", {}],
    ["last heard as under way", { providerStatus: "pending" }],
    ["unsent in the copy", { sentAt: null, sendCount: 0 }],
    ["unsent in the copy, then sent here", { sentAt: LATER }],
    ["said so on the old box", { failedAt: IN_COPY }],
  ] as const)("is no obstacle once a manager says it was not made: %s", async (_name, patch) => {
    const target = await paid("card");
    const source = await seedNode(store.db);
    await switchFrom(source, SWITCHED);
    await prior(target, { nodeId: source, ...DECLINED, ...DENIED, ...patch });
    await expect(
      reserve(target.saleId, request(target.tenderId, { cashInstead: true })),
    ).resolves.toMatchObject({ refund: { state: "pending", appliedAmount: 200 } });
  });

  it.each([
    ["still waits", { state: "pending", failedAt: null, providerStatus: null }],
    [
      "failed locally while the card company still showed it under way",
      { providerStatus: "pending" },
    ],
    ["failed after two sends without confirmation", { providerStatus: null, sendCount: 2 }],
    ["was never sent, yet is listed as returned", { ...NEVER_SENT, providerStatus: "completed" }],
    ["is listed as returned", { providerStatus: "completed" }],
    ["is listed as returned, whatever a manager says", { ...DENIED, providerStatus: "completed" }],
  ] as const)("blocks another when it %s", async (_name, patch) => {
    const target = await paid("card");
    const source = await seedNode(store.db);
    await switchFrom(source, SWITCHED);
    await prior(target, { nodeId: source, ...DECLINED, ...patch });
    for (const way of ways)
      await expect(reserve(target.saleId, request(target.tenderId, way))).rejects.toMatchObject({
        code: "tender.refunded_on_another_box",
      });
  });

  const CASH_IN_COPY = {
    method: "cash",
    provider: null,
    providerPaymentRef: null,
    completedAt: SENT,
  } as const;
  describe.each([
    ["was completed", [{ ...DECLINED, ...MADE }]],
    ["was made, a manager says", [{ ...DECLINED, ...DENIED, ...MADE }]],
    ["was declined, and cash given back in the copy", [DECLINED, CASH_IN_COPY]],
  ])("leaves the 7.00 left of 10.00 when a 3.00 one %s", (_name, made) => {
    it.each(ways)("reserves %j", async (way) => {
      const target = await paid("card");
      const source = await seedNode(store.db);
      await switchFrom(source, SWITCHED);
      for (const patch of made) await prior(target, { nodeId: source, ...patch });
      const ask = (appliedAmount: string) =>
        reserve(target.saleId, request(target.tenderId, { ...way, appliedAmount }));
      await expect(ask("7.01")).rejects.toMatchObject({
        code: "tender.refund_exceeds_payment",
        params: { applied: "7.00" },
      });
      await expect(ask("7.00")).resolves.toMatchObject({
        refund: { state: "pending", appliedAmount: 700 },
      });
    });
  });

  it.each([
    ["allows what is left beside a completed one, its box's records missing", false, false],
    ["allows what is left beside a completed one, those records back", true, false],
    ["blocks it while only some are back, showing another payment", false, true],
    ["blocks it once all are back, showing another payment", true, true],
  ])("%s", async (_name, whole, differs) => {
    const target = await paid("card");
    const { saleId } = target;
    const source = await seedNode(store.db);
    const { operationId, finish } = await switchFrom(source, SWITCHED);
    await prior(target, { nodeId: source, ...DECLINED, ...MADE });
    if (differs)
      await store.db
        .insert(handoverPaymentDifferences)
        .values({ operationId, saleId, differenceKey: "payment", oldBox: [], newBox: [] });
    if (whole) await finish();
    const result = reserve(saleId, request(target.tenderId, { appliedAmount: "7.00" }));
    if (differs)
      await expect(result).rejects.toMatchObject({ code: "tender.refunded_on_another_box" });
    else await expect(result).resolves.toMatchObject({ refund: { appliedAmount: 700 } });
  });

  it("blocks another when the old box gave back a kept tip with it", async () => {
    const target = await paid("card");
    const source = await seedNode(store.db);
    await switchFrom(source, SWITCHED);
    await prior(target, {
      ...{ nodeId: source, ...DECLINED, ...MADE },
      ...{ appliedAmount: 0, tipAmount: 50, keptTipAmount: 50 },
    });
    for (const way of ways)
      await expect(reserve(target.saleId, request(target.tenderId, way))).rejects.toMatchObject({
        code: "tender.refunded_on_another_box",
      });
  });

  it("is no obstacle when a box since replaced heard the decline", async () => {
    const target = await paid("card");
    const source = await seedNode(store.db);
    await switchFrom(source, SWITCHED);
    await switchFrom(await seedNode(store.db), "2026-10-16T11:00:00.000Z");
    await prior(target, { nodeId: source, ...DECLINED });
    await expect(
      reserve(target.saleId, request(target.tenderId, { cashInstead: true })),
    ).resolves.toMatchObject({ refund: { state: "pending", appliedAmount: 200 } });
  });

  it.each([
    ["the card company declined", {}],
    ["a manager says was not made", DENIED],
    ["was never sent", NEVER_SENT],
    ["was refused outright, once", { providerStatus: null }],
    ["was completed", MADE],
  ])("leaves a cancelled collection order's refund %s to its own rule", async (_by, patch) => {
    const target = await paid("card", {
      collection: true,
      provider: "sumup",
      netApplied: 2500,
      captured: 2500,
    });
    const source = await seedNode(store.db);
    await switchFrom(source, SWITCHED);
    store.db
      .run(sql`insert into collection_schedule(order_id,prepare_at,wanted_at,counted_at,cancelled_at,name,language,email)
      values(${orderId},${AT},${AT},${AT},${AT},'Guest','en','guest@example.org')`);
    await prior(target, { nodeId: source, ...DECLINED, ...patch, appliedAmount: 2500 });
    for (const way of ways)
      await expect(reserve(target.saleId, request(target.tenderId, way))).rejects.toMatchObject({
        code: "tender.refunded_on_another_box",
      });
  });
});

describe("cash for a card payment the provider already lists as returned", () => {
  const FAILED = { state: "failed", failedAt: AT, completedAt: null } as const;
  const SEEN_RETURNED = { ...FAILED, providerStatus: "completed" } as const;

  it.each([
    ["at once", []],
    ["after a later ordinary failure", [FAILED]],
  ])("refuses cash %s", async (_name, later) => {
    const target = await paid("card");
    await prior(target, SEEN_RETURNED);
    for (const patch of later) await prior(target, patch);
    const before = await rows();
    await expect(
      reserve(target.saleId, request(target.tenderId, { cashInstead: true })),
    ).rejects.toMatchObject({
      code: "tender.refunded_elsewhere",
      params: { money: "11.00" },
    });
    expect(await rows()).toEqual(before);
  });

  it.each([
    ["a card refund of that payment", SEEN_RETURNED, {}, "card"],
    ["cash after only an ordinary failure", FAILED, { cashInstead: true }, "cash"],
  ] as const)("still reserves %s", async (_name, earlier, patch, method) => {
    const target = await paid("card");
    await prior(target, earlier);
    expect((await reserve(target.saleId, request(target.tenderId, patch))).refund).toMatchObject({
      state: "pending",
      method,
    });
  });

  it("still reserves cash for another payment of the sale", async () => {
    const returned = await paid("card", { bill: true, settle: false, total: 2000 });
    const other = await paid("card", { bill: true, saleId: returned.saleId });
    await store.db.insert(saleSettlements).values({ saleId: returned.saleId, settledAt: AT });
    await prior(returned, SEEN_RETURNED);
    expect(
      (await reserve(other.saleId, request(other.tenderId, { cashInstead: true }))).refund,
    ).toMatchObject({ state: "pending", method: "cash", tenderId: other.tenderId });
  });

  it("refuses cash when the return was seen before the bill had its receipt", async () => {
    const target = await paid("card", { bill: true });
    await prior(target, {
      ...SEEN_RETURNED,
      saleId: null,
      tenderId: null,
      billPaymentId: target.billPaymentId,
    });
    await expect(
      reserve(target.saleId, request(target.tenderId, { cashInstead: true })),
    ).rejects.toMatchObject({
      code: "tender.refunded_elsewhere",
      params: { money: "11.00" },
    });
    expect(await rows()).toEqual([]);
  });

  it("answers a repeat of cash paid before the return was seen", async () => {
    const target = await paid("card");
    const req = request(target.tenderId, { cashInstead: true });
    const first = await reserve(target.saleId, req);
    await store.db
      .update(refunds)
      .set({ state: "completed", completedAt: AT })
      .where(eq(refunds.id, first.refund.id));
    await prior(target, SEEN_RETURNED);
    expect(await reserve(target.saleId, req)).toMatchObject({
      replayed: true,
      refund: { id: first.refund.id, state: "completed" },
    });
  });
});

it.each(["balance", "difference", "returned", "second", "other time"])(
  "checks the returned cancellation %s before permitting card repayment",
  async (kind) => {
    const db = store.db;
    const target = await paid("card", {
      collection: true,
      provider: "sumup",
      netApplied: 2500,
      captured: 2500,
    });
    const { saleId, tenderId } = target;
    const sourceNodeId = await seedNode(db);
    const { operationId, finish } = await returnedCollection(
      db,
      sourceNodeId,
      cfg.nodeId,
      ACTOR.authorizedBy,
    );
    db.run(sql`insert into collection_schedule(order_id,prepare_at,wanted_at,counted_at,cancelled_at,name,language,email)
      values(${orderId},${AT},${AT},${AT},${AT},'Guest','en','guest@example.org')`);
    await prior(target, { nodeId: sourceNodeId, appliedAmount: 200, providerStatus: "completed" });
    const pending = await prior(target, {
      nodeId: sourceNodeId,
      appliedAmount: 2300,
      createdAt: kind === "other time" ? "2026-10-16T07:59:59.000Z" : AT,
      state: "pending",
      completedAt: null,
    });
    const attempt = (amount: string, cash = false) =>
      reserve(
        saleId,
        request(tenderId, { appliedAmount: amount, ...(cash && { cashInstead: true }) }),
      );
    const blocked = { code: "tender.refunded_on_another_box" };
    await expect(attempt("23.00")).rejects.toMatchObject(blocked);
    if (kind === "difference")
      await db
        .insert(handoverPaymentDifferences)
        .values({ operationId, saleId, differenceKey: "payment", oldBox: [], newBox: [] });
    if (kind === "second") {
      const other = await seedNode(db);
      await returnedCollection(db, other, cfg.nodeId, ACTOR.authorizedBy);
      await prior(target, {
        nodeId: other,
        state: "failed",
        completedAt: null,
        failedAt: AT,
        createdAt: "2026-10-16T08:00:01.000Z",
      });
    }
    if (kind !== "balance") await finish();
    await db
      .update(refunds)
      .set({
        state: "failed",
        failedAt: AT,
        providerStatus: kind === "returned" ? "completed" : "failed",
      })
      .where(eq(refunds.id, pending.id));
    await expect(attempt("23.00")).rejects.toMatchObject(blocked);
    if (kind !== "balance") return;
    await finish();
    await expect(attempt("23.00", true)).rejects.toMatchObject(blocked);
    await expect(
      reserve(saleId, request(tenderId, { appliedAmount: "23.00", outside: true })),
    ).rejects.toMatchObject(blocked);
    await expect(attempt("25.00")).rejects.toMatchObject({
      code: "tender.refund_exceeds_payment",
      params: { applied: "23.00" },
    });
    await expect(attempt("23.00")).resolves.toMatchObject({
      refund: { method: "card", appliedAmount: 2300, state: "pending" },
    });
  },
);
