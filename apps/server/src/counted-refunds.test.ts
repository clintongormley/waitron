import { computeDailyClose } from "@waitron/reporting";
import { businessDayAt } from "@waitron/shared";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { waitingLate } from "./late-deposit-refund.js";
import { confineTo } from "./testing/session-holding.js";
import { markIncidentHandled } from "@waitron/core";
import { tenderRefundIsLive } from "./tender-refund-sends.js";
import type { RefundLookup } from "@waitron/payments";
import { devices, floorZones } from "@waitron/db";
import { createServiceZone, setProfileServiceAccess } from "@waitron/venue-service";
import { savePaymentDifference } from "./return-payment-differences.js";
import { addDish } from "./testing/added-dish.js";
import { answerNotPaid, takeOverOnCopy, comesBack } from "./testing/taken-over-box.js";
import { stampDeployment } from "@waitron/db";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { readPaymentsSince } from "./old-box-data-since.js";
import { clockAtIso, managementPayments } from "./testing/later-sale-date-fixture.js";
import { readOrderDetail } from "./orders-detail.js";
import { takeOver } from "./testing/taken-over.js";
import { partSubmissionId } from "./give-back-press.js";
import * as checks from "./counted-refunds.js";
import { checkBeforeRefund } from "./counted-refunds.js";
import { Hono } from "hono";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountOrdersApi } from "./orders-api.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { billPayments, invoiceCorrections, sales, workingOrders } from "@waitron/db";
import { inTx } from "./testing/bill-venue.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { payments } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { send } from "./testing/bill-venue.js";
import { expect, it, beforeEach, vi } from "vitest";
import { refunds } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import {
  SumUpCloudProvider,
  type SumUpClient,
  type SumUpTransaction,
} from "@waitron/payments-sumup";
import { AppError, decimal } from "@waitron/shared";
import { type AdvanceVenue } from "./testing/advance-bills.js";
import {
  provisionDayCloseVenue,
  dayCloseReopenedSteps,
} from "./testing/day-close-reopened-steps.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { attestBillCardRefund, attestTenderRefund } from "./tender-refund-sends.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { seatedWith, takeContribution, refundAsManager } from "./testing/bill-venue.js";
import {
  balanceOf,
  finishTable,
  printBill,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";

let at: AdvanceVenue;
const database = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60000,
});
beforeEach(async () => {
  at = await provisionDayCloseVenue(database.db);
});

function provider() {
  const v = at.venue;
  const events: NonNullable<SumUpTransaction["refundEvents"]> = [];
  const missing = new Set<string>();
  const down = new Set<string>();
  const reads: string[] = [];
  const posts: string[] = [];
  const sumup = new SumUpCloudProvider({
    db: v.db,
    captureAlerts,
    incidents: async () => true,
    client: {
      async findTransaction({ id }: { id: string }) {
        reads.push(id);
        if (down.has(id)) throw new Error("offline");
        return {
          id,
          status: "SUCCESSFUL",
          currency: "EUR",
          timestamp: v.clock.now().instant.toISOString(),
          amount: decimal("20.00"),
          refundEvents: missing.has(id) ? undefined : [...events],
        };
      },
      async sendRefund({ amount }: { amount: string }) {
        posts.push(amount);
        return { httpStatus: 201 };
      },
    } as unknown as SumUpClient,
  });
  Object.assign(v.card, {
    refundResendWindowMs: null,
    existingRefundRefs: sumup.existingRefundRefs.bind(sumup),
    lookupRefund: sumup.lookupRefund.bind(sumup),
    sendRefund: sumup.sendRefund.bind(sumup),
  });
  const deps = {
    admission: testTradingAdmission(),
    db: v.db,
    backend: v.backend,
    clock: v.clock,
    cfg: v.cfg,
    refundProviderFor: async () => v.card,
  };
  async function count() {
    const row = v.db.select().from(refunds).all().at(-1)!;
    expect(row.state).toBe("pending");
    await (row.billPaymentId ? attestBillCardRefund : attestTenderRefund)(deps, row.id, "failed", {
      attestedBy: v.adminId,
      note: "Not listed",
    });
    return row;
  }
  async function recover(ms = 120000) {
    const now = v.clock.now();
    const instant = new Date(now.instant.getTime() + ms);
    await recoverTenderRefunds({
      ...deps,
      clock: { ...v.clock, now: () => ({ ...now, instant }) },
    });
    return instant.toISOString();
  }
  return { deps, reads, events, down, missing, posts, count, recover };
}

async function partialRefund() {
  const v = at.venue;
  const { tabId, partyId } = await seatedWith(v, "Octopus", "Croquettes");
  const payment = await takeContribution(v, tabId, "20.00", { method: "card" });
  const s = provider();
  const part = (cash = false, app = v.app) =>
    refundAsManager({ ...v, app }, tabId, payment, "5.00", cash ? { cashInstead: true } : {});
  expect((await part()).status).toBe(200);
  const show = () =>
    s.events.push({
      id: "first",
      status: "REFUNDED",
      amount: decimal("5.00"),
      timestamp: v.clock.now().instant.toISOString(),
    });
  return { ...s, part, show, tabId, partyId };
}

async function waitingToCount() {
  const v = at.venue;
  const s = await partialRefund();
  const row = v.db.select().from(refunds).get()!;
  const when = (age: number) => new Date(Date.parse(row.sentAt!) + age).toISOString();
  const countAt = (age: number, pin = "1234") =>
    send(
      v.appAt(clockAtIso(when(age))),
      v.cookie,
      "POST",
      `/api/working-orders/${s.tabId}/refunds/${row.id}/count`,
      pin ? { override: { personId: v.adminId, pin } } : {},
    );
  return { ...s, row, countAt, when };
}

it("requires a counted bill, manager, time and note and preserves both decisions", async () => {
  const s = await waitingToCount();
  const v = at.venue;
  const decision = { reviewedBy: v.adminId, reviewedAt: s.when(90000), reviewNote: "Seen" };
  const write = (change: Partial<typeof refunds.$inferInsert>) =>
    v.db.update(refunds).set(change).where(eq(refunds.id, s.row.id)).run();
  expect(() => write(decision)).toThrow();
  expect((await s.countAt(60000)).status).toBe(200);
  expect(() => write({ providerRefundRef: "number", providerStatus: "completed" })).toThrow(
    "refund cannot make that change",
  );
  const copy = {
    ...v.db.select().from(refunds).get()!,
    id: randomUUID(),
    submissionId: randomUUID(),
  };
  expect(() =>
    v.db
      .insert(refunds)
      .values({ ...copy, ...decision })
      .run(),
  ).toThrow("only a counted refund can be reviewed");
  v.db.insert(refunds).values(copy).run();
  const completed = { ...decision, state: "completed" as const, completedAt: decision.reviewedAt };
  for (const change of [
    { reviewedBy: null },
    { reviewNote: " " },
    { reviewNote: null },
    { reviewedAt: null },
    { counted: false },
    { failedAt: decision.reviewedAt },
    { attestedBy: null },
    { completedAt: s.when(180000) },
    { providerRefundRef: "invented" },
    { lastLookupAt: decision.reviewedAt },
  ])
    expect(() => write({ ...completed, ...change })).toThrow();
  write(completed);
  for (const [providerRefundRef, providerStatus] of [
    [" ", "completed"],
    ["number", "failed"],
    ["number", "pending"],
  ] as const)
    expect(() => write({ providerRefundRef, providerStatus })).toThrow();
  expect(() => write({ reviewNote: "Changed" })).toThrow();
  expect(() => write({ state: "failed", completedAt: null })).toThrow();
});

it.each(["manager first", "provider first", "failed reply"])(
  "matches one refund after a manager confirms the count: %s",
  async (order) => {
    const s = await waitingToCount();
    const v = at.venue;
    expect((await s.countAt(60000)).status).toBe(200);
    if (order !== "failed reply")
      expect((await s.part(false, v.appAt(clockAtIso(s.when(70000))))).status).toBe(200);
    s.show();
    s.events[0]!.timestamp = s.when(75000);
    if (order === "provider first") await s.recover(85000);
    await attestBillCardRefund(
      { ...s.deps, clock: clockAtIso(s.when(90000)) },
      s.row.id,
      "completed",
      { attestedBy: v.adminId, note: "Seen" },
    );
    if (order === "failed reply") s.events[0]!.status = "FAILED";
    await s.recover();
    await s.recover(240000);
    if (order === "provider first") {
      const alert = sql`select params ->> 'lateOutcome' as outcome from incidents where code='bill.refund_found'`;
      expect(v.db.get(alert)).toEqual({ outcome: "twice" });
      return;
    }
    expect(v.db.select().from(paymentRefunds).all()).toMatchObject([{ amount: 500 }]);
    if (order === "failed reply")
      expect(
        v.db.all(sql`select code from incidents where code = 'payment.refund_outcome_conflict'`),
      ).toHaveLength(1);
    else expect(alerts()).toEqual([]);
  },
);

it.each(["completed", "failed", "provider"] as const)(
  "records the money once with %s first after Count",
  async (first) => {
    const s = await waitingToCount();
    const v = at.venue;
    expect((await s.countAt(60000)).status).toBe(200);
    const record = () =>
      attestBillCardRefund(
        { ...s.deps, clock: clockAtIso(s.when(90000)) },
        s.row.id,
        first === "failed" ? "failed" : "completed",
        { attestedBy: v.adminId, note: "Checked with provider" },
      );
    const review = { reviewedBy: v.adminId, reviewedAt: s.when(95000), reviewNote: "Changed" };
    const revise = () => v.db.update(refunds).set(review).where(eq(refunds.id, s.row.id)).run();
    if (first !== "provider") {
      expect(await record()).toMatchObject({
        state: first,
        failedAt: s.when(60000),
        attestedBy: v.adminId,
        attestationNote: null,
        reviewedBy: v.adminId,
        reviewedAt: s.when(90000),
        reviewNote: "Checked with provider",
      });
      expect(v.db.select().from(paymentRefunds).all()).toHaveLength(first === "failed" ? 0 : 1);
      const balance = (await balanceOf(v, s.tabId)).json;
      expect(balance).toMatchObject({
        payments: [{ refunds: [{ recordedBy: "Administrator", recordedAt: s.when(90000) }] }],
      });
      expect(balance).not.toHaveProperty("payments.0.refunds.0.countedBy");
      if (first === "failed") expect(revise).toThrow();
    }
    s.show();
    await s.recover();
    if (first === "provider") {
      expect(revise).toThrow();
      await expect(record()).rejects.toMatchObject({ code: "bill.refund_not_stuck" });
    }
    await s.recover(240000);
    expect(v.db.select().from(refunds).all()).toMatchObject([
      {
        state: "completed",
        providerRefundRef: "first",
        failedAt: s.when(60000),
        reviewedBy: first === "provider" ? null : v.adminId,
        ...(first === "completed" && { completedAt: s.when(90000) }),
      },
    ]);
    expect(v.db.select().from(paymentRefunds).all()).toMatchObject([{ amount: 500 }]);
  },
);

it("a till count requires refund authority, waits one minute and keeps the first decision", async () => {
  const s = await waitingToCount();
  expect((await s.countAt(60000, "")).json.code).toBe("authorization.not_permitted");
  expect((await s.countAt(60000, "9876")).json.code).toBe("pin.invalid");
  expect((await s.countAt(59999)).json).toMatchObject({
    payments: [{ refunds: [{ state: "pending" }] }],
  });
  const result = {
    payments: [
      {
        refunds: [
          {
            state: "failed",
            countedBy: "Administrator",
            countedAt: s.when(60000),
          },
        ],
      },
    ],
  };
  expect((await s.countAt(60000)).json).toMatchObject(result);
  expect((await s.countAt(120000)).json).toMatchObject(result);
  const detail = await inTx(at.venue, (tx) => readOrderDetail(tx, s.tabId, "all", false));
  expect(detail).toMatchObject(result);
  expect(detail).toMatchObject({ payments: [{ refunds: [{ by: "Anna" }] }] });
  await s.recover(3600001);
  expect(
    at.venue.db.all(sql`select code from incidents where code = 'payment.refund_unresolved'`),
  ).toEqual([]);
  s.show();
  await s.recover(7200000);
  expect((await balanceOf(at.venue, s.tabId)).json).toMatchObject({
    payments: [{ refunds: [{ state: "completed" }] }],
  });
});

it("refuses Count before contacting the provider while the clock is unconfirmed", async () => {
  const s = await waitingToCount();
  const reads = s.reads.length;
  const gate = vi
    .spyOn(at.venue.backend, "refuseUntilRecordable")
    .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
  try {
    expect((await s.countAt(61000)).json.code).toBe("clock.unconfirmed");
    expect(s.reads).toHaveLength(reads);
  } finally {
    gate.mockRestore();
  }
});

it("closes the hour warning when staff count the missing refund", async () => {
  const s = await waitingToCount();
  await s.recover(3600001);
  const warning = () =>
    at.venue.db.get(
      sql`select acknowledged_at from incidents where code = 'payment.refund_unresolved'`,
    );
  expect(warning()).toEqual({ acknowledged_at: null });
  await s.countAt(3601000);
  expect(warning()).toEqual({ acknowledged_at: s.when(3601000) });
});

it("a till count sees a refund listed at the last check", async () => {
  const s = await waitingToCount();
  s.show();
  expect((await s.countAt(60000)).json).toMatchObject({
    payments: [{ refunds: [{ state: "completed" }] }],
  });
  expect(at.venue.db.select().from(refunds).get()?.counted).toBe(false);
});

it.each(["pending", "ambiguous"] as const)(
  "a till count leaves a %s answer waiting",
  async (answer) => {
    const s = await waitingToCount();
    if (answer === "pending") {
      s.events.push({
        id: "waiting",
        amount: decimal("5.00"),
        timestamp: s.row.sentAt!,
        status: "PENDING",
      });
    } else {
      vi.spyOn(at.venue.card, "lookupRefund").mockResolvedValue({
        kind: "ambiguous",
        candidates: 2,
      });
    }
    expect((await s.countAt(60000)).json).toMatchObject({
      payments: [{ refunds: [{ state: "pending", lastLookupAnswer: answer }] }],
    });
  },
);

it("a till count is allowed when SumUp cannot be reached", async () => {
  const s = await waitingToCount();
  s.down.add(s.row.providerPaymentRef!);
  expect((await s.countAt(60000)).json).toMatchObject({
    payments: [{ refunds: [{ state: "failed", countedBy: "Administrator" }] }],
  });
});

it("the till checks only its bill's refund and sees the result without sending again", async () => {
  const v = at.venue;
  const s = await partialRefund();
  const { id } = v.db.select().from(refunds).get()!;
  const check = (bill: string) =>
    send(v.app, v.cookie, "POST", `/api/working-orders/${bill}/refunds/${id}/check`, {});
  const other = await seatedWith(v, "Octopus");
  s.show();
  expect((await check(other.tabId)).json.code).toBe("bill.refund_not_found");
  expect(v.db.select().from(refunds).get()?.state).toBe("pending");
  expect(await check(s.tabId)).toMatchObject({
    status: 200,
    json: { payments: [{ refunds: [{ id, state: "completed" }] }] },
  });
  expect(s.posts).toEqual(["5.00"]);
});

it("distinguishes the send time from the check and names the Dashboard recorder", async () => {
  const v = at.venue;
  const s = await partialRefund();
  const { sentAt } = v.db.select().from(refunds).get()!;
  const checkedAt = await s.recover();
  expect((await balanceOf(v, s.tabId)).json).toMatchObject({
    payments: [{ refunds: [{ provider: "fake", sentAt, lastLookupAt: checkedAt }] }],
  });
  await s.count();
  const { failedAt } = v.db.select().from(refunds).get()!;
  const balance = (await balanceOf(v, s.tabId)).json;
  expect(balance).toMatchObject({
    payments: [{ refunds: [{ recordedBy: "Administrator", recordedAt: failedAt }] }],
  });
  expect(balance).not.toHaveProperty("payments.0.refunds.0.countedBy");
  s.show();
  await s.recover(7200000);
  const late = (await balanceOf(v, s.tabId)).json;
  expect(late).toMatchObject({ payments: [{ refunds: [{ state: "completed" }] }] });
  expect(late).not.toHaveProperty("payments.0.refunds.0.recordedBy");
});

it("shows the last SumUp check on the pending refund in the bill", async () => {
  const v = at.venue;
  const s = await partialRefund();
  const checkedAt = await s.recover();
  const before = v.clock.now().instant.getTime();
  const balance = (await balanceOf(v, s.tabId)).json;
  expect(balance).toMatchObject({
    payments: [
      { refunds: [{ state: "pending", lastLookupAt: checkedAt, lastLookupAnswer: "none" }] },
    ],
  });
  const boxTime = Date.parse(
    (balance.payments as { refunds: { boxTime: string }[] }[])[0]!.refunds[0]!.boxTime,
  );
  expect(boxTime).toBeGreaterThanOrEqual(before);
  expect(boxTime).toBeLessThanOrEqual(v.clock.now().instant.getTime());
});

it("offers Pay on a finished table when a counted refund goes through late", async () => {
  const v = at.venue;
  const s = await partialRefund();
  await s.count();
  await takeContribution(v, s.tabId, "10.00");
  await serve(v, s, s.tabId);
  await finishTable(v, s);
  s.show();
  await s.recover();
  expect((await balanceOf(v, s.tabId)).json).toMatchObject({
    outstanding: "5.00",
    payAgain: { edit: { billId: s.tabId } },
  });
  expect(alerts()).toEqual(["bill.refund_found"]);
  expect(
    v.db.get(sql`select params ->> 'countedBy' as person, params ->> 'lateOutcome' as outcome
    from incidents where code = 'bill.refund_found'`),
  ).toEqual({ person: "Administrator", outcome: null });
  await takeContribution(v, s.tabId, "5.00");
  expect((await balanceOf(v, s.tabId)).json.outstanding).toBe("0.00");
});

it("counts a refund recorded outside Waitron just once when SumUp lists it", async () => {
  const v = at.venue;
  const s = await counted();
  s.events.push({
    id: "app",
    status: "REFUNDED",
    amount: decimal("10.00"),
    timestamp: new Date(Date.parse(s.first.sentAt!) + 1000).toISOString(),
  });
  const result = await refundAsManager(v, s.id, s.payment, "10.00", {
    overpaid: true,
    outside: true,
    outsideNote: "SumUp app",
  });
  expect(result.status).toBe(200);
  expect((await dayCloseReopenedSteps(() => at).onAdvance.close(s.id)).status).toBe(200);
  await s.recover();
  expect((await balanceOf(v, s.id)).json.outstanding).toBe("0.00");
  expect(alerts()).toEqual([]);
});

async function countOnTill(id: string) {
  const v = at.venue;
  const first = v.db.select().from(refunds).get()!;
  const when = new Date(Date.parse(first.sentAt!) + 60000).toISOString();
  const answer = await send(
    v.appAt(clockAtIso(when)),
    v.cookie,
    "POST",
    `/api/working-orders/${id}/refunds/${first.id}/count`,
    { override: { personId: v.adminId, pin: "1234" } },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(v.db.select().from(refunds).get()).toMatchObject({
    counted: true,
    failedAt: when,
    attestedBy: v.adminId,
  });
  return first;
}

async function receiptRefund(tillCount = false, beforeSend?: () => Promise<void>) {
  const v = at.venue;
  const on = dayCloseReopenedSteps(() => at).advances;
  const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
  await takeContribution(v, tabId, "30.00", { method: "card" });
  const sale = v.db.select().from(sales).where(eq(sales.workingOrderId, tabId)).get()!.id;
  const tenderId = await on.tenderOf(sale);
  const s = provider();
  await beforeSend?.();
  const body = () => on.pressBody(sale, "10.00", tenderId);
  expect((await on.press(sale, await body())).status).toBe(200);
  const first = tillCount ? await countOnTill(tabId) : await s.count();
  const correction = (await on.correctionsOf(sale))[0]!.id;
  const override = { personId: v.adminId, pin: "1234" };
  const discard = async () => {
    const open = (await on.correctionsOf(sale)).find((c) => c.state === "open")!;
    const answer = await send(
      v.app,
      v.cookie,
      "POST",
      `/api/invoice-corrections/${open.id}/close`,
      { override },
    );
    expect(answer.json).toMatchObject({ state: "discarded" });
  };
  const card = () =>
    send(v.app, v.cookie, "POST", `/api/transactions/${sale}/refunds`, {
      submissionId: randomUUID(),
      tenderId,
      appliedAmount: "10.00",
      tipAmount: "0.00",
      reason: "Cold",
      override,
      invoiceCorrectionId: correction,
    });
  const show = (id: string) =>
    s.events.push({
      id,
      status: "REFUNDED",
      amount: decimal("10.00"),
      timestamp: first.sentAt!,
    });
  return { ...s, sale, tabId, on, body, discard, card, show, correction };
}

it.each(["manager", "manager then number", "failed then number", "provider"])(
  "returns a correction to a copy before receipt refund: %s",
  async (order) => {
    const old = at;
    await stampDeployment(old.venue.db, "preproduction");
    let spare!: AdvanceVenue;
    const s = await receiptRefund(true, async () => {
      spare = await takeOverOnCopy(old);
    });
    if (order !== "provider")
      expect(
        (await reviewCounted(order === "failed then number" ? "failed" : "completed")).status,
      ).toBe(200);
    if (order !== "manager") s.show("number");
    await s.recover(240000);
    const now = new Date(old.venue.clock.now().instant.getTime() + 900000);
    await comesBack(old, spare, now);
    await comesBack(old, spare, now);
    const v = spare.venue;
    expect(v.db.select().from(refunds).all()).toMatchObject([
      {
        state: "completed",
        reviewedBy: order === "provider" ? null : old.venue.adminId,
        providerRefundRef: order === "manager" ? null : "number",
      },
    ]);
    expect(
      v.db
        .select()
        .from(sales)
        .orderBy(sql`rowid`)
        .all()
        .map((r) => r.total),
    ).toEqual([3000, -1000]);
    expect((await balanceOf(v, s.tabId)).json.outstanding).toBe("0.00");
  },
);

it("reviews a counted refund on an ordinary payment with a receipt", async () => {
  const s = await receiptRefund(true);
  const row = at.venue.db.select().from(refunds).get()!;
  const manager = await managementPayments(at.venue, row.failedAt!);
  const list = await manager("/management-api/payments/bill-refunds", undefined, "GET");
  expect(list.json).toMatchObject([
    { refundId: row.id, workingOrderId: s.tabId, appliedAmount: "10.00" },
  ]);
  expect(await reviewCounted("completed")).toMatchObject({
    status: 200,
    json: { outcome: "completed" },
  });
  expect(at.venue.db.select().from(refunds).all()).toMatchObject([
    { state: "completed", reviewedBy: at.venue.adminId },
  ]);
});

it("names the manager who recorded the receipt refund in Orders", async () => {
  const s = await receiptRefund();
  const { sentAt, failedAt } = at.venue.db.select().from(refunds).get()!;
  const detail = await inTx(at.venue, (tx) => readOrderDetail(tx, s.tabId, "all", false));
  expect(detail.tenders).toMatchObject([
    { refunds: [{ provider: "fake", sentAt, recordedBy: "Administrator", recordedAt: failedAt }] },
  ]);
});

it("files only the correction amount when both card refunds arrive", async () => {
  const s = await receiptRefund();
  expect((await s.card()).status).toBe(200);
  s.show("one");
  s.show("two");
  await s.recover(240000);
  expect((await s.on.readCorrection(s.correction)).json).toMatchObject({
    state: "filed",
    gross: "10.00",
  });
  expect(
    at.venue.db
      .select()
      .from(sales)
      .all()
      .map((row) => row.total),
  ).toEqual([3000, -1000]);
  expect((await balanceOf(at.venue, s.tabId)).json.outstanding).toBe("10.00");
});

it("shows the shortfall when a discarded correction's refund arrives", async () => {
  const s = await receiptRefund();
  await s.discard();
  s.show("first");
  await s.recover();
  expect((await balanceOf(at.venue, s.tabId)).json.outstanding).toBe("10.00");
});

it.each(["receipt", "give back"])(
  "rechecks the %s before sending after a manager counts a refund",
  async (route) => {
    const s = await receiptRefund();
    const giveBack = route === "give back";
    if (giveBack) await s.discard();
    const body = giveBack ? await s.body() : undefined;
    expect((await (giveBack ? s.on.press(s.sale, body!) : s.card())).status).toBe(200);
    const next = {
      ...body,
      refundsSeen: (await s.on.viewOf(s.sale)).refundIds,
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    };
    const check = checks.checkBeforeRefund;
    const pause = vi.spyOn(checks, "checkBeforeRefund").mockImplementationOnce(async (...args) => {
      const result = await check(...args);
      await s.count();
      if (giveBack) await s.discard();
      return result;
    });
    try {
      const answer = await (giveBack ? s.on.press(s.sale, next) : s.card());
      expect(s.posts).toHaveLength(2);
      expect(answer.status).toBe(409);
      expect(answer.json).toMatchObject({ code: "give_back.changed" });
    } finally {
      pause.mockRestore();
    }
  },
);

it("stops a second send when SumUp first lists the counted refund at the final check", async () => {
  const s = await partialRefund();
  await s.count();
  const check = checks.checkBeforeRefund;
  const pause = vi.spyOn(checks, "checkBeforeRefund").mockImplementationOnce(async (...args) => {
    const result = await check(...args);
    s.show();
    return result;
  });
  try {
    await s.part();
    expect(s.posts).toEqual(["5.00"]);
    await s.recover();
    expect(
      at.venue.db
        .select()
        .from(refunds)
        .all()
        .filter((r) => r.state === "completed"),
    ).toMatchObject([{ providerRefundRef: "first", appliedAmount: 500 }]);
  } finally {
    pause.mockRestore();
  }
});

it("stops a second card send if a manager counts the first after the check", async () => {
  const s = await partialRefund();
  const check = checks.checkBeforeRefund;
  const pause = vi.spyOn(checks, "checkBeforeRefund").mockImplementationOnce(async (...args) => {
    const result = await check(...args);
    await s.count();
    s.show();
    return result;
  });
  try {
    const again = await s.part();
    expect(s.posts).toHaveLength(1);
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ code: "bill.changed", params: { workingOrderId: s.tabId } });
    expect(at.venue.db.select().from(refunds).all()).toHaveLength(1);
  } finally {
    pause.mockRestore();
  }
});

it.each(["card", "cash"])(
  "stops a %s part refund when the earlier one settles after the check",
  async (method) => {
    const s = await partialRefund();
    await s.count();
    const check = checks.checkBeforeRefund;
    const pause = vi.spyOn(checks, "checkBeforeRefund").mockImplementationOnce(async (...args) => {
      const result = await check(...args);
      s.show();
      await s.recover();
      expect(at.venue.db.select().from(refunds).get()?.state).toBe("completed");
      return result;
    });
    try {
      const again = await s.part(method === "cash");
      expect(s.posts).toHaveLength(1);
      expect(again.status, JSON.stringify(again.json)).toBe(409);
      expect(again.json).toEqual({ code: "bill.changed", params: { workingOrderId: s.tabId } });
      expect(at.venue.db.select().from(refunds).all()).toHaveLength(1);
    } finally {
      pause.mockRestore();
    }
  },
);

it("allows another part refund after the first settled", async () => {
  const s = await partialRefund();
  s.show();
  await s.recover();
  expect(at.venue.db.select().from(refunds).get()?.state).toBe("completed");
  expect((await s.part()).status).toBe(200);
  expect(s.posts).toHaveLength(2);
});

it.each(["down", "missing"] as const)(
  "does not send to the second card when the first card cannot be checked (%s)",
  async (problem) => {
    const v = at.venue;
    const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
    const a = await takeContribution(v, tabId, "20.00", { method: "card" });
    const b = await takeContribution(v, tabId, "10.00", { method: "card" });
    expect((await reopenInPlace(v, tabId)).status).toBe(200);
    expect((await cancelItemHttp(v.db, v.app, v.cookie, tabId, 2)).status).toBe(200);
    const s = provider();
    await refundAsManager(v, tabId, a, "10.00", { overpaid: true });
    const first = await s.count();
    s[problem].add(first.providerPaymentRef!);
    const again = await refundAsManager(v, tabId, b, "10.00", { overpaid: true });
    expect(s.posts).toHaveLength(1);
    expect(again.json).toEqual({
      code: "bill.refund_not_sent",
      params: { provider: "fake" },
    });
    expect(again.status).toBe(409);
  },
);

async function handleRefundAlert() {
  const v = at.venue;
  const { id } = v.db.get<{ id: string }>(
    sql`select id from incidents where code='bill.refund_found'`,
  )!;
  await inTx(v, (tx) =>
    markIncidentHandled(tx, { id, personId: v.adminId, handledAt: v.clock.now().instant }),
  );
}

function alerts() {
  return at.venue.db
    .all<{ code: string }>(sql`select code from incidents where code like 'bill.%refund%'`)
    .map((r) => r.code);
}

async function counted(full = false) {
  const v = at.venue;
  const { tabId: id } = await seatedWith(v, "Octopus", "Croquettes");
  if (full) await takeContribution(v, id, "20.00");
  const payment = await takeContribution(v, id, full ? "10.00" : "30.00", { method: "card" });
  expect((await reopenInPlace(v, id)).status).toBe(200);
  expect((await cancelItemHttp(v.db, v.app, v.cookie, id, 2)).status).toBe(200);
  const s = provider();
  const refund = (cashInstead = false, submissionId = randomUUID()) =>
    refundAsManager(v, id, payment, "10.00", {
      submissionId,
      overpaid: true,
      ...(cashInstead ? { cashInstead: true } : {}),
    });
  await refund();
  const first = await s.count();
  const show = (eventId = "first", status = "REFUNDED") =>
    s.events.push({ id: eventId, status, amount: decimal("10.00"), timestamp: first.sentAt! });
  const daily = (amount = "10.00", refs = ["first"]) =>
    inTx(v, (tx) => {
      const row = tx.select().from(payments).where(eq(payments.billPaymentId, payment)).get()!;
      return storeFoundRefunds(
        tx,
        { nodeId: v.cfg.nodeId, now: v.clock.now().instant },
        row.id,
        refs.map((providerRefundRef) => ({
          providerRefundRef,
          amount: decimal(amount),
          at: new Date(first.sentAt!),
        })),
      );
    });
  const keep = () =>
    send(v.app, v.cookie, "POST", `/api/working-orders/${id}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid: "10.00",
    });
  return {
    ...s,
    id,
    payment,
    show,
    refund,
    daily,
    first,
    keep,
    rows: () => v.db.select().from(refunds).all(),
  };
}

it.each(["REFUNDED", "PENDING"])(
  "refuses a second refund while SumUp lists the first as %s",
  async (status) => {
    const s = await counted();
    s.show("first", status);
    expect(await s.daily()).toEqual([]);
    const attempt = await s.refund();
    expect(attempt.status).toBe(409);
    expect(attempt.json).toMatchObject(
      status === "PENDING"
        ? { code: "bill.refund_in_progress" }
        : { code: "bill.refund_confirmed", params: { provider: "fake", money: "10.00" } },
    );
    expect(s.posts).toHaveLength(1);
    expect(s.rows()).toHaveLength(1);
  },
);
it.each(["cash", "tip"])("refuses %s if SumUp lists the refund", async (way) => {
  const s = await counted();
  s.show();
  expect((await (way === "cash" ? s.refund(true) : s.keep())).status).toBe(409);
  expect(s.rows().map((r) => r.state)).toEqual(["completed"]);
  expect(alerts()).toEqual([]);
});
it("alerts managers when a refund arrives after the difference was kept as a tip", async () => {
  const s = await counted();
  expect((await s.keep()).status).toBe(200);
  s.show();
  await s.recover();
  expect(alerts()).toEqual(["bill.refund_found"]);
  expect((await balanceOf(at.venue, s.id)).json.outstanding).toBe("10.00");
});
it("permits cash during an outage and records the late refund only once", async () => {
  const s = await counted();
  s.down.add(s.first.providerPaymentRef!);
  expect((await s.refund(true)).status).toBe(200);
  s.down.clear();
  s.show();
  const returnedAt = new Date(Date.parse(s.first.sentAt!) + 30000).toISOString();
  s.events[0]!.timestamp = returnedAt;
  await s.recover();
  expect(at.venue.db.select().from(paymentRefunds).all()).toMatchObject([
    { providerRefundRef: "first", createdAt: returnedAt },
  ]);
  expect(await s.daily()).toEqual([]);
  expect(s.rows().map((r) => r.state)).toEqual(["completed", "completed"]);
  expect(alerts()).toEqual(["bill.refund_found"]);
});
it.each([true, false])("assigns each equal refund once, simultaneous %s", async (together) => {
  const s = await counted();
  expect((await s.refund()).status).toBe(200);
  expect(s.posts).toHaveLength(2);
  s.show();
  if (!together) {
    await s.recover();
    expect(s.rows().map((r) => r.state)).toEqual(["failed", "completed"]);
    expect(alerts()).toEqual([]);
  }
  s.show("second");
  await s.recover(240000);
  await s.recover(360000);
  expect(
    s
      .rows()
      .map((r) => r.providerRefundRef)
      .sort(),
  ).toEqual(["first", "second"]);
  expect(alerts()).toEqual(["bill.refund_found"]);
});
it("stops automatic checks after a week", async () => {
  const s = await counted();
  s.reads.length = 0;
  await s.recover(7 * 86400000 + 1);
  expect(s.reads).toEqual([]);
});

it("checks before keeping the difference from the Dashboard", async () => {
  const v = at.venue;
  const s = await counted();
  const app = new Hono();
  mountOrdersApi(
    app,
    {
      db: v.db,
      backend: v.backend,
      cfg: v.cfg,
      tradingContext: v.cfg,
      money: {
        admission: testTradingAdmission(),
        clock: v.clock,
        refundProviderFor: async () => v.card,
        invoiceEmailAvailable: async () => false,
      },
      invoiceEmailAvailable: async () => false,
    },
    () => {},
  );
  const session = await inTx(v, (tx) =>
    startManagementSession(tx, { method: "password", personId: v.adminId }),
  );
  s.show();
  const answer = await send(
    app,
    `${MANAGEMENT_COOKIE}=${session.token}`,
    "POST",
    `/management-api/orders/${s.id}/overpaid/keep-as-tip`,
    { submissionId: randomUUID(), overpaid: "10.00" },
  );
  expect(answer.status).toBe(409);
  expect(answer.json).toMatchObject({
    code: "bill.refund_confirmed",
    params: { provider: "fake", money: "10.00" },
  });
  expect(s.rows()[0]?.state).toBe("completed");
});

it.each(["receipt", "give back", "correction", "card retry", "cash retry"])(
  "checks an earlier refund before paying on a %s",
  async (way) => {
    const v = at.venue;
    const on = dayCloseReopenedSteps(() => at).advances;
    const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
    await takeContribution(v, tabId, "30.00", { method: "card" });
    const sale = v.db.select().from(sales).where(eq(sales.workingOrderId, tabId)).get()!.id;
    const tenderId = await on.tenderOf(sale);
    const override = { personId: v.adminId, pin: "1234" };
    const s = provider();
    const body = await on.pressBody(sale, "10.00", tenderId);
    const correction = await openedCorrection(
      v,
      sale,
      {
        submissionId: randomUUID(),
        gross: "10.00",
        reasonId: body.reasonId,
        note: "Cold",
        expectedSplit: await previewedSplit(v, sale, { gross: "10.00" }),
        override,
      },
      v.cookie,
    );
    const card = (submissionId = randomUUID()) =>
      send(v.app, v.cookie, "POST", `/api/transactions/${sale}/refunds`, {
        submissionId,
        tenderId,
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Cold",
        override,
        invoiceCorrectionId: correction,
      });
    const press = randomUUID();
    const cash = () =>
      send(v.app, v.cookie, "POST", `/api/invoice-corrections/${correction}/cash`, {
        submissionId: press,
        amount: "10.00",
        cashInstead: true,
        override,
      });
    const start = await card(way === "card retry" ? press : randomUUID());
    expect(start.status, JSON.stringify(start.json)).toBe(200);
    const first = await s.count();
    if (way === "cash retry") {
      const paid = await cash();
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    }
    s.events.push({
      id: "seen",
      amount: decimal("10.00"),
      status: "REFUNDED",
      timestamp: first.sentAt!,
    });
    if (way === "card retry" || way === "cash retry") {
      s.reads.length = 0;
      const repeat = await (way === "card retry" ? card(press) : cash());
      expect(repeat.status, JSON.stringify(repeat.json)).toBe(200);
      expect(s.reads).toEqual([]);
      expect(s.posts).toHaveLength(1);
      expect(v.db.select().from(refunds).all()).toHaveLength(way === "card retry" ? 1 : 2);
      return;
    }
    const answer =
      way === "correction"
        ? await cash()
        : way === "receipt"
          ? await card()
          : await on.press(sale, body);
    expect(
      v.db.select().from(refunds).where(eq(refunds.id, first.id)).get()?.state,
      JSON.stringify(answer.json),
    ).toBe("completed");
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toMatchObject({
      code: "bill.refund_confirmed",
      params: { provider: "fake", money: "10.00" },
    });
    expect(s.posts).toHaveLength(1);
  },
);

it("does not revisit a refusal from SumUp", async () => {
  const s = await counted();
  s.show("no", "FAILED");
  await s.recover();
  expect(s.rows()[0]?.providerStatus).toBe("failed");
  s.reads.length = 0;
  await s.recover(3600000);
  expect(s.reads).toEqual([]);
});

it("requires a provider number and preserves the person's decision", async () => {
  const s = await counted();
  const db = at.venue.db;
  const change = (fields: Partial<typeof refunds.$inferInsert>) =>
    db.update(refunds).set(fields).where(eq(refunds.id, s.first.id)).run();
  const finished = {
    state: "completed",
    providerStatus: "completed",
    completedAt: s.first.sentAt,
  } as const;
  expect(() => change(finished)).toThrow();
  expect(() => change({ ...finished, providerRefundRef: "x", failedAt: null })).toThrow();
  expect(() =>
    change({ ...finished, providerRefundRef: "x", attestationNote: "changed" }),
  ).toThrow();
  s.show();
  await s.recover();
  expect(s.rows()[0]?.state).toBe("completed");
  expect(() => change({ state: "failed", completedAt: null })).toThrow();
});

it("raises one alert even when the whole card payment went back twice", async () => {
  const s = await counted(true);
  expect((await s.refund(true)).status).toBe(200);
  s.show();
  await s.recover();
  await s.recover(240000);
  expect(alerts()).toEqual(["bill.refund_found"]);
});

it("stops a fresh refund of part of the payment even when the payment still has money", async () => {
  const s = await counted();
  s.show();
  const result = await refundAsManager(at.venue, s.id, s.payment, "10.00");
  expect(s.posts).toHaveLength(1);
  expect(result.status).toBe(409);
});

it("keeps cash available after a count and alerts if the numbered refund later succeeds", async () => {
  const s = await counted();
  s.show("first", "PENDING");
  await s.recover();
  const cash = await s.refund(true);
  expect(cash.status, JSON.stringify(cash.json)).toBe(200);
  s.events.length = 0;
  s.show();
  await s.recover(240000);
  expect(alerts()).toEqual(["bill.refund_found"]);
  expect((await balanceOf(at.venue, s.id)).json.outstanding).toBe("10.00");
  expect(
    at.venue.db
      .select()
      .from(refunds)
      .all()
      .filter((r) => r.method === "card"),
  ).toMatchObject([{ state: "completed", providerRefundRef: "first" }]);
});

it("does not forget an in-progress event when a later list is empty", async () => {
  const s = await counted();
  s.show("first", "PENDING");
  await s.recover();
  s.events.length = 0;
  expect((await s.refund()).status).toBe(409);
  expect(s.posts).toHaveLength(1);
});

it.each([true, false])("returns the original reply on a retry, cash %s", async (cash) => {
  const s = await counted();
  const submission = randomUUID();
  expect((await s.refund(cash, submission)).status).toBe(200);
  if (cash) s.show();
  else s.down.add(s.first.providerPaymentRef!);
  expect((await s.refund(cash, submission)).status).toBe(200);
  expect(s.rows()).toHaveLength(2);
  expect(s.posts).toHaveLength(cash ? 1 : 2);
});

it("keeps a refund identified by its own request on that request", async () => {
  const s = await counted();
  await s.refund();
  const second = await s.count();
  Object.assign(at.venue.card, {
    existingRefundRefs: undefined,
    lookupRefund: async ({ refundId }: { refundId: string }) =>
      refundId === second.id
        ? {
            kind: "match",
            providerRefundRef: "exact",
            outcome: "completed",
            providerStatus: "SUCCESSFUL",
            at: new Date(second.sentAt!),
          }
        : { kind: "none" },
  });
  await s.recover();
  expect(s.rows().map((r) => r.state)).toEqual(["failed", "completed"]);
  expect((await s.refund()).status).toBe(409);
  expect(s.posts).toHaveLength(2);
});

it("stores an unrelated refund in the daily check", async () => {
  const s = await counted();
  expect(await s.daily("4.00")).toHaveLength(1);
});

it.each(["REFUNDED", "PENDING"])(
  "stops another send when a failed entry precedes an equal %s refund",
  async (status) => {
    const s = await counted();
    s.show("failed", "FAILED");
    s.show("later", status);
    const result = await s.refund();
    expect(s.posts).toHaveLength(1);
    expect(result.status).toBe(409);
    expect(s.rows()[0]?.providerRefundRef).toBe("later");
  },
);

it("records one equal event and leaves the other to the daily check", async () => {
  const s = await counted();
  s.show("ours");
  s.show();
  await s.recover();
  expect(s.rows()[0]?.providerRefundRef).toBe("ours");
  expect(await s.daily("10.00", ["ours", "first"])).toHaveLength(1);
});

it("allows cash when a running recovery check cannot get an answer", async () => {
  const s = await counted();
  let start!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  let finish!: () => void;
  const result = new Promise<{ kind: "unreachable" }>((resolve) => {
    finish = () => resolve({ kind: "unreachable" });
  });
  Object.assign(at.venue.card, {
    lookupRefund: () => {
      start();
      return result;
    },
  });
  const recovery = s.recover();
  await started;
  const cash = s.refund(true);
  const timer = setTimeout(finish, 100);
  try {
    expect((await cash).status).toBe(200);
  } finally {
    clearTimeout(timer);
    finish();
    await recovery;
  }
});

it.each([false, true])(
  "does not warn again for an unrelated later refund (handled: %s)",
  async (handled) => {
    const s = await counted();
    const v = at.venue;
    if (handled) {
      expect((await s.refund(true)).status).toBe(200);
      s.show();
      await s.recover();
      expect(alerts()).toEqual(["bill.refund_found"]);
      await handleRefundAlert();
    } else {
      s.show();
      expect((await s.refund()).status).toBe(409);
      expect(alerts()).toEqual([]);
    }
    expect((await refundAsManager(v, s.id, s.payment, "3.00")).status).toBe(200);
    s.events.push({
      id: "unrelated",
      amount: decimal("3.00"),
      status: "REFUNDED",
      timestamp: v.clock.now().instant.toISOString(),
    });
    await s.recover();
    expect(s.rows().at(-1)?.state).toBe("completed");
    expect(alerts()).toEqual(handled ? ["bill.refund_found"] : []);
  },
);

it("allows cash but stops another card send when the provider cannot open", async () => {
  const v = at.venue;
  const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
  const payment = await takeContribution(v, tabId, "10.00", { method: "card" });
  const s = provider();
  const answer = await refundAsManager(v, tabId, payment, "5.00");
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect((await s.count()).billPaymentId).toBe(payment);
  const deps = {
    admission: testTradingAdmission(),
    db: v.db,
    backend: v.backend,
    clock: v.clock,
    cfg: v.cfg,
    refundProviderFor: async () => {
      throw new Error("provider unavailable");
    },
  };
  const checkCash = await checkBeforeRefund(deps, tabId, false);
  await inTx(v, async (tx) => expect(checkCash!(tx)).toBeUndefined());
  await expect(checkBeforeRefund(deps, tabId, true)).rejects.toMatchObject({
    code: "bill.refund_not_sent",
  });
});

it("replays a stored Give back press before asking about its counted refund", async () => {
  const v = at.venue;
  const on = dayCloseReopenedSteps(() => at).advances;
  const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
  await takeContribution(v, tabId, "30.00", { method: "card" });
  const sale = v.db.select().from(sales).where(eq(sales.workingOrderId, tabId)).get()!.id;
  const body = await on.pressBody(sale, "10.00", await on.tenderOf(sale));
  const s = provider();
  const start = await on.press(sale, body);
  expect(start.status, JSON.stringify(start.json)).toBe(200);
  const first = await s.count();
  s.events.push({
    id: "late",
    amount: decimal("10.00"),
    status: "REFUNDED",
    timestamp: first.sentAt!,
  });
  s.reads.length = 0;
  const repeat = await on.press(sale, body);
  expect(repeat.status, JSON.stringify(repeat.json)).toBe(200);
  expect(s.reads).toEqual([]);
  expect(s.posts).toHaveLength(1);
});

it("checks a numbered pending refund once a day after a week until it settles", async () => {
  const s = await counted();
  const day = 86400000;
  s.show("first", "PENDING");
  await s.recover();
  expect(s.rows()[0]).toMatchObject({ providerRefundRef: "first", providerStatus: "pending" });
  s.reads.length = 0;
  await s.recover(8 * day);
  await s.recover(8 * day + 3600000);
  expect(s.reads).toHaveLength(1);
  s.events.length = 0;
  s.show();
  await s.recover(9 * day);
  await s.recover(10 * day);
  expect(s.reads).toHaveLength(2);
  expect(s.rows().map((r) => r.state)).toEqual(["completed"]);
});

it.each(["bill", "give back", "receipt"])(
  "records a separate terminal refund on a %s while SumUp is silent",
  async (route) => {
    const v = at.venue;
    const on = dayCloseReopenedSteps(() => at).advances;
    const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
    const reader = await takeContribution(v, tabId, "20.00", { method: "card" });
    const paid = await on.cash(tabId, "10.00", {
      method: "card",
      entry: "manual",
      tendered: undefined,
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const s = provider();
    const sale = v.db.select().from(sales).where(eq(sales.workingOrderId, tabId)).get()!.id;
    const ways = (await on.viewOf(sale)).ways;
    const manual = ways.find((way) => way.manual)!.way;
    const connected = ways.find((way) => !way.manual && way.way !== "cash")!.way;
    if (route === "bill") {
      expect((await reopenInPlace(v, tabId)).status).toBe(200);
      expect((await cancelItemHttp(v.db, v.app, v.cookie, tabId, 2)).status).toBe(200);
      await refundAsManager(v, tabId, reader, "10.00", { overpaid: true });
    } else {
      const start = await on.press(sale, await on.pressBody(sale, "10.00", connected));
      expect(start.status, JSON.stringify(start.json)).toBe(200);
    }
    const first = await s.count();
    s.down.add(first.providerPaymentRef!);
    const correction = (await on.correctionsOf(sale))[0]?.id;
    if (route === "give back") {
      const closed = await send(
        v.app,
        v.cookie,
        "POST",
        `/api/invoice-corrections/${correction}/close`,
        {
          override: { personId: v.adminId, pin: "1234" },
        },
      );
      expect(closed.json).toMatchObject({ state: "discarded" });
    }
    const record = async (separate: boolean) => {
      const tenderId = separate ? manual : connected;
      return route === "bill"
        ? await refundAsManager(
            v,
            tabId,
            separate ? (paid.json.payment as { id: string }).id : reader,
            "10.00",
            {
              overpaid: true,
              manualConfirmed: true,
            },
          )
        : route === "give back"
          ? await on.press(sale, {
              ...(await on.pressBody(sale, "10.00", tenderId)),
              manualConfirmed: true,
            })
          : await send(v.app, v.cookie, "POST", `/api/transactions/${sale}/refunds`, {
              invoiceCorrectionId: correction,
              submissionId: randomUUID(),
              tenderId,
              appliedAmount: "10.00",
              tipAmount: "0.00",
              reason: "Cold",
              manualConfirmed: true,
              override: { personId: v.adminId, pin: "1234" },
            });
    };
    expect((await record(false)).json).toMatchObject({ code: "bill.refund_not_sent" });
    const answer = await record(true);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(v.db.select().from(refunds).all().at(-1)).toMatchObject({
      state: "completed",
      manual: true,
      appliedAmount: 1000,
    });
    expect(s.posts).toHaveLength(1);
  },
);

async function lateAdvance(
  kind: "single" | "split" | "whole" | "empty" | "six" = "single",
  beforeSend?: () => Promise<void>,
  beforeCount?: () => Promise<void>,
  tillCount = false,
) {
  const on = dayCloseReopenedSteps(() => at);
  const whole = kind === "whole";
  const empty = kind === "empty" || kind === "six";
  const amount = kind === "six" ? "6.00" : whole || empty ? "10.00" : "5.00";
  const id = await on.advances.seated(...Array<string>(whole ? 4 : 3).fill("Small plate"));
  const sale = await on.advances.cardDeposit(id, kind === "split" ? "5.00" : "10.00", "reader");
  if (whole || kind === "split") await on.advances.advance(id, "5.00");
  for (let n = whole || empty ? 3 : 2; n > 0; n--) await on.onAdvance.cancel(id, "Small plate");
  await beforeSend?.();
  const s = provider();
  await on.onAdvance.refundAdvance(id, sale, amount);
  await beforeCount?.();
  const first = tillCount ? await countOnTill(id) : await s.count();
  const show = () =>
    s.events.push({
      id: "late",
      amount: decimal(amount),
      status: "REFUNDED",
      timestamp: first.sentAt!,
    });
  const balance = () => on.onAdvance.balance(id);
  const cash = async () => {
    const payment = (await balance()).payments.find((p) => p.saleId === sale)!;
    return refundAsManager(at.venue, id, payment.id, amount, { overpaid: true, cashInstead: true });
  };
  const print = async () => {
    const v = at.venue;
    const party = {
      partyId: v.db.select().from(workingOrders).where(eq(workingOrders.id, id)).get()!.partyId!,
    };
    await serve(v, party, id);
    const result = await printBill(v, party, id);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
  };
  const totals = () =>
    at.venue.db
      .select()
      .from(sales)
      .orderBy(sql`rowid`)
      .all()
      .map((row) => row.total);
  return { ...s, cash, show, balance, sale, id, print, totals };
}

it("lists a counted reader deposit once with the person and time from the till", async () => {
  const s = await lateAdvance("single", undefined, undefined, true);
  const row = at.venue.db.select().from(refunds).get()!;
  const manager = await managementPayments(at.venue, row.failedAt!);
  const list = await manager("/management-api/payments/bill-refunds", undefined, "GET");
  expect(list.status).toBe(200);
  expect(list.json).toMatchObject([
    {
      refundId: row.id,
      workingOrderId: s.id,
      appliedAmount: "5.00",
      countedBy: "Administrator",
      countedAt: row.failedAt,
      provider: row.provider,
    },
  ]);
});

async function reviewCounted(outcome: "completed" | "failed") {
  const v = at.venue;
  const row = v.db.select().from(refunds).get()!;
  const manager = await managementPayments(
    v,
    new Date(Date.parse(row.sentAt!) + 90000).toISOString(),
  );
  return manager(`/management-api/payments/bill-refunds/${row.id}/attest`, {
    outcome,
    pin: "1234",
    note: "Checked with SumUp",
  });
}

it.each(["failed", "completed"] as const)(
  "reviews a counted reader deposit as %s and counts a later confirmation once",
  async (outcome) => {
    const s = await lateAdvance("single", undefined, undefined, true);
    const v = at.venue;
    const rows = () =>
      v.db
        .select()
        .from(refunds)
        .orderBy(sql`rowid`)
        .all();
    expect(await reviewCounted(outcome)).toMatchObject({ status: 200, json: { outcome } });
    expect(rows()[0]).toMatchObject({
      state: "failed",
      reviewedBy: v.adminId,
      reviewNote: "Checked with SumUp",
    });
    if (outcome === "completed") {
      expect(rows()[1]).toMatchObject({
        state: "completed",
        lateRefundOf: rows()[0]!.id,
        attestedBy: v.adminId,
        attestationNote: "Checked with SumUp",
        providerStatus: null,
      });
    } else expect(rows()).toHaveLength(1);
    expect((await reviewCounted(outcome)).status).toBe(409);
    await s.recover();
    expect(s.totals()).toEqual(outcome === "completed" ? [1000, -500] : [1000]);
    s.show();
    await s.recover(240000);
    await s.recover(360000);
    expect(rows()).toHaveLength(2);
    expect(rows().filter((r) => r.providerRefundRef === "late")).toHaveLength(1);
    expect(s.totals()).toEqual([1000, -500]);
    expect((await s.balance()).overpaid).toBe("0.00");
  },
);

it("refuses a stale manager decision after SumUp confirms a counted deposit refund", async () => {
  const s = await lateAdvance("single", undefined, undefined, true);
  s.show();
  await s.recover();
  expect(s.totals()).toEqual([1000, -500]);
  expect(await reviewCounted("completed")).toMatchObject({
    status: 409,
    json: { code: "bill.refund_not_stuck" },
  });
});

it("returns the remaining deposit in cash after SumUp confirms a manager-reviewed part refund", async () => {
  const s = await lateAdvance("single", undefined, undefined, true);
  expect((await reviewCounted("completed")).status).toBe(200);
  await s.recover();
  s.show();
  await s.recover(240000);
  await dayCloseReopenedSteps(() => at).onAdvance.cancel(s.id, "Small plate");
  const result = await s.cash();
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect((await s.balance()).overpaid).toBe("0.00");
});

it.each([true, false])(
  "records a failed answer once for a counted reader deposit, already filed %s",
  async (filed) => {
    const s = await lateAdvance("single", undefined, undefined, true);
    expect((await reviewCounted("completed")).status).toBe(200);
    if (filed) await s.recover();
    expect(s.totals()).toEqual(filed ? [1000, -500] : [1000]);
    s.show();
    s.events[0]!.status = "FAILED";
    await s.recover(240000);
    await s.recover(360000);
    expect(at.venue.db.select().from(refunds).get()).toMatchObject({
      providerStatus: "failed",
      providerRefundRef: "late",
    });
    expect(
      at.venue.db.all(
        sql`select code from incidents where code = 'payment.tender_refund_outcome_conflict'`,
      ),
    ).toHaveLength(1);
    await s.print();
    expect(s.totals()).toEqual([1000, -500, 0]);
    expect(
      at.venue.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!.status,
    ).toBe("settled");
  },
);

async function equalDepositReturn(order: string) {
  const s = await lateAdvance("single", undefined, undefined, true);
  const v = at.venue;
  const first = v.db.select().from(refunds).get()!;
  const when = (age: number) => new Date(Date.parse(first.sentAt!) + age).toISOString();
  const payment = (await s.balance()).payments.find((p) => p.saleId === s.sale)!;
  const reply = await refundAsManager(
    { ...v, app: v.appAt(clockAtIso(when(70000))) },
    s.id,
    payment.id,
    "5.00",
    {
      overpaid: true,
      ...(order === "outside" && { outside: true, outsideNote: "SumUp app" }),
      ...(order === "cash" && { cashInstead: true }),
    },
  );
  expect(reply.status, JSON.stringify(reply.json)).toBe(200);
  return { s, v, first, when };
}

it.each([
  ["first", true],
  ["second", true],
  ["first", false],
  ["second", false],
  ["already filed", true],
  ["provider first", true],
] as const)(
  "holds the unnumbered overlapping deposit refund when the %s has a number, printed %s",
  async (numbered, printed) => {
    const { s, v, first, when } = await equalDepositReturn("card");
    const second = v.db.select().from(refunds).where(eq(refunds.state, "pending")).get()!;
    const count = await send(
      v.appAt(clockAtIso(when(131000))),
      v.cookie,
      "POST",
      `/api/working-orders/${s.id}/refunds/${second.id}/count`,
      { override: { personId: v.adminId, pin: "1234" } },
    );
    expect(count.status).toBe(200);
    const manager = await managementPayments(v, when(161000));
    const confirm = (id: string) =>
      manager(`/management-api/payments/bill-refunds/${id}/attest`, {
        outcome: "completed",
        pin: "1234",
        note: "Checked with SumUp",
      });
    if (numbered !== "provider first") {
      if (numbered !== "second") expect((await confirm(first.id)).status).toBe(200);
      expect((await confirm(second.id)).status).toBe(200);
    }
    if (numbered === "already filed") {
      await s.recover(180000);
      expect(s.totals()).toEqual([1000, -500]);
    }
    s.show();
    s.events[0]!.timestamp = when(75000);
    await s.recover(240000);
    if (numbered === "second") expect((await confirm(first.id)).status).toBe(200);
    if (numbered === "provider first") expect((await confirm(second.id)).status).toBe(200);
    await s.recover(400000);
    const firstFound = numbered === "first" || numbered === "provider first";
    const found = v.db.select().from(refunds).where(eq(refunds.providerRefundRef, "late")).get()!;
    expect(found.lateRefundOf ?? found.id).toBe(firstFound ? first.id : second.id);
    expect(s.totals()).toEqual([1000, -500]);
    expect(alerts()).toContain("bill.refund_found");
    if (printed) await s.print();
    s.events.push({ ...s.events[0]!, id: "another", timestamp: when(410000) });
    await s.recover(600000);
    await s.recover(800000);
    expect(
      v.db.select().from(refunds).where(eq(refunds.providerRefundRef, "another")).get()?.id,
    ).toBe(firstFound ? second.id : first.id);
    if (!printed) {
      await s.print();
      await takeContribution(v, s.id, "5.00");
    }
    if (printed)
      expect(
        v.db.get(sql`select acknowledged_at from incidents where code = 'bill.refund_found'`),
      ).toEqual({ acknowledged_at: null });
    expect(s.totals()).toEqual(printed ? [1000, -500, 0] : [1000, -500, -500, 500]);
    expect(v.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!.status).toBe(
      "settled",
    );
  },
);

it.each(["outside", "provider first", "manager first", "cash"])(
  "checks an equal return on a counted reader deposit: %s",
  async (order) => {
    const { s, v, first, when } = await equalDepositReturn(order);
    if (order !== "cash") {
      s.show();
      s.events[0]!.timestamp = when(75000);
    }
    if (order === "provider first") await s.recover(85000);
    expect(await reviewCounted("completed")).toMatchObject({
      status: 200,
      json: { outcome: "completed" },
    });
    await s.recover(150000);
    await s.recover(280000);
    if (order === "manager first") {
      expect(
        v.db.select().from(refunds).where(eq(refunds.id, first.id)).get()?.providerRefundRef,
      ).toBe("late");
      expect(s.totals()).toEqual([1000]);
      expect(v.db.select().from(refunds).where(eq(refunds.state, "pending")).all()).toHaveLength(1);
    } else {
      expect(s.totals()).toEqual(order === "cash" ? [1000, -500, -500] : [1000, -500]);
      expect(alerts()).toContain("bill.refund_found");
      if (order === "cash") return;
    }
    s.events.push({ ...s.events[0]!, id: "another", timestamp: when(290000) });
    await s.recover(400000);
    await s.recover(540000);
    expect(s.totals()).toEqual([1000, -500, -500]);
  },
);

it.each(["before", "waiting", "counted", "both"])(
  "brings a counted reader deposit back once, copy %s",
  async (when) => {
    await stampDeployment(at.venue.db, "preproduction");
    let copy: AdvanceVenue | undefined;
    const s = await lateAdvance(
      "single",
      async () => {
        if (when === "before") copy = await takeOverOnCopy(at);
      },
      async () => {
        if (when === "waiting") copy = await takeOverOnCopy(at);
      },
      true,
    );
    const old = at;
    const spare = copy ?? (await takeOverOnCopy(at));
    expect((await reviewCounted("completed")).status).toBe(200);
    at = spare;
    const next = provider();
    s.show();
    next.events.push(...s.events);
    if (when === "both") await next.recover(240000);
    const now = new Date(old.venue.clock.now().instant.getTime() + 900000);
    await comesBack(old, spare, now);
    await comesBack(old, spare, now);
    await next.recover(500000);
    await next.recover(700000);
    if (when === "waiting") {
      const v = spare.venue;
      const manager = await managementPayments(v, now.toISOString());
      const list = await manager("/management-api/payments/bill-refunds", undefined, "GET");
      expect(list.status).toBe(200);
      expect(list.json).toMatchObject([
        { workingOrderId: s.id, appliedAmount: "5.00", correctionOpen: true },
      ]);
      expect((await reviewCounted("completed")).status).toBe(409);
      const open = (await dayCloseReopenedSteps(() => at).advances.correctionsOf(s.sale)).find(
        (row) => row.state === "open",
      )!;
      await answerNotPaid(spare, s.id);
      const closed = await send(
        v.app,
        v.cookie,
        "POST",
        `/api/invoice-corrections/${open.id}/close`,
        {
          override: { personId: v.adminId, pin: "1234" },
        },
      );
      expect(closed.status, JSON.stringify(closed.json)).toBe(200);
      await next.recover(1200000);
      expect(s.totals()).toEqual([1000, -500]);
      await s.print();
      expect(
        v.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!.status,
      ).toBe("settled");
      expect(
        (await manager("/management-api/payments/bill-refunds", undefined, "GET")).json,
      ).toEqual([]);
    }
    expect(s.totals()).toEqual(when === "waiting" ? [1000, -500, 0] : [1000, -500]);
    expect(
      at.venue.db.select().from(refunds).where(eq(refunds.state, "completed")).all(),
    ).toHaveLength(1);
    expect(await s.balance()).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
  },
);

it("alerts when a numbered pending advance refund succeeds after cash", async () => {
  const s = await lateAdvance();
  s.show();
  s.events[0]!.status = "PENDING";
  await s.recover();
  expect(at.venue.db.select().from(refunds).get()).toMatchObject({
    providerRefundRef: "late",
    providerStatus: "pending",
  });
  const cash = await s.cash();
  expect(cash.status, JSON.stringify(cash.json)).toBe(200);
  s.events[0]!.status = "REFUNDED";
  await s.recover(240000);
  await s.recover(360000);
  expect(alerts()).toEqual(["bill.refund_found"]);
  expect((await s.balance()).outstanding).toBe("5.00");
  expect(s.totals()).toEqual([1000, -500, -500]);
  const cards = at.venue.db
    .select()
    .from(refunds)
    .orderBy(sql`rowid`)
    .all()
    .filter((r) => r.method === "card");
  expect(cards).toMatchObject([
    { state: "failed", providerRefundRef: "late" },
    { state: "completed", providerRefundRef: null, lateRefundOf: cards[0]!.id },
  ]);
  const history = await readPaymentsSince(at.venue.db, { kind: "all" });
  expect(history.find((r) => r.kind === "refund" && r.id === cards[1]!.id)).toMatchObject({
    refundReference: "late",
  });
});

it.each([true, false])(
  "alerts after a failed late insert, numbered pending advance %s",
  async (numbered) => {
    const s = await lateAdvance();
    if (numbered) {
      s.show();
      s.events[0]!.status = "PENDING";
      await s.recover();
    }
    expect((await s.cash()).status).toBe(200);
    if (!numbered) s.show();
    s.events[0]!.status = "REFUNDED";
    const db = at.venue.db;
    db.run(sql`create temp trigger refuse_late before insert on refunds when new.late_refund_of is not null
    begin select raise(abort, 'refuse late'); end`);
    try {
      s.reads.length = 0;
      await s.recover(numbered ? 240000 : 7 * 86400000 - 60000);
      expect(s.reads).toHaveLength(1);
      expect(s.totals()).toEqual([1000, -500]);
      expect(alerts()).toEqual(["bill.refund_found"]);
      if (numbered) {
        await handleRefundAlert();
        await s.recover(310000);
        expect(s.reads).toHaveLength(2);
        expect(alerts()).toEqual(["bill.refund_found"]);
      }
    } finally {
      db.run(sql`drop trigger refuse_late`);
    }
    if (!numbered) return;
    await s.recover(430000);
    expect(alerts()).toEqual(["bill.refund_found"]);
    expect(s.totals()).toEqual([1000, -500, -500]);
  },
);

it("does not give cash on a second press after the first finds the card refund of an advance", async () => {
  const s = await lateAdvance();
  s.show();
  const first = await s.cash();
  expect(first.status).toBe(409);
  expect(first.json).toMatchObject({
    code: "bill.refund_confirmed",
    params: { provider: "fake", money: "5.00" },
  });
  expect(s.totals()).toEqual([1000, -500]);
  const rows = (await s.balance()).payments[0]!.refunds;
  const stored = () => at.venue.db.select().from(refunds).all();
  expect(rows).toMatchObject(stored().map(({ id, submissionId }) => ({ id, submissionId })));
  expect(rows[0]).toMatchObject({ superseded: true });
  s.reads.length = 0;
  expect((await s.cash()).status).toBe(409);
  expect(s.reads).toEqual([]);
  await s.recover();
  expect((await s.balance()).overpaid).toBe("0.00");
  expect(stored().map((r) => [r.method, r.state])).toEqual([
    ["card", "failed"],
    ["card", "completed"],
  ]);
});

it("corrects the advance once and prints when only the first refund went through", async () => {
  const s = await lateAdvance();
  s.show();
  const event = s.events[0]!;
  event.timestamp = new Date(Date.parse(event.timestamp!) + 30000).toISOString();
  await s.recover();
  await s.recover();
  await s.print();
  expect(s.totals()).toEqual([1000, -500, 0]);
  expect(at.venue.db.select().from(paymentRefunds).all()).toMatchObject([
    { providerRefundRef: "late", createdAt: event.timestamp },
  ]);
  expect(alerts()).toEqual([]);
});

it.each([true, false])(
  "asks for the extra cash once when the advance refund arrives, printed %s",
  async (printed) => {
    const s = await lateAdvance();
    expect((await s.cash()).status).toBe(200);
    if (printed) await s.print();
    s.show();
    const atProvider = new Date(Date.parse(s.events[0]!.timestamp!) + 30000).toISOString();
    s.events[0]!.timestamp = atProvider;
    await s.recover();
    await s.recover();
    expect(s.totals()).toEqual(printed ? [1000, -500, 0] : [1000, -500, -500]);
    expect((await s.balance()).outstanding).toBe("5.00");
    if (!printed)
      expect((await s.balance()).payments[0]!.refunds[0]).toMatchObject({ superseded: true });
    expect(alerts()).toEqual(["bill.refund_found"]);
    expect(
      at.venue.db.get(sql`select params ->> 'at' as instant from incidents
      where code = 'bill.refund_found'`),
    ).toEqual({ instant: atProvider });
    await takeContribution(at.venue, s.id, "5.00");
    expect((await s.balance()).outstanding).toBe("0.00");
  },
);

it.each(["cash", "tip"])("alerts when the other payment covered the excess by %s", async (way) => {
  const s = await lateAdvance("split");
  const v = at.venue;
  const payment = (await s.balance()).payments.find((p) => p.method === "cash")!;
  const result =
    way === "cash"
      ? await refundAsManager(v, s.id, payment.id, "5.00", { overpaid: true })
      : await send(v.app, v.cookie, "POST", `/api/working-orders/${s.id}/overpaid/keep-as-tip`, {
          submissionId: randomUUID(),
          overpaid: "5.00",
        });
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  s.show();
  await s.recover();
  expect((await s.balance()).outstanding).toBe("5.00");
  expect(alerts()).toEqual(["bill.refund_found"]);
  expect(
    v.db.get(sql`select params ->> 'countedBy' as person, params ->> 'lateOutcome' as outcome
    from incidents where code = 'bill.refund_found'`),
  ).toEqual({
    person: "Administrator",
    outcome: way === "cash" ? "twice" : "tip",
  });
});

it("accounts for both equal refunds when the replacement card refund is still waiting", async () => {
  const s = await lateAdvance();
  const on = dayCloseReopenedSteps(() => at);
  await on.onAdvance.refundAdvance(s.id, s.sale, "5.00");
  expect(s.posts).toHaveLength(2);
  s.show();
  s.events.push({ ...s.events[0]!, id: "replacement" });
  await s.recover();
  await s.recover(240000);
  expect(s.totals()).toEqual([1000, -500, -500]);
  expect((await s.balance()).outstanding).toBe("5.00");
  expect(alerts()).toEqual(["bill.refund_found"]);
});

it.each([false, true])(
  "leaves a different equal refund to the daily check after a late one is accounted for, numbered %s",
  async (numbered) => {
    const s = await lateAdvance();
    s.show();
    if (numbered) {
      s.events[0]!.status = "PENDING";
      await s.recover();
      s.events[0]!.status = "REFUNDED";
    }
    await s.recover(240000);
    s.reads.length = 0;
    await s.recover(2 * 86400000);
    expect(s.reads).toEqual([]);
    const payment = (await s.balance()).payments.find((p) => p.saleId === s.sale)!;
    const v = at.venue;
    const stored = await inTx(v, (tx) => {
      const row = tx.select().from(payments).where(eq(payments.billPaymentId, payment.id)).get()!;
      return storeFoundRefunds(
        tx,
        { nodeId: v.cfg.nodeId, now: v.clock.now().instant },
        row.id,
        ["late", "another"].map((providerRefundRef) => ({
          providerRefundRef,
          amount: decimal("5.00"),
          at: new Date(s.events[0]!.timestamp!),
        })),
      );
    });
    expect(stored).toHaveLength(1);
    expect(
      v.db
        .select()
        .from(paymentRefunds)
        .all()
        .map((r) => r.providerRefundRef)
        .sort(),
    ).toEqual(["another", "late"]);
  },
);

it("retries a late refund after the records check recovers without giving cash again", async () => {
  const s = await lateAdvance();
  s.show();
  const backend = at.venue.backend;
  const check = vi.spyOn(backend, "checkIntegrity").mockResolvedValueOnce({
    ok: false,
    checked: 1,
    issues: [{ code: "predecessor-hash-mismatch", params: {} }],
  } as Awaited<ReturnType<typeof backend.checkIntegrity>>);
  try {
    await s.recover();
    expect(s.totals()).toEqual([1000]);
    expect((await s.balance()).overpaid).toBe("0.00");
    s.down.add(s.reads.at(-1)!);
    expect((await s.cash()).status).toBe(409);
    expect(alerts()).toEqual(["bill.refund_found"]);
    await handleRefundAlert();
    check.mockResolvedValueOnce({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof backend.checkIntegrity>>);
    await s.recover(240000);
    expect(alerts()).toEqual(["bill.refund_found"]);
  } finally {
    check.mockRestore();
  }
  await s.recover(300000);
  expect((await s.cash()).status).toBe(409);
  await s.print();
  expect(s.totals()).toEqual([1000, -500, 0]);
});

it("collects the whole advance returned twice before Print, without filing the repayment", async () => {
  const s = await lateAdvance("whole");
  expect((await s.cash()).status).toBe(200);
  s.show();
  await s.recover();
  expect((await s.balance()).outstanding).toBe("10.00");
  expect(s.totals()).toEqual([1000, 500, -1000]);
  await takeContribution(at.venue, s.id, "10.00");
  expect((await s.balance()).outstanding).toBe("0.00");
  expect(s.totals()).toEqual([1000, 500, -1000, 0]);
});

it.each(["empty", "six"] as const)(
  "counts a duplicate return with no dishes left, %s",
  async (kind) => {
    const s = await lateAdvance(kind);
    expect((await s.cash()).status).toBe(200);
    s.show();
    await s.recover();
    const amount = kind === "six" ? "2.00" : "10.00";
    expect((await s.balance()).outstanding).toBe(amount);
    expect(
      at.venue.db.all(
        sql`select params from incidents where code='invoice_correction.filing_refused'`,
      ),
    ).toEqual([]);
    await takeContribution(at.venue, s.id, amount);
    expect((await s.balance()).outstanding).toBe("0.00");
    expect(
      at.venue.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!.status,
    ).toBe("settled");
    expect(s.totals()).toEqual(kind === "six" ? [1000, -600, -400] : [1000, -1000]);
  },
);

async function foodAfterDoubleRefund(plates: number) {
  const s = await lateAdvance("whole");
  expect((await s.cash()).status).toBe(200);
  s.show();
  await s.recover();
  const partyId = at.venue.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!
    .partyId!;
  const { receipts } = dayCloseReopenedSteps(() => at);
  for (let i = 0; i < plates; i++) await receipts.sendDish(partyId, s.id);
  await serve(at.venue, { partyId }, s.id);
  return s;
}

it("issues both requested part receipts after repaying the excess", async () => {
  const s = await foodAfterDoubleRefund(3);
  await takeContribution(at.venue, s.id, "10.00", { ownReceipt: true });
  for (let i = 0; i < 2; i++) await takeContribution(at.venue, s.id, "5.00", { ownReceipt: true });
  expect(s.totals()).toEqual([1000, 500, -1000, 500, 500]);
});

it("keeps an earlier hold when the final card payment settles the bill", async () => {
  const s = await foodAfterDoubleRefund(1);
  const v = at.venue;
  const first = await takeContribution(v, s.id, "14.00");
  await v.db
    .update(billPayments)
    .set({ applied: 1300, held: 100 })
    .where(eq(billPayments.id, first));
  const card = await takeContribution(v, s.id, "2.00", { method: "card" });
  const read = (id: string) =>
    v.db.select().from(billPayments).where(eq(billPayments.id, id)).get();
  expect(read(first)).toMatchObject({ applied: 300, held: 1100 });
  expect(read(card)).toMatchObject({ state: "received", applied: 200 });
  expect(v.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!.status).toBe(
    "settled",
  );
});

it("settles new food and the excess together", async () => {
  const s = await foodAfterDoubleRefund(1);
  expect((await s.balance()).outstanding).toBe("15.00");
  await takeContribution(at.venue, s.id, "15.00");
  expect(s.totals()).toEqual([1000, 500, -1000, 500]);
  expect((await s.balance()).outstanding).toBe("0.00");
});

it("does not issue a deposit for part of the excess", async () => {
  const s = await lateAdvance("whole");
  expect((await s.cash()).status).toBe(200);
  s.show();
  await s.recover();
  await takeContribution(at.venue, s.id, "5.00", { ownReceipt: true });
  expect(s.totals()).toEqual([1000, 500, -1000]);
  await s.print();
  expect((await s.balance()).outstanding).toBe("5.00");
  await takeContribution(at.venue, s.id, "5.00");
  expect(s.totals()).toEqual([1000, 500, -1000, 0]);
});

it("files the refund after a switch with the same id either box would use", async () => {
  const s = await lateAdvance();
  const v = at.venue;
  const [first] = v.db.select().from(refunds).all();
  await takeOver(v, { scenario: "emergency" });
  s.show();
  await s.recover();
  expect(s.totals()).toEqual([1000, -500]);
  expect(v.db.select().from(refunds).all().at(-1)).toMatchObject({
    id: partSubmissionId(`late:${first!.id}`, 1),
    lateRefundOf: first!.id,
    counted: false,
    lastLookupAnswer: null,
  });
});

it("counts two late returns and the cash replacement", async () => {
  const s = await lateAdvance();
  await dayCloseReopenedSteps(() => at).onAdvance.refundAdvance(s.id, s.sale, "5.00");
  await s.count();
  expect((await s.cash()).status).toBe(200);
  s.show();
  await s.recover();
  s.events.push({ ...s.events[0]!, id: "second" });
  await s.recover();
  await s.recover(240000);
  expect((await s.balance()).outstanding).toBe("10.00");
  expect(s.totals()).toEqual([1000, -500, -500]);
  await s.print();
  expect((await s.balance()).outstanding).toBe("10.00");
  await takeContribution(at.venue, s.id, "10.00");
  expect((await s.balance()).outstanding).toBe("0.00");
});

it.each([true, false])(
  "lists the confirmed refund once on the Dashboard with cash %s",
  async (cash) => {
    const s = await lateAdvance();
    const original = at.venue.db.select().from(refunds).get()!;
    if (cash) expect((await s.cash()).status).toBe(200);
    s.show();
    await s.recover();
    const detail = await inTx(at.venue, (tx) => readOrderDetail(tx, s.id, "all", false));
    expect(detail.row.saleId).toBeNull();
    expect(detail.payments[0]!.refunds.map((r) => [r.method, r.state])).toEqual([
      ["card", "completed"],
      ...(cash ? [["cash", "completed"]] : []),
    ]);
    const receipt = await inTx(at.venue, (tx) => readOrderDetail(tx, s.sale, "all", false));
    for (const payment of [detail.payments[0]!, receipt.tenders[0]!]) {
      expect(payment.refunds?.[0]).toMatchObject({
        by: "Anna",
        createdAt: original.createdAt,
        provider: "fake",
        sentAt: original.sentAt,
      });
    }
    expect(receipt.tenders.flatMap((t) => t.refunds ?? []).map((r) => [r.method, r.state])).toEqual(
      [["card", "completed"], ...(cash ? [["cash", "completed"]] : [])],
    );
  },
);

it.each(["print", "pay"])(
  "leaves a deposit already deducted by %s alone when filing resumes",
  async (how) => {
    const s = await lateAdvance();
    const v = at.venue;
    s.show();
    const check = vi.spyOn(v.backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof v.backend.checkIntegrity>>);
    try {
      await s.recover();
      expect(s.totals()).toEqual([1000]);
      const partyId = v.db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!
        .partyId!;
      await addDish(v, { partyId, tabId: s.id }, at.offerFor("Small plate"), "fire");
      if (how === "print") await s.print();
      else await takeContribution(v, s.id, "5.00");
    } finally {
      check.mockRestore();
    }
    await s.recover(300000);
    expect(s.totals().reduce((a, b) => a + b, 0)).toBe(1000);
    expect(await s.balance()).toMatchObject({
      outstanding: how === "print" ? "5.00" : "0.00",
      overpaid: "0.00",
    });
  },
);

it.each(["before", "counted", "unnumbered", "missing"])(
  "returns a numbered late refund on a %s copy",
  async (when) => {
    await stampDeployment(at.venue.db, "preproduction");
    let copy: AdvanceVenue | undefined;
    const s = await lateAdvance("single", async () => {
      if (when === "before" || when === "missing") copy = await takeOverOnCopy(at);
    });
    if (when === "unnumbered") copy = await takeOverOnCopy(at);
    s.show();
    s.events[0]!.status = "PENDING";
    await s.recover();
    const spare = copy ?? (await takeOverOnCopy(at));
    s.events[0]!.status = "REFUNDED";
    await s.recover(240000);
    expect(s.totals()).toEqual([1000, -500]);
    const db = spare.venue.db;
    const now = new Date(at.venue.clock.now().instant.getTime() + 600000);
    if (when === "missing") {
      const source = at.venue.cfg.nodeId;
      const sent = await inTx(at.venue, (tx) => returns.readReturnedOriginals(tx, source));
      sent.refunds = sent.refunds.filter((r) => r.state !== "failed");
      expect(
        await inTx(spare.venue, (tx) =>
          returns.receiveReturnedOriginals(tx, source, sent, now, {
            own: {
              recordDifference: (row) =>
                savePaymentDifference(
                  tx,
                  db.get<{ id: string }>(sql`select operation_id as id from handover_activations`)!
                    .id,
                  row,
                  now,
                ),
            },
          }),
        ),
      ).toMatchObject({ complete: true });
      expect(
        db.all(sql`select code from incidents where code='handover.payment_difference'`),
      ).toHaveLength(1);
    } else {
      await comesBack(at, spare, now);
      await comesBack(at, spare, now);
      at = spare;
      await provider().recover(700000);
      const balance = await dayCloseReopenedSteps(() => spare).onAdvance.balance(s.id);
      expect(balance).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
      const history = await readPaymentsSince(db, { kind: "all" });
      expect(history.filter((r) => r.kind === "refund" && r.state === "completed")).toMatchObject([
        { refundReference: "late" },
      ]);
    }
  },
);

it.each([1, 2])(
  "deducts a late deposit refund once on a reopened bill with %i plates removed",
  async (off) => {
    const { advances, onAdvance } = dayCloseReopenedSteps(() => at);
    const id = await advances.seated("Small plate", "Small plate", "Small plate");
    const sale = await advances.cardDeposit(id, "10.00", "reader");
    await takeContribution(at.venue, id, "5.00");
    await onAdvance.reopen(id);
    for (let i = 0; i < off; i++) await onAdvance.cancel(id, "Small plate");
    const s = provider();
    await onAdvance.refundAdvance(id, sale, "5.00");
    const first = await s.count();
    s.events.push({
      id: "late",
      amount: decimal("5.00"),
      status: "REFUNDED",
      timestamp: first.sentAt!,
    });
    await s.recover();
    expect(await onAdvance.balance(id)).toMatchObject({
      outstanding: off === 1 ? "0.00" : "-5.00",
      overpaid: off === 1 ? "0.00" : "5.00",
    });
  },
);

it.each([
  ["waits", "10.00"],
  ["was refused", "10.00"],
  ["went out in cash", "5.00"],
  ["arrived late and is corrected", "5.00"],
  ["arrived late and its correction waits", "5.00"],
  ["arrived late and has no correction", "5.00"],
  ["arrived late on the closed bill", "5.00"],
  ["arrived late on the closed bill, since reopened,", "5.00"],
  ["went out in cash and arrived late", "0.00"],
  ["went out in cash and arrived late with no correction", "0.00"],
  ["went out in cash and arrived late on the closed bill", "0.00"],
])("offers only what is left of a €10.00 deposit when a €5.00 refund %s", async (how, left) => {
  const { onAdvance, receipts } = dayCloseReopenedSteps(() => at);
  const { db, backend } = at.venue;
  const offered = async (id: string) => (await onAdvance.balance(id)).payments[0]!.refundable;
  let whileWaiting: Awaited<ReturnType<typeof offered>> | undefined;
  const s = await lateAdvance("single", undefined, async () => {
    whileWaiting = await offered(db.select().from(workingOrders).get()!.id);
  });
  const late = how.includes("late");
  const closed = how.includes("closed");
  if (how.includes("cash")) expect((await s.cash()).status).toBe(200);
  else if (closed) {
    const { partyId } = db.select().from(workingOrders).where(eq(workingOrders.id, s.id)).get()!;
    await receipts.sendDish(partyId!, s.id);
  }
  if (closed) await s.print();
  if (late) s.show();
  if (how.includes("correction waits"))
    db.run(sql`create temp trigger refuse_filing before update on invoice_corrections
      when new.state = 'filed' begin select raise(abort, 'refuse filing'); end`);
  const check = vi.spyOn(backend, "checkIntegrity");
  if (how.includes("no correction"))
    check.mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof backend.checkIntegrity>>);
  try {
    const recovered = s.recover();
    if (how.includes("correction waits"))
      await expect(recovered).rejects.toBeInstanceOf(AggregateError);
    else await recovered;
  } finally {
    check.mockRestore();
    db.run(sql`drop trigger if exists refuse_filing`);
  }
  if (how.includes("reopened")) await onAdvance.reopen(s.id);
  const read = how === "waits" ? whileWaiting : await offered(s.id);
  expect(read).toEqual({ applied: left, tip: "0.00" });
});

it("alerts after a failed correction link and still checks the next bill", async () => {
  const s = await lateAdvance();
  s.show();
  const { db } = at.venue;
  db.run(sql`create trigger block_link before insert on invoice_correction_refunds
    when new.tender_refund_id in (select id from refunds where late_refund_of is not null)
    begin select raise(abort, 'link failed'); end`);
  try {
    await s.recover();
    expect.soft(alerts()).toContain("bill.refund_found");
    const { advances, onAdvance } = dayCloseReopenedSteps(() => at);
    const id = await advances.seated("Small plate", "Small plate", "Small plate");
    const sale = await advances.cardDeposit(id, "12.00", "reader");
    await onAdvance.cancel(id, "Small plate");
    s.events.length = 0;
    await onAdvance.refundAdvance(id, sale, "2.00");
    const other = db.select().from(refunds).all().at(-1)!;
    s.events.push({
      id: "other",
      amount: decimal("2.00"),
      status: "REFUNDED",
      timestamp: other.sentAt!,
    });
    await expect.soft(s.recover(600000)).rejects.toBeInstanceOf(AggregateError);
    expect(db.select().from(refunds).where(eq(refunds.id, other.id)).get()?.state).toBe(
      "completed",
    );
  } finally {
    db.run(sql`drop trigger block_link`);
  }
});

it.each(["before", "counted"])(
  "files a late refund left unfiled on the old box, copy taken %s",
  async (when) => {
    await stampDeployment(at.venue.db, "preproduction");
    let copy: AdvanceVenue | undefined;
    const s = await lateAdvance("single", async () => {
      if (when === "before") copy = await takeOverOnCopy(at);
    });
    const spare = copy ?? (await takeOverOnCopy(at));
    s.show();
    const check = vi.spyOn(at.venue.backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof at.venue.backend.checkIntegrity>>);
    try {
      await s.recover();
    } finally {
      check.mockRestore();
    }
    expect(s.totals()).toEqual([1000]);
    await comesBack(at, spare, new Date(at.venue.clock.now().instant.getTime() + 900000));
    at = spare;
    await provider().recover(700000);
    expect(s.totals()).toEqual([1000, -500]);
    expect(await s.balance()).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
  },
);

it.each(["waiting", "second waiting", "counted", "print"])(
  "returns a late refund once when the spare sees it differently: %s",
  async (when) => {
    await stampDeployment(at.venue.db, "preproduction");
    let copy: AdvanceVenue | undefined;
    const s = await lateAdvance("single", undefined, async () => {
      if (when === "waiting") copy = await takeOverOnCopy(at);
    });
    if (when === "second waiting") {
      await dayCloseReopenedSteps(() => at).onAdvance.refundAdvance(s.id, s.sale, "5.00");
      copy = await takeOverOnCopy(at);
      await s.count();
    }
    const old = at;
    const spare = copy ?? (await takeOverOnCopy(old));
    s.show();
    if (when === "second waiting" || when === "counted") {
      s.events[0]!.status = "PENDING";
      await s.recover();
      s.events[0]!.status = "REFUNDED";
    }
    await s.recover(400000);
    at = spare;
    if (when === "print") await answerNotPaid(spare, s.id);
    const next = provider();
    if (when !== "print") {
      next.events.push(...s.events);
      await next.recover(400000);
      expect(s.totals()).toEqual([1000, -500]);
    }
    const now = new Date(at.venue.clock.now().instant.getTime() + 900000);
    await comesBack(old, spare, now);
    await comesBack(old, spare, now);
    if (when === "print") await s.print();
    expect(await s.balance()).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
  },
);

it("counts a silent lookup at the deadline and keeps its later confirmation", () =>
  countDuringSilence(false));
it("counts during a silent recovery lookup and keeps its later confirmation", () =>
  countDuringSilence(true));

async function countDuringSilence(recovering: boolean) {
  const s = await waitingToCount();
  const v = at.venue;
  let answer!: (result: RefundLookup) => void;
  const pending = new Promise<RefundLookup>((resolve) => {
    answer = resolve;
  });
  const lookup = vi.spyOn(v.card, "lookupRefund").mockReturnValueOnce(pending);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const recovery = recovering ? s.recover() : undefined;
    if (recovery) await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce());
    const press = s.countAt(61000);
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce());
    if (recovery) await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(1));
    await vi.advanceTimersByTimeAsync(10000);
    await recovery;
    expect.soft((await press).json).toMatchObject({
      payments: [{ refunds: [{ state: "failed", countedBy: "Administrator" }] }],
    });
  } finally {
    vi.useRealTimers();
    answer({
      kind: "match",
      providerRefundRef: "late",
      outcome: "completed",
      providerStatus: "REFUNDED",
      at: new Date(s.row.sentAt!),
    });
    await vi.waitFor(() => expect(tenderRefundIsLive(v.db, s.row.id)).toBe(false));
  }
  expect(v.db.select().from(refunds).get()).toMatchObject({
    state: "completed",
    counted: true,
    providerRefundRef: "late",
  });
}

it("shows a final provider refusal after a till count", async () => {
  const s = await waitingToCount();
  await s.countAt(61000);
  s.events.push({
    id: "final",
    status: "FAILED",
    timestamp: s.row.sentAt!,
    amount: decimal("5.00"),
  });
  await s.recover(400000);
  const bill = (await s.countAt(500000)).json;
  expect(bill).toMatchObject({ payments: [{ refunds: [{ state: "failed" }] }] });
  expect(bill).not.toHaveProperty("payments.0.refunds.0.countedBy");
});

it("keeps a numbered pending refund pending when it disappears from the list", async () => {
  const s = await waitingToCount();
  s.events.push({
    id: "waiting",
    status: "PENDING",
    timestamp: s.row.sentAt!,
    amount: decimal("5.00"),
  });
  await s.recover(90000);
  s.events.length = 0;
  expect((await s.countAt(150000)).json).toMatchObject({
    payments: [{ refunds: [{ state: "pending", lastLookupAnswer: "pending" }] }],
  });
});

it.each(["session.required", "authorization.not_permitted"])(
  "rechecks the till count after lookup: %s",
  async (code) => {
    const s = await waitingToCount();
    const v = at.venue;
    vi.spyOn(v.card, "lookupRefund").mockImplementationOnce(async () => {
      if (code === "session.required")
        v.db.run(sql`update till_sessions set ended_at=${s.when(60000)}`);
      else v.db.run(sql`update persons set status='suspended' where id=${v.adminId}`);
      return { kind: "none" };
    });
    expect((await s.countAt(61000)).json.code).toBe(code);
    expect(v.db.select().from(refunds).get()?.state).toBe("pending");
  },
);

it("refuses a count outside the till's zone before contacting the provider", async () => {
  const s = await waitingToCount();
  const v = at.venue;
  await inTx(v, async (tx) => {
    const { deviceProfileId } = tx.select().from(devices).where(eq(devices.id, v.deviceId)).get()!;
    const { departmentId } = tx.select().from(floorZones).where(eq(floorZones.id, v.zoneId)).get()!;
    const { id } = await createServiceZone(tx, { name: "Other", departmentId });
    await setProfileServiceAccess(tx, deviceProfileId, {
      departmentId,
      allowedZoneIds: [id],
      startingZoneId: id,
    });
  });
  const reads = s.reads.length;
  expect((await s.countAt(61000)).json.code).toBe("service_zone.not_allowed");
  expect(s.reads).toHaveLength(reads);
});

it("counts when the provider is no longer available after an uncertain send", async () => {
  vi.spyOn(SumUpCloudProvider.prototype, "sendRefund").mockResolvedValueOnce({
    kind: "uncertain",
    reason: "network",
  });
  const s = await waitingToCount();
  expect(s.row.lastLookupAnswer).toBeNull();
  Object.assign(at.venue.card, { provider: "other" });
  expect((await s.countAt(61000)).json).toMatchObject({
    payments: [{ refunds: [{ state: "failed", countedBy: "Administrator" }] }],
  });
});

it.each(["before", "at"])("ambiguity saved %s timeout blocks Count", async (when) => {
  const s = await waitingToCount();
  let answer!: (result: RefundLookup) => void;
  const pending = new Promise<RefundLookup>((resolve) => {
    answer = resolve;
  });
  const lookup = vi.spyOn(at.venue.card, "lookupRefund");
  if (when === "before") {
    lookup.mockResolvedValueOnce({ kind: "ambiguous", candidates: 2 });
    await s.recover(61000);
    expect(at.venue.db.select().from(refunds).get()?.lastLookupAnswer).toBe("ambiguous");
    lookup.mockClear();
  }
  lookup.mockReturnValueOnce(pending);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const press = s.countAt(121000);
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce());
    vi.advanceTimersByTime(10000);
    if (when === "at") answer({ kind: "ambiguous", candidates: 2 });
    await press;
    expect(at.venue.db.select().from(refunds).get()).toMatchObject({
      state: "pending",
      lastLookupAnswer: "ambiguous",
      counted: false,
    });
  } finally {
    vi.useRealTimers();
    answer({ kind: "unreachable" });
    await vi.waitFor(() => expect(tenderRefundIsLive(at.venue.db, s.row.id)).toBe(false));
  }
});

it("keeps multiple matches through an outage until the provider answers", async () => {
  const s = await waitingToCount();
  vi.spyOn(at.venue.card, "lookupRefund")
    .mockResolvedValueOnce({ kind: "ambiguous", candidates: 2 })
    .mockResolvedValueOnce({ kind: "unreachable" })
    .mockResolvedValueOnce({ kind: "none" });
  await s.recover(61000);
  expect((await s.countAt(121000)).json).toMatchObject({
    payments: [{ refunds: [{ state: "pending", lastLookupAnswer: "ambiguous" }] }],
  });
  expect((await s.countAt(181000)).json).toMatchObject({
    payments: [{ refunds: [{ state: "failed", countedBy: "Administrator" }] }],
  });
});

it("keeps the waiter’s refund approval when a table deposit refund arrives late", async () => {
  const { advances, onAdvance } = dayCloseReopenedSteps(() => at);
  const v = at.venue;
  const id = await advances.seated("Tasting menu", "Salad bowl", "Salad bowl");
  const sale = await advances.cardDeposit(id, "10.00", "reader");
  const s = provider();
  const body = await advances.pressBody(sale, "5.00", await advances.tenderOf(sale));
  await confineTo(v.db, v.operatorId, [
    "payment.take",
    "sale.refund",
    "sale.view",
    "order.take",
    "sale.create",
  ]);
  const answer = await advances.press(sale, body);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const first = await s.count();
  expect(first.authorizedBy).toBe(v.operatorId);
  const correction = v.db
    .select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.originalSaleId, sale))
    .get()!;
  expect(correction.authorizedBy).toBe(v.adminId);
  const closed = await send(
    v.app,
    v.cookie,
    "POST",
    `/api/invoice-corrections/${correction.id}/close`,
    { override: { personId: v.adminId, pin: "1234" } },
  );
  expect(closed.json).toMatchObject({ state: "discarded" });
  s.events.push({
    id: "late",
    amount: decimal("5.00"),
    status: "REFUNDED",
    timestamp: first.sentAt!,
  });
  await s.recover();
  expect(
    v.db.select().from(refunds).where(eq(refunds.lateRefundOf, first.id)).get()?.authorizedBy,
  ).toBe(first.authorizedBy);
  await takeContribution(v, id, "155.00");
  expect((await onAdvance.balance(id)).outstanding).toBe("0.00");
});

it.each(["failed", "completed"] as const)(
  "names the manager when SumUp still lists a pending refund recorded as %s",
  async (outcome) => {
    const s = await waitingToCount();
    const v = at.venue;
    expect((await s.countAt(60000)).status).toBe(200);
    s.show();
    s.events[0]!.status = "PENDING";
    await s.recover(85000);
    await attestBillCardRefund({ ...s.deps, clock: clockAtIso(s.when(90000)) }, s.row.id, outcome, {
      attestedBy: v.adminId,
      note: "Checked",
    });
    expect(v.db.select().from(refunds).get()).toMatchObject({
      providerRefundRef: "first",
      providerStatus: "pending",
    });
    expect((await balanceOf(v, s.tabId)).json).toMatchObject({
      payments: [{ refunds: [{ recordedBy: "Administrator", recordedAt: s.when(90000) }] }],
    });
  },
);

it("reserves the one provider number for the manager-confirmed refund when the second asks first", async () => {
  const s = await waitingToCount();
  const v = at.venue;
  expect((await s.countAt(60000)).status).toBe(200);
  expect((await s.part(false, v.appAt(clockAtIso(s.when(70000))))).status).toBe(200);
  await attestBillCardRefund(
    { ...s.deps, clock: clockAtIso(s.when(90000)) },
    s.row.id,
    "completed",
    { attestedBy: v.adminId, note: "Checked" },
  );
  s.show();
  s.events[0]!.timestamp = s.when(75000);
  const second = v.db
    .select()
    .from(refunds)
    .all()
    .find((r) => r.id !== s.row.id)!;
  const result = await send(
    v.appAt(clockAtIso(s.when(150000))),
    v.cookie,
    "POST",
    `/api/working-orders/${s.tabId}/refunds/${second.id}/check`,
    {},
  );
  expect(result.status).toBe(200);
  expect(v.db.select().from(refunds).where(eq(refunds.id, second.id)).get()?.state).toBe("pending");
  expect(v.db.select().from(paymentRefunds).all()).toMatchObject([{ amount: 500 }]);
});

it("leaves one alert and no correction to retry on an exhausted deposit", async () => {
  const s = await lateAdvance();
  expect((await s.cash()).status).toBe(200);
  const on = dayCloseReopenedSteps(() => at);
  await on.onAdvance.cancel(s.id, "Small plate");
  await on.onAdvance.refundAdvance(s.id, s.sale, "5.00");
  s.show();
  s.events.push({ ...s.events[0]!, id: "second" });
  await s.recover(240000);
  await handleRefundAlert();
  await s.recover(600000);
  expect(s.totals()).toEqual([1000, -500, -500]);
  expect.soft(alerts()).toEqual(["bill.refund_found"]);
  expect(at.venue.db.select().from(refunds).where(waitingLate).all()).toEqual([]);
});

it.each([
  ["open", "10.00", "10.00"],
  ["closed", "10.00", "10.00"],
  ["partial", "6.00", "2.00"],
  ["mixed", "10.00", "10.00"],
])("collects just the excess of a tip refunded twice (%s)", async (kind, tip, owed) => {
  const v = at.venue;
  const { tabId: id } = await seatedWith(v, "Octopus", "Croquettes");
  const kept = kind !== "partial";
  const payment = await takeContribution(v, id, kept ? "30.00" : "20.00", {
    method: "card",
    ...(!kept && { tip: "10.00" }),
    ...(kind === "mixed" && { tip: "3.00" }),
  });
  const s = provider();
  if (kept) {
    expect((await reopenInPlace(v, id)).status).toBe(200);
    expect((await cancelItemHttp(v.db, v.app, v.cookie, id, 2)).status).toBe(200);
    const url = `/api/working-orders/${id}/overpaid/keep-as-tip`;
    const body = { submissionId: randomUUID(), overpaid: "10.00" };
    const keep = await send(v.app, v.cookie, "POST", url, body);
    expect(keep.status).toBe(200);
  } else await takeContribution(v, id, "10.00");
  const back = (cash = false) =>
    refundAsManager(v, id, payment, "0.00", {
      tip,
      ...(kept && { keptTip: true as const }),
      ...(cash && { cashInstead: true as const }),
    });
  expect((await back()).status).toBe(200);
  const first = await s.count();
  expect((await back(true)).status).toBe(200);
  if (kind === "closed") expect((await pressClose(v, v.cookie, id)).status).toBe(200);
  s.events.push({
    id: "first",
    status: "REFUNDED",
    amount: decimal(tip),
    timestamp: first.sentAt!,
  });
  await s.recover();
  const tips = kind === "mixed" ? "3.00" : "0.00";
  expect((await balanceOf(v, id)).json).toMatchObject({ tips, outstanding: owed });
  const day = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
  const businessDay = businessDayAt(day, v.clock.now().instant);
  const close = await inTx(v, (tx) =>
    computeDailyClose(tx, { ...day, businessDay, nodeIds: [v.cfg.nodeId] }),
  );
  expect(close.cash.tipTotal).toBe(tips);
  if (kind === "open") {
    await takeContribution(v, id, owed);
    expect((await balanceOf(v, id)).json.outstanding).toBe("0.00");
  }
});
