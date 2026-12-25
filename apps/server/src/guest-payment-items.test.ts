import { setPhonePaymentForTest } from "./testing/payment-settings.js";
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

import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { lineIdOf } from "./testing/adjustment-venue.js";
import { readBillEditState } from "./bill-editing.js";
import { tableCodes, tableSummary } from "./guest-visit.js";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { saveCheckoutResult } from "./online-payment-result.js";
import { claimAbandonedCapture, recordRefund } from "@waitron/payments";
import {
  floorZones,
  partyTables,
  billPayments,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { updateProduct, writeContentLanguages } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import {
  inTx,
  provisionBillVenue,
  partyRevisionOf,
  seatedWith,
  send,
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
import { moveGuestDishes } from "./guest-payment-items.js";
import type { TablePress } from "./customer-menu-public.js";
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
  await setPhonePaymentForTest(db, true, left.ring);
  const right = await scanTable(db, tableId);
  const pay = (
    phone: typeof left,
    amount = "20.00",
    kind: "amount" | "dishes" = "dishes",
    submissionId = randomUUID(),
    receiptEmail: string | null = "guest@example.org",
    workingOrderId = tabId,
    lines = [{ lineId, quantity: 1 }],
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
        what: kind === "amount" ? kind : { kind: "dishes", lines },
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

it("keeps the original bill visible while the phone's only dish is being paid after code replacement", async () => {
  const { db, venue, tabId, lineId, left, pay } = await table();
  const phoneId = await left.payer(tabId);
  await db.update(workingOrderLines).set({ phoneId }).where(eq(workingOrderLines.id, lineId));
  await inTx(venue, (tx) => tableCodes(tx, left.ring, true));
  expect(await left(tabId)).toMatchObject({ billId: tabId });
  await expect(pay(left)).resolves.toMatchObject({ created: true });
  expect(await left(tabId)).toMatchObject({ billId: tabId });
  const result = await settlePendingBillPayments({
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
      lookup: async () => ({ state: "paid", checkoutId: randomUUID(), externalRef: randomUUID() }),
      cancel: async () => "unresolved",
    }),
  });
  expect(result.errors).toEqual([]);
  const [dish] = await db.select().from(workingOrderLines).where(eq(workingOrderLines.id, lineId));
  expect(await statusOf(venue, dish!.workingOrderId)).toBe("settled");
  expect(await left(tabId)).toMatchObject({ billId: tabId });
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

it("takes the same dishes in another order as the same request", async () => {
  const { db, venue, tabId, lineId, left, pay } = await table();
  const id = randomUUID();
  const send = (lines: { lineId: string; quantity: number }[]) =>
    pay(left, "30.00", "dishes", id, undefined, undefined, lines);
  const one = { lineId, quantity: 1 };
  const two = { ...one, lineId: await lineIdOf(venue, tabId, 2) };
  const three = { ...one, lineId: await lineIdOf(venue, tabId, 3) };
  const first = await send([one, two]);
  await expect(send([two, one])).resolves.toEqual({ ...first, created: false });
  for (const changed of [[three, two], [one, { ...two, quantity: 2 }], [two]])
    await expect(send(changed)).rejects.toMatchObject({ code: "submission.id_reused" });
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
  await inTx(venue, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "ca"] });
    const customerName = { en: "Guest steak", ca: "CA guest steak" };
    await updateProduct(tx, spec.productIds.Sirloin, { customerName, kitchenName: "Grill" });
  });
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
  await setPhonePaymentForTest(db, true, phone.ring);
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
  let language = "en";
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
          receipt: { kind: "email", email: "guest@example.org", language },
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
    error: { code: "set_menu.moves_with_set_menu", params: { dishName: "Guest steak" } },
  });
  language = "ca";
  const refused = await pay("4.50", meat);
  expect(refused).toMatchObject({ error: { params: { dishName: "CA guest steak" } } });
  await expect(
    inTx(venue, async (tx) => {
      await tx.delete(partyTables).where(eq(partyTables.partyId, bill.partyId));
      const what = { kind: "dishes" as const, lines: [{ lineId: meat, quantity: 1 }] };
      const now = venue.clock.now().instant;
      await moveGuestDishes(tx, venue.cfg, testTradingAdmission(), billId, what, now, "en");
    }),
  ).rejects.toHaveProperty("params", { dishName: "Sirloin" });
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

type Venue = Awaited<ReturnType<typeof provisionBillVenue>>;

async function moveToCounter(venue: Venue, billId: string) {
  const path = `/api/bills/${billId}/move`;
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const moved = await send(
    venue.app,
    venue.cookie,
    "POST",
    path,
    await observedMoveBillBody(venue.db, path, {
      to: { counter: { zoneId: null } },
      partyId: bill!.partyId,
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    }),
  );
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
}

it.each(["cash", "reader", "preview"])(
  "staff use Items on a phone-opened bill moved to the Counter (%s)",
  async (method) => {
    const db = suite.db;
    const venue = await provisionBillVenue(db);
    const { tabId } = await seatedWith(venue, "Octopus", "Tarta");
    await db
      .update(workingOrders)
      .set({ source: "customer", deviceId: null })
      .where(eq(workingOrders.id, tabId));
    await moveToCounter(venue, tabId);
    const picks = [{ lineId: await lineIdOf(venue, tabId, 2) }];
    const path = `/api/working-orders/${tabId}/item-payments`;
    const cash = { method: "cash", tendered: "18.00" };
    const answer = await (method === "preview"
      ? send(venue.app, venue.cookie, "POST", `${path}/preview`, { picks, ...cash })
      : send(venue.app, venue.cookie, "POST", path, {
          submissionId: randomUUID(),
          picks,
          expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
          ...(method === "cash" ? cash : { method: "card", entry: "reader" }),
          applied: "18.00",
          tip: "0.00",
        }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject(
      method === "preview"
        ? { total: "18.00" }
        : { payment: { outcome: "received", balance: { status: "settled", total: "18.00" } } },
    );
    expect(await statusOf(venue, tabId)).toBe("open");
  },
);

it.each(["table", "Counter"])("staff settle an expired dish bill at the %s", async (place) => {
  const { db, venue, tabId, lineId, right, pay } = await table();
  await pay(right);
  await takeCashContribution(venue, tabId, "30.00");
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
      lookup: async () => ({ state: "expired", checkoutId: randomUUID() }),
      cancel: async () => "unresolved",
    }),
  });
  expect(pass).toMatchObject({ failed: 1, errors: [] });
  const [dish] = await db.select().from(workingOrderLines).where(eq(workingOrderLines.id, lineId));
  const billId = dish!.workingOrderId;
  expect(billId).not.toBe(tabId);
  if (place === "Counter") await moveToCounter(venue, billId);
  await takeCashContribution(venue, billId, "20.00");
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(await db.select().from(sales).where(eq(sales.workingOrderId, billId))).toMatchObject([
    { total: 2000, source: "device", deviceId: venue.deviceId, operatorId: venue.operatorId },
  ]);
});

it.each(["phone", "cash"])(
  "€40 paid by %s with its own receipt leaves €10 of €50 available",
  async (method) => {
    const { db, venue, tabId, lineId, left, right } = await table();
    const page = { state: "pending", checkoutId: randomUUID(), declined: false } as const;
    const initiate = vi.fn(async () => ({ ...page, url: "https://example.org/pay" }));
    const paid = { state: "paid", checkoutId: randomUUID(), externalRef: randomUUID() } as const;
    const write = collectionPaymentWriter(
      {
        db,
        cfg: venue.cfg,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      left.ring,
      { provider: "sumup", initiate, lookup: async () => page, cancel: async () => "cancelled" },
    );
    const pay = (phone: typeof left, toBill: string, what: TablePress["table"]["what"]) =>
      write(
        phone.pass,
        {
          submissionId: randomUUID(),
          table: {
            billId: tabId,
            what,
            toBill,
            tip: "0.00",
            receipt: { kind: "email", email: "guest@example.org", language: "en" },
          },
        },
        "https://example.org",
      );
    if (method === "cash") await takeCashContribution(venue, tabId, "40.00", true);
    else {
      initiate.mockResolvedValueOnce(paid as never);
      expect(await pay(left, "40.00", { kind: "amount" })).toMatchObject({
        payment: { state: "paid" },
      });
    }
    expect(await db.select().from(sales)).toMatchObject([{ total: 4000 }]);
    initiate.mockClear();
    expect(await pay(right, "20.00", { kind: "dishes", lines: [{ lineId, quantity: 1 }] })).toEqual(
      {
        status: 409,
        error: { code: "payment.amount_changed", params: { owed: "10.00", toBill: "20.00" } },
      },
    );
    expect(initiate).not.toHaveBeenCalled();
    expect(
      await db.select().from(workingOrders).where(eq(workingOrders.itemsPaidFrom, tabId)),
    ).toEqual([]);
    expect(await db.select().from(billPayments)).toHaveLength(1);
  },
);
