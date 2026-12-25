import { sumupClient } from "@waitron/payments-sumup";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { updateOrderLine } from "./testing/order-writer-fixture.js";
import {
  cancelItemHttp,
  COMP_BILL_REASON,
  ensureOperator,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { seatWithNoAllergies } from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  specGrouping,
  setupSetMenuSpecVenue,
  specDeps,
  specLineId,
  specRows,
} from "./testing/set-menu-spec-fixture.js";

import { tableSummary } from "./guest-visit.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { saveCheckoutResult } from "./online-payment-result.js";
import { claimAbandonedCapture, recordRefund } from "@waitron/payments";
import { floorZones, billPayments, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  takeCashContribution,
  takeContribution,
  statusOf,
} from "./testing/bill-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  collectionPaymentReader,
  collectionPaymentWriter,
  reserveOnlinePayment,
  startOnlinePayment,
} from "./online-payment.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function table() {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, tabId } = await seatedWith(venue, "Octopus", "Croquettes", "Octopus");
  const [dish] = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, tabId))
    .orderBy(workingOrderLines.lineNo);
  const lineId = dish!.id;
  const left = await scanTable(db, tableId);
  const right = await scanTable(db, tableId);
  const pay = (
    phone: typeof left,
    amount = "20.00",
    kind: "amount" | "dishes" = "dishes",
    submissionId = randomUUID(),
    receiptEmail: string | null = "guest@example.org",
    workingOrderId = tabId,
  ) =>
    reserveOnlinePayment(
      {
        db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      venue.cfg,
      {
        workingOrderId,
        submissionId,
        applied: decimal(amount),
        tip: decimal("0.00"),
        receiptEmail,
        what: kind === "amount" ? kind : { kind: "dishes", lines: [{ lineId, quantity: 1 }] },
        visit: { ring: phone.ring, pass: phone.pass, language: undefined },
      },
    );
  return { db, venue, tabId, lineId, left, right, pay };
}

it("returns a dish to another phone after a confirmed first refusal", async () => {
  const { db, venue, tabId, lineId, left, right, pay } = await table();
  const { hosted } = sumupClient({
    apiKey: "test",
    merchantCode: "MC",
    fetch: async () => Response.json({ error_code: "INVALID" }, { status: 400 }),
  });
  const reply = await startOnlinePayment(
    {
      db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: async () => true,
    },
    venue.cfg,
    {
      workingOrderId: tabId,
      submissionId: randomUUID(),
      applied: decimal("20.00"),
      tip: decimal("0.00"),
      receiptEmail: "guest@example.org",
      what: { kind: "dishes", lines: [{ lineId, quantity: 1 }] },
      visit: { ring: left.ring, pass: left.pass, language: undefined },
    },
    hosted,
    "https://example.org",
  );
  expect(reply).toEqual({ state: "cancelled" });
  await expect(pay(right)).resolves.toMatchObject({ created: true });
});

it("two phones choose the same portion", async () => {
  const { db, tabId, lineId, left, right, pay } = await table();
  const results = await Promise.allSettled([pay(left), pay(right)]);
  expect(results.filter((r) => r.status === "rejected")).toMatchObject([
    { reason: { status: 409, code: "payment.dishes_taken", params: { lineIds: [lineId] } } },
  ]);
  const [moved] = await db
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.itemsPaidFrom, tabId));
  expect(await db.select().from(billPayments)).toMatchObject([
    { workingOrderId: moved!.id, applied: 2000, state: "pending", kind: "contribution" },
  ]);
  expect(
    await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, moved!.id)),
  ).toMatchObject([{ id: lineId }]);
});

it.each(["paid", "waiting"])("€40 %s leaves €10 of €50 available", async (state) => {
  const { db, venue, tabId, left, right, pay } = await table();
  if (state === "paid") await takeCashContribution(venue, tabId, "40.00");
  else await pay(left, "40.00", "amount");
  await expect(pay(right)).rejects.toMatchObject({
    code: "payment.amount_changed",
    params: { owed: "10.00", toBill: "20.00" },
  });
  expect(
    await db.select().from(workingOrders).where(eq(workingOrders.itemsPaidFrom, tabId)),
  ).toEqual([]);
  expect(await db.select().from(billPayments)).toMatchObject([
    { workingOrderId: tabId, applied: 4000 },
  ]);
});

it("leaves exactly enough for another phone's pending contribution", async () => {
  const { db, tabId, left, right, pay } = await table();
  await pay(left, "30.00", "amount");
  await expect(pay(right)).resolves.toMatchObject({ created: true });
  expect(await db.select().from(billPayments)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ workingOrderId: tabId, applied: 3000, state: "pending" }),
      expect.objectContaining({
        workingOrderId: expect.not.stringMatching(tabId),
        applied: 2000,
        state: "pending",
      }),
    ]),
  );
});

it("retry finds the same checkout only for the original phone, bill and request", async () => {
  const { db, left, right, pay } = await table();
  const id = randomUUID();
  const first = await pay(left, "20.00", "dishes", id);
  const [payment] = await db.select().from(billPayments);
  await expect(pay(left, "20.00", "dishes", id)).resolves.toEqual({ ...first, created: false });
  for (const retry of [
    () => pay(right, "20.00", "dishes", id),
    () => pay(left, "19.00", "dishes", id),
    () => pay(left, "20.00", "dishes", id, null),
    () => pay(left, "20.00", "dishes", id, undefined, payment!.workingOrderId),
  ])
    await expect(retry()).rejects.toMatchObject({ code: "submission.id_reused" });
  expect(await db.select().from(billPayments)).toHaveLength(1);
});

it("a dish needs a receipt email before any portion moves", async () => {
  const { db, left, pay, tabId } = await table();
  await expect(pay(left, "20.00", "dishes", randomUUID(), null)).rejects.toMatchObject({
    code: "payment.receipt_needed",
  });
  expect(
    await db.select().from(workingOrders).where(eq(workingOrders.itemsPaidFrom, tabId)),
  ).toEqual([]);
  expect(await db.select().from(billPayments)).toEqual([]);
});

it("only another phone can pay the balance while the dish payment is pending", async () => {
  const { left, right, pay } = await table();
  const first = await pay(left);
  await expect(pay(left, "10.00", "amount")).rejects.toMatchObject({
    code: "payment.in_progress",
    params: { paymentId: first.paymentRef },
  });
  await expect(pay(right, "10.00", "amount")).resolves.toMatchObject({ created: true });
});

it.each(["pending", "settled", "staff"])("expired dish stays payable, source %s", async (state) => {
  const { db, venue, tabId, lineId, left, right, pay } = await table();
  if (state === "pending") await pay(left, "30.00", "amount");
  const dish = await pay(right);
  if (state !== "pending") await takeCashContribution(venue, tabId, "30.00");
  const pass = await settlePendingBillPayments({
    db,
    cfg: venue.cfg,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    onlineProvider: async () => ({
      provider: "sumup",
      initiate: async () => {
        throw new Error("Unexpected new checkout");
      },
      lookup: async ({ paymentRef }) =>
        paymentRef === dish.paymentRef
          ? { state: "expired", checkoutId: randomUUID() }
          : { state: "pending", declined: true, checkoutId: randomUUID() },
      cancel: async () => "unresolved",
    }),
  });
  expect(pass).toMatchObject({ failed: 1, pending: state === "pending" ? 1 : 0, errors: [] });
  if (state !== "pending") {
    const [returned] = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, lineId));
    const billId = returned!.workingOrderId;
    expect(billId).not.toBe(tabId);
    await db.update(floorZones).set({ tableOrdering: "once_seated" });
    const read = tableSummary(right.ring, undefined, db);
    expect(
      await inTx(venue, (tx) => read(tx, right.pass, venue.clock.now().instant, billId)),
    ).toMatchObject({
      table: {
        bills: [
          { billId: tabId, paid: true },
          { billId, paid: false },
        ],
        bill: { billId, owed: "20.00" },
      },
    });
    if (state === "staff") {
      const list = await inTx(venue, (tx) =>
        readFindBills(tx, parseBillsQuery(new URLSearchParams())),
      );
      expect(list.rows.map((row) => row.workingOrderId)).toContain(billId);
      const [bill] = await db.select().from(workingOrders).where(eq(workingOrders.id, billId));
      const no = returned!.lineNo;
      await inTx(venue, (tx) =>
        updateOrderLine(tx, venue.cfg, billId, no, { quantity: "2" }, bill!.revision),
      );
      const removed = await cancelItemHttp(db, venue.app, venue.cookie, billId, no, "1");
      expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      await takeCashContribution(venue, billId, "10.00");
      await takeContribution(venue, billId, "10.00", { method: "card" });
      expect(await statusOf(venue, billId)).toBe("settled");
      return;
    }
    await expect(
      pay(right, "20.00", "amount", randomUUID(), undefined, billId),
    ).resolves.toMatchObject({ created: true });
    return;
  }
  expect(
    await db.select().from(workingOrderLines).where(eq(workingOrderLines.id, lineId)),
  ).toMatchObject([{ workingOrderId: tabId }]);
  expect(
    await db.select().from(billPayments).where(eq(billPayments.workingOrderId, tabId)),
  ).toMatchObject([{ state: "pending", applied: 3000 }]);
  await expect(pay(right)).resolves.toMatchObject({ created: true });
});

it.each([1999, 2000])("a €20 dish awaiting its receipt has received %i cents", async (applied) => {
  const { db, venue, tabId, left, right, pay } = await table();
  await pay(left);
  const [dish] = await db
    .update(billPayments)
    .set({ state: "received", receivedAt: venue.clock.now().instant.toISOString(), applied })
    .returning();
  const id = dish!.workingOrderId;
  for (const phone of [left, right]) {
    const source = { billId: tabId };
    if (applied === 2000) {
      expect(await phone()).toMatchObject({ bills: [source] });
      expect(await phone(id)).toMatchObject({ status: 400, field: "billId" });
    } else {
      expect(await phone()).toMatchObject({ bills: [source, { billId: id }] });
      expect(await phone(id)).toMatchObject({ billId: id });
    }
  }
});

it("keeps a discounted supplement with its set menu and accepts the whole set", async () => {
  const db = suite.db;
  const spec = await setupSetMenuSpecVenue(db);
  const { venue } = spec;
  const offers = await addSpecDishesToFullMenu(spec);
  const tableId = await venue.table(randomUUID());
  const bill = await seatWithNoAllergies(venue, tableId);
  const billId = bill.tabId;
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId,
      groups: [
        {
          release: "fire",
          lines: [offers.Soup, offers.Sirloin, venue.item("Water")].map((menuItemId) => ({
            menuItemId,
            quantity: "1",
          })),
        },
      ],
    }),
  );
  expect(await specGrouping(spec, billId)).toMatchObject({ total: 2100 });
  const meat = await specLineId(spec, billId, "Sirloin");
  const soup = await specLineId(spec, billId, "Soup");
  await inTx(venue, async (tx) => {
    await ensureOperator(tx, venue.operator.personId);
    await holdDiscount(
      tx,
      {
        staffId: venue.operator.personId,
        reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) },
      },
      { lineId: meat },
    );
  });
  const before = await specRows(spec, billId);
  const phone = await scanTable(db, tableId);
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const write = collectionPaymentWriter(
    { ...specDeps(spec), cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    phone.ring,
    {
      provider: "sumup",
      initiate: async () => page,
      lookup: async () => page,
      cancel: async () => "cancelled",
    },
  );
  const pay = (toBill: string, ...ids: string[]) =>
    write(
      phone.pass,
      {
        submissionId: randomUUID(),
        table: {
          billId,
          what: { kind: "dishes", lines: ids.map((lineId) => ({ lineId, quantity: 1 })) },
          toBill,
          tip: "0.00",
          receipt: { kind: "email", email: "guest@example.org", language: "en" },
        },
      },
      "https://example.org",
    );
  expect(await pay("6.00", soup)).toMatchObject({
    status: 409,
    error: { code: "set_menu.moves_with_set_menu", params: { dishName: "Soup" } },
  });
  expect(await pay("4.50", meat)).toMatchObject({
    status: 409,
    error: { code: "set_menu.moves_with_set_menu", params: { dishName: "Sirloin" } },
  });
  expect(await specRows(spec, billId)).toEqual(before);
  expect(await db.select().from(billPayments)).toEqual([]);
  expect(await pay("18.50", meat, soup)).toMatchObject({ payment: { amount: "18.50" } });
});

it("a waiter can take the whole bill in cash after cancelling a phone's dish", async () => {
  const { db, venue, tabId, lineId, left, pay } = await table();
  const id = randomUUID();
  const { paymentRef } = await pay(left, "20.00", "dishes", id);
  const [moved] = await db.select().from(billPayments);
  const url = `/api/working-orders/${moved!.workingOrderId}/payments/${id}/cancel`;
  const stop = await venue.app.request(url, { method: "POST", headers: { cookie: venue.cookie } });
  expect(await stop.json()).toEqual({ outcome: "requested" });
  const checkoutId = randomUUID();
  const pass = await settlePendingBillPayments({
    db,
    cfg: venue.cfg,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    onlineProvider: async () => ({
      provider: "sumup",
      initiate: async () => {
        throw new Error("Unexpected new checkout");
      },
      lookup: async () => ({ state: "pending", declined: false, checkoutId }),
      cancel: async () => "cancelled",
    }),
  });
  expect(pass).toMatchObject({ failed: 1, pending: 0, errors: [] });
  const cash = await takeCashContribution(venue, tabId, "50.00");
  const externalRef = randomUUID();
  const now = venue.clock.now().instant;
  await saveCheckoutResult(db, paymentRef, { state: "paid", checkoutId, externalRef }, now);
  const verified = {
    provider: "sumup",
    paymentRef,
    checkoutId,
    externalRef,
    amount: decimal("20.00"),
    at: now,
    settledAt: now,
  };
  expect(await inTx(venue, (tx) => claimAbandonedCapture(tx, verified))).toMatchObject({
    paymentRef,
    externalRef,
  });
  await inTx(venue, (tx) => recordRefund(tx, verified));
  expect(await collectionPaymentReader(db)(paymentRef)).toMatchObject({ state: "refunded" });
  expect(
    await db.select().from(workingOrderLines).where(eq(workingOrderLines.id, lineId)),
  ).toMatchObject([{ workingOrderId: tabId }]);
  expect(
    await db.select().from(billPayments).where(eq(billPayments.workingOrderId, tabId)),
  ).toMatchObject([{ id: cash, applied: 5000, state: "received" }]);
});
