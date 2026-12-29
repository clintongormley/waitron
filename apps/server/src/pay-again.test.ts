import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { billPayments, withTransaction, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { computeDailyClose } from "@waitron/reporting";
import { decimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { payAgainOf } from "./pay-again.js";
import { storeFoundRefunds } from "./found-refunds.js";
import type { readTillBill } from "./guest-split.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send, statusOf } from "./testing/bill-venue.js";
import { sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice, madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { finishTable, serve } from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});
const venue = () => advanceVenue.venue;
const { seated, cash, cardDeposit, payRest, giveBack, restId } = advanceBills(() => advanceVenue);
const steps = settledBillSteps(venue);

const byCard = { method: "card", entry: "reader", tendered: undefined };
const settled = { status: "settled", outstanding: "0.00", reserved: "0.00", overpaid: "0.00" };

async function finish(billId: string) {
  const [bill] = await venue().db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const party = { partyId: bill!.partyId! };
  await serve(venue(), party, billId);
  await finishTable(venue(), party as never);
}

/** 28.90, paid 26.70 by card and 2.20 in cash. */
async function paid() {
  const billId = await seated("Ham croquettes", "House paella", "Bread basket");
  const card = await cash(billId, "26.70", byCard);
  expect(card.status, JSON.stringify(card.json)).toBe(200);
  expect((await cash(billId, "2.20")).status).toBe(200);
  expect(await statusOf(venue(), billId)).toBe("settled");
  return { billId, cardId: (card.json.payment as { id: string }).id };
}

async function learn(billPaymentId: string, amount: string) {
  const [row] = await venue()
    .db.select({ id: payments.id })
    .from(payments)
    .where(eq(payments.billPaymentId, billPaymentId));
  const at = venue().clock.now().instant;
  const stored = await withTransaction(venue().db, (tx) =>
    storeFoundRefunds(tx, { nodeId: venue().cfg.nodeId, now: at }, row!.id, [
      { providerRefundRef: randomUUID(), amount: decimal(amount), at },
    ]),
  );
  expect(stored).toHaveLength(1);
}

async function owing() {
  const bill = await paid();
  await finish(bill.billId);
  await learn(bill.cardId, "26.70");
  return bill;
}

const read = async (billId: string) => {
  const answer = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as unknown as Awaited<ReturnType<typeof readTillBill>>;
};

/** The press as the till sends it, with none of the test helper's additions. */
async function press(billId: string, body: Record<string, unknown> = {}) {
  const { payAgain } = await read(billId);
  const answer = await venue().app.request(`/api/working-orders/${billId}/payments`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: venue().cookie },
    body: JSON.stringify({
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "30.00",
      applied: "26.70",
      tip: "0.00",
      shownInvoice: payAgain?.invoice.recipient ?? null,
      expectedEdit: payAgain?.edit,
      ...body,
    }),
  });
  return { status: answer.status, json: (await answer.json()) as Record<string, never> };
}

/** What the till asks for after Paid: the receipt, if still owed. */
const printOwed = async (billId: string) => {
  const asked = await send(venue().app, venue().cookie, "POST", `/api/sales/${billId}/receipt`, {
    ifOwed: true,
  });
  expect(asked.status, JSON.stringify(asked.json)).toBe(200);
};

const counts = () => ({
  filed: fiscalRecordCount(venue()),
  sales: venue().db.get(sql`select count(*) as n from sales`),
  receipts: venue().db.get(sql`select count(*) as n from print_jobs where sale_id is not null`),
  emails: venue().db.get(sql`select count(*) as n from invoice_deliveries`),
});
const taken = (billId: string) =>
  venue()
    .db.select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, billId))
    .all()
    .filter((row) => row.state === "received")
    .map((row) => `${row.method} ${row.applied} ${row.tip}`)
    .sort();
const today = () =>
  inTx(venue(), (tx) =>
    computeDailyClose(tx, {
      timeZone: "Europe/Madrid",
      dayCutover: "00:00",
      cutoverChanges: [],
      businessDay: venue().clock.now().instant.toISOString().slice(0, 10),
    }),
  );

it.each([
  ["cash", {}],
  ["the card reader", byCard],
])("takes 26.70 again by %s on a finished bill, files nothing and owes nothing", async (_, way) => {
  const { billId } = await owing();
  expect(await read(billId)).toMatchObject({
    status: "settled",
    outstanding: "26.70",
    payAgain: { edit: { billId, editorId: null } },
  });
  await printOwed(billId);
  const before = counts();
  expect(before.receipts).not.toEqual({ n: 0 });
  const day = await today();

  const answer = await press(billId, way);

  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({
    outcome: "received",
    balance: settled,
    invoice: { total: "28.90" },
  });
  await printOwed(billId);
  expect(counts()).toEqual(before);
  const after = await read(billId);
  expect(after).toMatchObject(settled);
  expect(after).not.toHaveProperty("payAgain");
  const now = await today();
  expect(Number(now.cash.tenderTotal) - Number(day.cash.tenderTotal)).toBeCloseTo(26.7);
  expect(now.vat).toEqual(day.vat);
});

it("takes the money once for a repeated press, two at once and a press on an old screen", async () => {
  const { billId } = await owing();
  const { payAgain } = await read(billId);
  const same = { submissionId: randomUUID(), expectedEdit: payAgain!.edit };
  const answers = await Promise.all([
    press(billId, same),
    press(billId, same),
    press(billId, { expectedEdit: payAgain!.edit }),
  ]);
  expect(answers.map((answer) => answer.status)).toEqual([200, 200, 409]);
  const late = await press(billId, { expectedEdit: payAgain!.edit });
  expect(late.status).toBe(409);
  expect(late.json).toMatchObject({ error: { code: "working_order.not_open" } });
  expect(taken(billId)).toEqual(["card 2670 0", "cash 220 0", "cash 2670 0"]);
});

it("holds the bill while a card has not answered, and takes no second payment", async () => {
  const { billId } = await owing();
  venue().card.stallNextCollect();
  const first = await press(billId, byCard);
  expect(first.json).toMatchObject({ outcome: "timeout" });
  expect(first.json).not.toHaveProperty("invoice");
  const waiting = await read(billId);
  expect(waiting).toMatchObject({ outstanding: "0.00", reserved: "26.70", payAgain: {} });
  const second = await press(billId, { expectedEdit: waiting.payAgain!.edit });
  expect(second.json).toMatchObject({ error: { code: "order.payment_in_flight" } });
});

it("takes it again on a Counter order at no table, whose press names no edit state", async () => {
  const counter = { zone: "counter", orderStart: "counter" } as const;
  const { zoneId } = await inTx(venue(), (tx) => offerProducts(tx, counter));
  const billId = await sentCounterOrder(venue(), zoneId, [TORTE]);
  const card = await press(billId, { ...byCard, applied: "18.00", expectedEdit: null });
  expect(card.json).toMatchObject({ balance: settled });
  await learn((card.json.payment as { id: string }).id, "18.00");
  expect(await read(billId)).toMatchObject({ outstanding: "18.00", payAgain: { edit: null } });
  const before = counts();
  const again = await press(billId, { applied: "18.00" });
  expect(again.json).toMatchObject({ outcome: "received", balance: settled, invoice: {} });
  expect(counts()).toEqual(before);
  expect(taken(billId)).toEqual(["card 1800 0", "cash 1800 0"]);
});

it("answers with no receipt while a card on an open table's closed bill has no answer", async () => {
  const bill = await paid();
  await learn(bill.cardId, "26.70");
  venue().card.stallNextCollect();
  const waiting = await cash(bill.billId, "26.70", byCard);
  expect(waiting.json).toMatchObject({ outcome: "timeout" });
  expect(waiting.json).not.toHaveProperty("invoice");
});

it("answers with no receipt for part of what an open table's closed bill owes", async () => {
  const bill = await paid();
  await learn(bill.cardId, "26.70");
  const part = await cash(bill.billId, "6.70");
  expect(part.json).toMatchObject({ outcome: "received", balance: { outstanding: "20.00" } });
  expect(part.json).not.toHaveProperty("invoice");
  const rest = await cash(bill.billId, "20.00");
  expect(rest.json).toMatchObject({ balance: settled, invoice: { total: "28.90" } });
});

it("takes nothing on a table bill whose edit state the press does not name", async () => {
  const { billId } = await owing();
  const answer = await press(billId, { expectedEdit: undefined });
  expect(answer.json).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "expectedEdit" } },
  });
  expect(await read(billId)).toMatchObject({ outstanding: "26.70" });
});

it("keeps owing after a card the reader refused", async () => {
  const { billId } = await owing();
  venue().card.failNextCollect();
  const first = await press(billId, byCard);
  expect(first.json).toMatchObject({ outcome: "declined" });
  expect(await read(billId)).toMatchObject({ outstanding: "26.70", payAgain: {} });
});

it("takes a tip on top", async () => {
  const { billId } = await owing();
  const before = await today();
  const answer = await press(billId, { ...byCard, addedTip: "2.00", tip: "2.00" });
  expect(answer.json).toMatchObject({ balance: { ...settled, tips: "2.00" } });
  const after = await today();
  expect(Number(after.cash.tenderTotal) - Number(before.cash.tenderTotal)).toBeCloseTo(28.7);
  expect(Number(after.cash.tipTotal) - Number(before.cash.tipTotal)).toBeCloseTo(2);
});

it("takes part of it and leaves the rest to pay", async () => {
  const { billId } = await owing();
  const answer = await press(billId, {
    kind: "contribution",
    shareOf: undefined,
    amount: "6.70",
    applied: "6.70",
    tendered: "6.70",
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).not.toHaveProperty("invoice");
  expect(await read(billId)).toMatchObject({ outstanding: "20.00", payAgain: {} });
});

it("offers it on a full invoice, made at once or later, and for a deposit", async () => {
  const later = await paid();
  await madeFullInvoiceOf(venue(), later.billId);
  await finish(later.billId);
  await learn(later.cardId, "26.70");
  expect(await read(later.billId)).toHaveProperty("payAgain");
  const before = counts();
  expect((await press(later.billId)).json).toMatchObject({ balance: settled });
  expect(counts()).toEqual(before);

  const billId = await seated("Ham croquettes", "House paella");
  await chooseFullInvoice(venue(), billId);
  const card = await cash(billId, "26.70", byCard);
  await finish(billId);
  await learn((card.json.payment as { id: string }).id, "26.70");
  expect(await read(billId)).toHaveProperty("payAgain");
  expect((await press(billId)).json).toMatchObject({ balance: settled });

  const withDeposit = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  await cardDeposit(withDeposit, "22.00", "reader");
  await payRest(withDeposit, "49.50");
  await finish(withDeposit);
  const [deposit] = (await read(withDeposit)).payments;
  await learn(deposit!.id, "22.00");
  expect(await read(withDeposit)).toMatchObject({ outstanding: "22.00", payAgain: {} });
  const answer = await press(withDeposit, { applied: "22.00" });
  expect(answer.json).toMatchObject({ balance: settled });
});

it("does not offer it where no refund was found, or something was decided since", async () => {
  const plain = await paid();
  await finish(plain.billId);
  expect(await read(plain.billId)).not.toHaveProperty("payAgain");

  const seatedStill = await paid();
  await learn(seatedStill.cardId, "26.70");
  expect(await read(seatedStill.billId)).toMatchObject({ outstanding: "26.70" });
  expect(await read(seatedStill.billId)).not.toHaveProperty("payAgain");

  const given = await steps.owingTen();
  expect(await read(given.tabId)).toMatchObject({ outstanding: "10.00" });
  venue().db.run(sql`update parties set state = 'closed', closed_at = '2026-12-22T13:00:00.000Z'
    where id = (select party_id from working_orders where id = ${given.tabId})`);
  expect(await read(given.tabId)).not.toHaveProperty("payAgain");

  const corrected = await paid();
  await giveBack(await restId(corrected.billId), "2.20");
  await finish(corrected.billId);
  await learn(corrected.cardId, "26.70");
  expect(await read(corrected.billId)).toMatchObject({ outstanding: "26.70" });
  expect(await read(corrected.billId)).not.toHaveProperty("payAgain");

  const elsewhere = await owing();
  const at = { now: null };
  const ask = (nodeId: string) =>
    inTx(venue(), async (tx) =>
      payAgainOf(tx, await readBillBalance(tx, elsewhere.billId, at), nodeId),
    );
  expect(await ask(venue().cfg.nodeId)).toBeDefined();
  expect(await ask(randomUUID())).toBeUndefined();
});
