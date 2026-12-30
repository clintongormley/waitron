import { Hono } from "hono";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountOrdersApi } from "./orders-api.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { sales } from "@waitron/db";
import { readFindBill } from "./find-bill-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { payments } from "@waitron/payments";
import { storeFoundRefunds } from "./found-refunds.js";
import { send } from "./testing/bill-venue.js";
import { expect, it, beforeEach } from "vitest";
import { refunds } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import {
  SumUpCloudProvider,
  type SumUpClient,
  type SumUpTransaction,
} from "@waitron/payments-sumup";
import { decimal } from "@waitron/shared";
import { type AdvanceVenue } from "./testing/advance-bills.js";
import {
  provisionDayCloseVenue,
  dayCloseReopenedSteps,
} from "./testing/day-close-reopened-steps.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { seatedWith, takeContribution, refundAsManager } from "./testing/bill-venue.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";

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
          refundEvents: [...events],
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
    await attestTenderRefund(deps, row.id, "failed", { attestedBy: v.adminId, note: "Not listed" });
    return row;
  }
  async function recover(ms = 120000) {
    const now = v.clock.now();
    await recoverTenderRefunds({
      ...deps,
      clock: { ...v.clock, now: () => ({ ...now, instant: new Date(now.instant.getTime() + ms) }) },
    });
  }
  return { reads, events, down, posts, count, recover };
}

it("does not send to the second card when the first card cannot be checked", async () => {
  const v = at.venue;
  const { tabId } = await seatedWith(v, "Octopus", "Croquettes");
  const a = await takeContribution(v, tabId, "20.00", { method: "card" });
  const b = await takeContribution(v, tabId, "10.00", { method: "card" });
  expect((await reopenInPlace(v, tabId)).status).toBe(200);
  expect((await cancelItemHttp(v.db, v.app, v.cookie, tabId, 2)).status).toBe(200);
  const s = provider();
  await refundAsManager(v, tabId, a, "10.00", { overpaid: true });
  const first = await s.count();
  s.down.add(first.providerPaymentRef!);
  const again = await refundAsManager(v, tabId, b, "10.00", { overpaid: true });
  expect(s.posts).toHaveLength(1);
  expect(again.json).toEqual({
    code: "bill.refund_in_progress",
    params: { workingOrderId: tabId },
  });
  expect(again.status).toBe(409);
});

it.each([false, true])(
  "collects five when a deposit refund arrives after cash, printed %s",
  async (printed) => {
    const v = at.venue;
    const on = dayCloseReopenedSteps(() => at);
    const id = await on.advances.seated("Small plate", "Small plate", "Small plate");
    const sale = await on.advances.cardDeposit(id, "10.00", "reader");
    await on.onAdvance.cancel(id, "Small plate");
    await on.onAdvance.cancel(id, "Small plate");
    const s = provider();
    await on.onAdvance.refundAdvance(id, sale, "5.00");
    const first = await s.count();
    const payment = (await on.onAdvance.balance(id)).payments.find((p) => p.saleId === sale)!;
    expect(
      (await refundAsManager(v, id, payment.id, "5.00", { overpaid: true, cashInstead: true }))
        .status,
    ).toBe(200);
    if (printed) await on.onAdvance.print(id);
    s.events.push({
      id: "late",
      amount: decimal("5.00"),
      status: "REFUNDED",
      timestamp: first.sentAt!,
    });
    await s.recover();
    expect(
      v.db
        .select()
        .from(refunds)
        .all()
        .find((r) => r.id === first.id),
    ).toMatchObject({
      state: "completed",
      attestedBy: v.adminId,
      providerRefundRef: "late",
      failedAt: expect.any(String),
    });
    expect.soft((await on.onAdvance.balance(id)).outstanding).toBe("5.00");
    if (!printed) expect.soft((await inTx(v, (tx) => readFindBill(tx, id))).stillOwed).toBe("5.00");
    await takeContribution(v, id, "5.00");
    expect((await on.onAdvance.balance(id)).outstanding).toBe("0.00");
    if (!printed) await on.onAdvance.print(id);
    expect(
      v.db.all(
        sql`select total from sales where id=${sale} or corrects_sale_id=${sale} order by rowid`,
      ),
    ).toEqual([{ total: 1000 }, { total: -500 }]);
    expect(alerts()).toEqual(["bill.refund_found"]);
    expect((await on.onAdvance.balance(id)).outstanding).toBe("0.00");
  },
);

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
  const refund = (cashInstead = false) =>
    refundAsManager(v, id, payment, "10.00", {
      overpaid: true,
      ...(cashInstead ? { cashInstead: true } : {}),
    });
  await refund();
  const first = await s.count();
  const show = (eventId = "first", status = "REFUNDED") =>
    s.events.push({ id: eventId, status, amount: decimal("10.00"), timestamp: first.sentAt! });
  const daily = () =>
    inTx(v, (tx) => {
      const row = tx.select().from(payments).where(eq(payments.billPaymentId, payment)).get()!;
      return storeFoundRefunds(tx, { nodeId: v.cfg.nodeId, now: v.clock.now().instant }, row.id, [
        { providerRefundRef: "first", amount: decimal("10.00"), at: new Date(first.sentAt!) },
      ]);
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
    expect((await s.refund()).status).toBe(409);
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
it("permits cash during an outage and records the late refund only once", async () => {
  const s = await counted();
  s.down.add(s.first.providerPaymentRef!);
  expect((await s.refund(true)).status).toBe(200);
  s.down.clear();
  s.show();
  await s.recover();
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
  expect(s.rows()[0]?.state).toBe("completed");
});

it.each(["receipt", "give back", "correction"])(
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
    const start = await card();
    expect(start.status, JSON.stringify(start.json)).toBe(200);
    const first = await s.count();
    s.events.push({
      id: "seen",
      amount: decimal("10.00"),
      status: "REFUNDED",
      timestamp: first.sentAt!,
    });
    const answer =
      way === "correction"
        ? await send(v.app, v.cookie, "POST", `/api/invoice-corrections/${correction}/cash`, {
            submissionId: randomUUID(),
            amount: "10.00",
            cashInstead: true,
            override,
          })
        : way === "receipt"
          ? await card()
          : await on.press(sale, body);
    expect(
      v.db.select().from(refunds).where(eq(refunds.id, first.id)).get()?.state,
      JSON.stringify(answer.json),
    ).toBe("completed");
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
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

it("does not forget an in-progress event when a later list is empty", async () => {
  const s = await counted();
  s.show("first", "PENDING");
  await s.recover();
  s.events.length = 0;
  expect((await s.refund()).status).toBe(409);
  expect(s.posts).toHaveLength(1);
});
