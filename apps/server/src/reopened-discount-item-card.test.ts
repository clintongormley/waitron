import { excessRefunds } from "./closed-bill-money.js";
import { listAccountantExport } from "./accountant-export.js";
import { giveBackRefundOf } from "./give-back-plan.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { ask, giveBackBody } from "./testing/full-invoice-give-back.js";
import { takeBillPayment, takeReaderBillPayment } from "./testing/bill-payment-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAttempting, payments } from "@waitron/payments";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import {
  fiscalRecordCount,
  partyRevisionOf,
  refundAsManager,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
} from "./testing/corrected-bills.js";
import { inTx } from "./testing/party-venue.js";
import { discountSpecLine, specDeps, specLineId } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";

// One dish of a reopened, paid and discounted bill paid for by itself on the reader: the payment
// closes the reopened bill, which files what left it.
let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);
const venue = () => corrected.venue;
const pressTill = (path: string, body: object) =>
  send(corrected.app, corrected.cookie, "POST", path, body);
const post = (path: string, body: object) => pressTill(`/api/working-orders/${path}`, body);

const revisionOf = (billId: string) => inTx(venue(), (tx) => readOrderRevision(tx, billId));
const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: null }));

/** Bills made since the case began, oldest first. */
let from = { bill: 0, refund: 0 };
beforeEach(() => {
  [from] = venue().db.all<typeof from>(sql`select
    (select coalesce(max(rowid), 0) from working_orders) as bill,
    (select coalesce(max(rowid), 0) from refunds) as refund`) as [typeof from];
});

const euros = (cents: number) => (cents / 100).toFixed(2);

/** For each bill of the case, the gross it charges and the gross filed for it by VAT rate, and the
 * money the venue keeps of all its payments. */
function ledger() {
  const { db } = venue();
  const bills = db.all<{ id: string; status: string }>(
    sql`select id, status from working_orders where rowid > ${from.bill} order by rowid`,
  );
  const byRate = (rows: { rate: number; gross: number }[]) =>
    Object.fromEntries(
      rows.filter(({ gross }) => gross !== 0).map((r) => [r.rate / 100, euros(r.gross)]),
    );
  const [{ kept }] = db.all<{ kept: number }>(sql`select
      (select coalesce(sum(applied), 0) from bill_payments paid join working_orders o on o.id = paid.working_order_id
        where o.rowid > ${from.bill} and paid.state = 'received')
      - (select coalesce(sum(back.applied_amount), 0) from refunds back
        where back.rowid > ${from.refund} and back.state = 'completed') as kept`) as [
    { kept: number },
  ];
  return {
    kept: euros(kept),
    bills: bills.map(({ id, status }) => ({
      status,
      charged: byRate(
        db.all(sql`select case name when 'Lemonade' then 2100 else 1000 end as rate,
          sum(line_total) as gross from working_order_lines
          where working_order_id = ${id} group by 1 order by 1`),
      ),
      filed: byRate(
        db.all(sql`select line.vat_rate as rate, sum(line.line_gross) as gross
          from sales own join sales s on s.id = own.id or s.corrects_sale_id = own.id
          join sale_lines line on line.sale_id = s.id
          where own.working_order_id = ${id} group by line.vat_rate order by line.vat_rate`),
      ),
    })),
  };
}

const print = async ({ tabId }: Bill) =>
  post(`${tabId}/close-reopened`, {
    how: "print",
    expectedRevision: await revisionOf(tabId),
  });

const meal = (drinks = "1") =>
  steps.bill(
    ["Paella", TORTE, "Lemonade"].map((name) => ({
      name,
      quantity: name === "Lemonade" ? drinks : "1",
    })),
    "takeaway",
  );
const refundView = async (id: string) =>
  (await send(corrected.app, corrected.cookie, "GET", `/api/transactions/${id}/give-back`)).json;

async function reopenedWithTenOff(drinks = "1") {
  const bill = await meal(drinks);
  await discountSpecLine(corrected.spec, bill.tabId, null, 1000);
  await steps.payRest(bill);
  const reopened = await post(`${bill.tabId}/reopen`, {
    expectedRevision: await revisionOf(bill.tabId),
  });
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  return bill;
}

it.each(["whole", "counted", "one of two", "added"])(
  "refunds one dish at its restored price once (%s)",
  async (choice) => {
    const pair = choice === "one of two";
    const cake = choice === "added";
    const counted = choice === "counted" || pair;
    const bill = await reopenedWithTenOff(pair ? "2" : "1");
    await steps.removeDiscounts(bill);
    if (cake) await steps.order(bill, [{ name: "Cake", quantity: "1" }]);
    await steps.payRest(bill);
    const { saleId } = await balanceOf(bill.tabId);
    const route = `/api/transactions/${saleId}/give-back`;
    const view = await send(corrected.app, corrected.cookie, "GET", route);
    const lines = view.json.lines as { id: string; left: string }[];
    const drinks = pair ? "7.00" : "3.50";
    expect(lines.map((line) => line.left).sort()).toEqual(
      cake ? ["15.00", "20.00", "3.50", "4.95"] : ["15.00", "20.00", drinks],
    );
    const dish = lines.find((line) => line.left === (cake ? "4.95" : drinks))!;
    if (pair) expect(dish).toMatchObject({ portionAmounts: ["3.50", "3.50"] });
    const body = await refundBody(
      saleId!,
      ask("dishes", cake ? "4.95" : "3.50", {
        lineIds: [dish.id],
        ...(counted && { portionCounts: { [dish.id]: 1 } }),
      }),
    );
    if (counted)
      expect(body.expected[0]).toMatchObject({
        allocation: { [dish.id]: { count: 1, cents: 350 } },
      });
    for (const replayed of [false, true]) {
      const answer = await pressTill(route, {
        ...body,
        drawer: "none",
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(answer.json.replayed).toBe(replayed);
    }
    expect(ledger().kept).toBe(pair || cake ? "38.50" : "35.00");
    expect(ledger().bills[0]!.filed).toEqual(
      pair || cake ? { 10: "35.00", 21: "3.50" } : { 10: "35.00" },
    );
  },
);

async function reader(bill: Bill, applied: string, shareOf = 1, tip = "0.00") {
  await takeReaderBillPayment(
    { ...specDeps(corrected.spec), provider: corrected.card },
    venue().cfg,
    bill.tabId,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf,
      method: "card",
      entry: "reader",
      simulationOutcome: "captured",
      applied,
      tip,
      addedTip: tip,
    },
    venue().operator,
  );
}

const refundBody = (id: string, request: ReturnType<typeof ask>) =>
  giveBackBody(corrected, corrected.cookie, id, request, corrected.reasonId);

async function paidAtFullPrice(method: string) {
  const bill = await reopenedWithTenOff();
  await steps.removeDiscounts(bill);
  if (method === "cash") expect(await steps.payRest(bill)).toBe("3.85");
  else await reader(bill, "3.85");
  return { bill, ...(await balanceOf(bill.tabId)) };
}

it("does not offer an extra back on the later card after cancelling its dish", async () => {
  const bill = await meal();
  await steps.payRest(bill);
  await steps.reopen(bill);
  await steps.order(bill, [{ name: "Paella", quantity: "1" }]);
  await reader(bill, "20.00");
  await steps.reopen(bill);
  await steps.cancel(bill, await specLineId(corrected.spec, bill.tabId, "Paella", 1));
  await steps.close(bill);
  const { saleId } = await balanceOf(bill.tabId);
  expect((await refundView(saleId!)).refundDestinations).toMatchObject({
    extra: [{ way: "cash", maximum: "20.00" }],
  });
});

it("rejects a stale cash refund after replacing a returned payment", async () => {
  const bill = await meal();
  await reader(bill, "38.50");
  const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
  const { saleId, payments: paid } = await balanceOf(bill.tabId);
  const outside = { outside: true, outsideNote: "TX1" } as const;
  const returned = await refundAsManager(till, bill.tabId, paid[0]!.id, "10.00", outside);
  expect(returned.status).toBe(200);
  await steps.reopen(bill);
  expect(await steps.payRest(bill)).toBe("10.00");
  const cash = (await balanceOf(bill.tabId)).payments.at(-1)!;
  const body = await refundBody(saleId!, ask("goodwill", "3.00"));
  expect(
    (await refundAsManager(till, bill.tabId, cash.id, "3.00", { drawer: "none" })).status,
  ).toBe(200);
  const answer = await pressTill(`/api/transactions/${saleId}/give-back`, {
    ...body,
    drawer: "none",
  });
  expect(answer.json).toMatchObject({ code: "give_back.changed" });
  expect(ledger().kept).toBe("35.50");
});

it("records a confirmed terminal return once when another till refunded part first", async () => {
  const bill = await reopenedWithTenOff();
  await steps.removeDiscounts(bill);
  await takeBillPayment(
    specDeps(corrected.spec),
    venue().cfg,
    bill.tabId,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "manual",
      applied: "3.85",
      tip: "0.00",
    },
    venue().operator,
  );
  const { saleId, payments: paid } = await balanceOf(bill.tabId);
  const way = paid[1]!.id;
  const body = await refundBody(saleId!, ask("goodwill", "3.85", { way }));
  const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
  const other = await refundAsManager(till, bill.tabId, way, "1.00", { manualConfirmed: true });
  expect(other.status, JSON.stringify(other.json)).toBe(200);
  for (const replayed of [false, true]) {
    const answer = await pressTill(`/api/transactions/${saleId}/give-back`, {
      ...body,
      manualConfirmed: true,
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      replayed,
      parts: [{ state: "completed", amount: "3.85" }],
    });
    expect(ledger().kept).toBe("33.65");
  }
  expect(excessRefunds(venue().db).find((r) => r.paymentId === way)?.excess).toBe(100);
});

it("refuses a stale press after another till refunds the later payment", async () => {
  const { bill, saleId, payments: paid } = await paidAtFullPrice("cash");
  const body = await refundBody(saleId!, ask("goodwill", "3.00"));
  const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
  const back = await refundAsManager(till, bill.tabId, paid[1]!.id, "3.00", { drawer: "none" });
  expect(back.status).toBe(200);
  const route = `/api/transactions/${saleId}/give-back`;
  const answer = await pressTill(route, { ...body, drawer: "none" });
  expect(answer.json).toMatchObject({ code: "give_back.changed" });
  expect(ledger().kept).toBe("35.50");
});

async function refundCard(saleId: string, way: string, amount: string) {
  const body = await refundBody(saleId, ask("goodwill", amount, { way }));
  const answer = await pressTill(`/api/transactions/${saleId}/give-back`, body);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

it.each(["3.85", "1.00"])(
  "keeps the later payment on the receipt and deducts %s on the full invoice",
  async (amount) => {
    const { bill, saleId, payments: paid } = await paidAtFullPrice("card");
    await refundCard(saleId!, paid[1]!.id, amount);
    const count = fiscalRecordCount(venue());
    await steps.reopen(bill);
    expect(await print(bill)).toMatchObject({ status: 200 });
    expect(fiscalRecordCount(venue())).toBe(count);
    const total = amount === "3.85" ? "34.65" : "37.50";
    expect(await balanceOf(bill.tabId)).toMatchObject({ outstanding: "0.00", received: total });
    const ticket = (id: string) =>
      inTx(venue(), (tx) => readTransactionReceipt(venue().backend, tx, venue().cfg, id));
    expect
      .soft((await ticket(saleId!)).payments)
      .toMatchObject([{ amount: "34.65" }, { amount: "3.85" }]);
    const invoice = await steps.makeFullInvoice(saleId!);
    expect(await ticket(invoice)).toMatchObject({
      total,
      payments: [
        { amount: "34.65" },
        ...(amount === "1.00" ? [{ amount: "2.85", refunds: [{ amount }] }] : []),
      ],
    });
  },
);

it.each(["cash", "card"])(
  "refunds the extra %s payment without reversing the deposit",
  async (method) => {
    const bill = await meal();
    await steps.payOnAccount(bill, "36.00");
    expect(await steps.payRest(bill)).toBe("2.50");
    await steps.reopen(bill);
    await steps.order(bill, [{ name: "Paella", quantity: "1" }]);
    if (method === "cash") expect(await steps.payRest(bill)).toBe("20.00");
    else await reader(bill, "20.00");
    const { saleId, payments: paid } = await balanceOf(bill.tabId);
    if (method === "cash") await steps.giveBack(saleId!, "20.00");
    else await refundCard(saleId!, paid.at(-1)!.id, "20.00");
    expect((await balanceOf(bill.tabId)).outstanding).toBe("0.00");
    expect(ledger().kept).toBe("38.50");
    const rows = venue().db.all<{ id: string; total: number }>(
      sql`select id,total from sales where corrects_sale_id = ${saleId} order by rowid`,
    );
    expect(rows.map((row) => row.total)).toEqual([2000, -2000]);
    expect(filedInvoiceOf(venue().db, rows[1]!.id)).toMatchObject({ kind: "R5", total: "2.50" });
  },
);

it.each(["cash", "card"])("offers the later %s payment for dishes and goodwill", async (method) => {
  const { saleId, payments: paid } = await paidAtFullPrice(method);
  const route = `/api/transactions/${saleId}/give-back`;
  const approval = await inTx(venue(), (tx) =>
    giveBackRefundOf(
      tx,
      { way: "cash", cashInstead: true },
      false,
      false,
      [paid[1]!.id],
      new Date(venue().clock.now().instant.getTime() + 3 * 86400000),
    ),
  );
  expect(approval).toMatchObject(
    method === "card" ? { paidBy: "card" } : { paidBy: "cash", receivedOnEarlierDay: true },
  );
  const view = await send(corrected.app, corrected.cookie, "GET", route);
  expect(view.status).toBe(200);
  expect(view.json.ways).toMatchObject(
    method === "cash"
      ? [{ way: "cash", moneyLeft: "38.50" }]
      : [
          { way: "cash", moneyLeft: "34.65" },
          { way: paid[1]!.id, moneyLeft: "3.85", manual: false, reason: null },
        ],
  );
  const ways =
    method === "cash"
      ? [{ way: "cash", maximum: "38.50", available: true }]
      : [
          { way: "cash", maximum: "38.50", available: true },
          { way: paid[1]!.id, maximum: "3.85", available: true },
        ];
  expect(view.json.refundDestinations).toMatchObject({ dishes: ways, goodwill: ways, extra: [] });
  const card = method === "card";
  const request = card ? ask("goodwill", "3.85", { way: paid[1]!.id }) : ask("goodwill", "38.50");
  const body = await refundBody(saleId!, request);
  for (const replayed of [false, true]) {
    const answer = await pressTill(route, card ? body : { ...body, drawer: "none" });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json.replayed).toBe(replayed);
  }
  const later = venue().db.all<{ id: string }>(
    sql`select id, method, applied_amount as amount from refunds where bill_payment_id=${paid[1]!.id} and state='completed'`,
  );
  expect(later).toMatchObject([{ method, amount: 385 }]);
  const url = `/api/tender-refunds/${later[0]!.id}/receipt`;
  const slip = await send(corrected.app, corrected.cookie, "GET", url);
  const [original] = venue().db.all<{ n: number }>(
    sql`select invoice_number as n from sales where id=${saleId}`,
  );
  expect(slip.json).toMatchObject({
    parent: "sale",
    invoiceNumber: `A/${original!.n}`,
    method,
    refund: { saleId, tenderId: paid[1]!.id },
  });
  expect((await refundView(saleId!)).refundIds).toContain(later[0]!.id);
  if (card) {
    expect(ledger().kept).toBe("34.65");
    await steps.giveBack(saleId!, "34.65");
  }
  expect(ledger().kept).toBe("0.00");
  expect(ledger().bills[0]!.filed).toEqual({});
});

it("refunds the original payment after removing the discount and collecting the difference", async () => {
  const bill = await reopenedWithTenOff();
  await steps.removeDiscounts(bill);
  expect(await steps.payRest(bill)).toBe("3.85");
  const { saleId } = await balanceOf(bill.tabId);

  await steps.giveBack(saleId!, "34.65");

  expect(ledger()).toEqual({
    kept: "3.85",
    bills: [
      {
        status: "settled",
        charged: { 10: "35.00", 21: "3.50" },
        filed: { 10: "3.50", 21: "0.35" },
      },
    ],
  });
});

/** Pays for the bill's Paella on the reader, which gives no answer yet or declines the card at once. */
async function payPaella(bill: Bill, answer: "attempting" | "declined" = "attempting") {
  const lineId = await specLineId(corrected.spec, bill.tabId, "Paella");
  const body = { picks: [{ lineId }], method: "card", entry: "reader" };
  const preview = await post(`${bill.tabId}/item-payments/preview`, body);
  expect(preview.status, JSON.stringify(preview.json)).toBe(200);
  const paid = await post(`${bill.tabId}/item-payments`, {
    ...body,
    submissionId: randomUUID(),
    partyId: bill.partyId,
    expectedPartyRevision: await partyRevisionOf(venue() as unknown as BillVenue, bill.tabId),
    expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, bill.tabId))],
    applied: preview.json.total,
    tip: "0.00",
    simulationOutcome: answer,
  });
  expect(paid.json).toMatchObject({
    payment: { outcome: answer === "declined" ? "declined" : "timeout" },
  });
}

/** The bank says whether the waiting card was charged, and the box's next pass learns it. */
async function answerLate(charged: boolean) {
  const [card] = venue().db.all<{ provider: string; paymentRef: string }>(
    sql`select provider, payment_ref as paymentRef from payments where state = 'attempting'`,
  );
  const at = venue().clock.now().instant;
  await inTx(venue(), async (tx) =>
    charged
      ? captureAttempting(tx, { ...card!, externalRef: randomUUID(), settledAt: at })
      : tx
          .update(payments)
          .set({
            state: "failed",
            resolutionOutcome: "failed",
            resolutionCancelledAtProvider: true,
            resolutionProviderStatus: "canceled",
            resolvedAt: at.toISOString(),
          })
          .where(eq(payments.paymentRef, card!.paymentRef)),
  );
  await settlePendingBillPayments({ ...specDeps(corrected.spec), cfg: venue().cfg });
}

/** Gives back in cash what the bill took too much of. */
async function giveExtraBack({ tabId }: Bill) {
  const { overpaid, payments: paid } = await balanceOf(tabId);
  const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
  const back = await refundAsManager(till, tabId, paid[0]!.id, overpaid, {
    overpaid: true,
    drawer: "none",
  });
  expect(back.status, JSON.stringify(back.json)).toBe(200);
}

const same = (rates: Record<string, string>) => ({
  status: "settled",
  charged: rates,
  filed: rates,
});
const PAELLA_PAID = same({ 10: "18.00" });
const REST_AT_TEN_OFF = same({ 10: "13.50", 21: "3.15" });
const REST_AT_LIST = same({ 10: "15.00", 21: "3.50" });
const EMPTIED = { status: "abandoned", charged: {}, filed: {} };

describe("the Paella of a reopened 38.50 bill with 10% off, 34.65 paid, paid for on the reader", () => {
  it("files the bill without it once charged late, though Print was pressed first", async () => {
    const bill = await reopenedWithTenOff();
    await payPaella(bill);
    expect(await print(bill)).toMatchObject({ status: 200 });

    await answerLate(true);

    expect(ledger()).toEqual({ kept: "52.65", bills: [REST_AT_TEN_OFF, PAELLA_PAID] });
    await giveExtraBack(bill);
    expect(ledger()).toEqual({ kept: "34.65", bills: [REST_AT_TEN_OFF, PAELLA_PAID] });
  });

  it.each(["declined", "attempting"] as const)(
    "puts it back with its 10%% when the reader answers %s and nothing is charged, and Print files nothing",
    async (answer) => {
      const bill = await reopenedWithTenOff();
      await payPaella(bill, answer);

      if (answer === "attempting") await answerLate(false);

      expect((await balanceOf(bill.tabId)).outstanding).toBe("0.00");
      expect(await print(bill)).toMatchObject({ status: 200 });
      expect(ledger()).toEqual({
        kept: "34.65",
        bills: [same({ 10: "31.50", 21: "3.15" }), EMPTIED],
      });
    },
  );

  it("files the rest at list price when the 10% is removed while the card waits, and Print has nothing left to close", async () => {
    const bill = await reopenedWithTenOff();
    await payPaella(bill);
    await steps.removeDiscounts(bill);

    await answerLate(true);

    expect(await print(bill)).toMatchObject({ json: { code: "bill.not_reopened" } });
    expect(ledger()).toEqual({ kept: "52.65", bills: [REST_AT_LIST, PAELLA_PAID] });
    await giveExtraBack(bill);
    expect(ledger()).toEqual({ kept: "36.50", bills: [REST_AT_LIST, PAELLA_PAID] });
  });

  it("puts it back at list price when the 10% is removed while the card waits and nothing was charged", async () => {
    const bill = await reopenedWithTenOff();
    await payPaella(bill);
    await steps.removeDiscounts(bill);

    await answerLate(false);

    expect(await steps.payRest(bill)).toBe("3.85");
    expect(ledger()).toEqual({
      kept: "38.50",
      bills: [same({ 10: "35.00", 21: "3.50" }), EMPTIED],
    });
  });
});

it("replays only the completed card refund after reopening again", async () => {
  const { bill, saleId, payments: paid } = await paidAtFullPrice("card");
  const route = `/api/transactions/${saleId}`;
  const body = await refundBody(saleId!, ask("goodwill", "35.65"));
  const first = await pressTill(route + "/give-back", { ...body, drawer: "none" });
  expect(first.json).toMatchObject({ underWay: { left: "1.00" } });
  const leg = {
    submissionId: randomUUID(),
    tenderId: paid[1]!.id,
    invoiceCorrectionId: (first.json.parts as { correctionId: string }[])[0]!.correctionId,
    appliedAmount: "1.00",
    tipAmount: "0.00",
    reason: "Goodwill",
  };
  const url = route + "/refunds";
  const done = await pressTill(url, leg);
  expect(done.json).toMatchObject({ state: "completed" });
  await steps.reopen(bill);
  const repeat = await pressTill(url, { ...leg, submissionId: leg.submissionId.toUpperCase() });
  expect(repeat.status, JSON.stringify(repeat.json)).toBe(200);
  expect(repeat.json).toMatchObject({ id: done.json.id, state: "completed" });
  const fresh = await pressTill(url, { ...leg, submissionId: randomUUID() });
  expect(fresh).toMatchObject({ status: 409, json: { code: "tender.refund_unavailable" } });
  expect(ledger().kept).toBe("2.85");
});

it.each(["retry", "unfiled", "resend", "declined", "returned", "partial"])(
  "finishes one split refund on the later reader payment only once (%s)",
  async (how) => {
    const { bill, saleId, payments: paid } = await paidAtFullPrice("card");
    const route = `/api/transactions/${saleId}`;
    const press = (suffix: string, body: object) => pressTill(route + suffix, body);
    expect((await press("/give-back/preview", ask("goodwill", "38.51"))).status).toBe(400);
    const body = await refundBody(saleId!, ask("goodwill", "38.50"));
    const first = await press("/give-back", { ...body, drawer: "none" });
    expect(first.json).toMatchObject({ underWay: { moneyBack: "34.65", left: "3.85" } });
    const tenderId = paid[1]!.id;
    const invoiceCorrectionId = (first.json.parts as { correctionId: string }[])[0]!.correctionId;
    const leg = {
      submissionId: randomUUID(),
      tenderId,
      appliedAmount: "3.85",
      tipAmount: "0.00",
      reason: "Goodwill",
    };
    const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
    const direct = await refundAsManager(till, bill.tabId, tenderId, "3.85");
    expect(direct.json).toMatchObject({ code: "invoice_correction.already_open" });
    expect((await press("/refunds", leg)).json).toMatchObject({
      code: "tender.refund_unavailable",
    });
    if (["declined", "returned", "partial"].includes(how)) {
      if (how !== "declined") {
        const amount = how === "partial" ? "1.00" : "3.85";
        Object.assign(corrected.card, {
          ...(how === "partial" && { existingRefundRefs: async () => ["external"] }),
          lookupCompletedRefunds: async (processorRef: string) => ({
            kind: "known",
            processorRef,
            captured: "3.85",
            refunds: [{ providerRefundRef: "external", amount }],
          }),
        });
        onTestFinished(() => {
          Reflect.deleteProperty(corrected.card, "lookupCompletedRefunds");
          if (how === "partial") Reflect.deleteProperty(corrected.card, "existingRefundRefs");
        });
      }
      if (how !== "partial") {
        const decline = vi.spyOn(corrected.card, "sendRefund").mockResolvedValueOnce({
          kind: "outcome",
          outcome: "failed",
          providerRefundRef: randomUUID(),
          providerStatus: "failed",
        });
        onTestFinished(() => decline.mockRestore());
      }
      const attempt = await press("/refunds", { ...leg, invoiceCorrectionId });
      expect(attempt.json).toMatchObject({ state: "failed" });
      if (how === "partial") {
        const rest = { ...leg, appliedAmount: "2.85", submissionId: randomUUID() };
        const result = await press("/refunds", { ...rest, invoiceCorrectionId });
        expect(result.json).toMatchObject({ state: "completed" });
      } else {
        const cash = { submissionId: randomUUID(), tenderId, amount: "3.85", drawer: "none" };
        const pay = () => pressTill(`/api/invoice-corrections/${invoiceCorrectionId}/cash`, cash);
        if (how === "returned") {
          expect((await pay()).json).toMatchObject({
            code: "tender.refunded_elsewhere",
            params: { money: "3.85" },
          });
          expect(ledger().kept).toBe("3.85");
          return;
        }
        const paidBack = await pay();
        expect(paidBack.json).toMatchObject({
          refunds: [{ saleId, tenderId, state: "completed", appliedAmount: "3.85" }],
        });
        expect((await pay()).json).toMatchObject({
          replayed: true,
          refunds: paidBack.json.refunds,
        });
      }
    } else {
      const sendRefund = corrected.card.sendRefund.bind(corrected.card);
      const lost = vi
        .spyOn(corrected.card, "sendRefund")
        .mockImplementationOnce(async (request) => {
          await sendRefund(request);
          return { kind: "uncertain", reason: "network" };
        });
      onTestFinished(() => lost.mockRestore());
      const pending = await press("/refunds", { ...leg, invoiceCorrectionId });
      expect(pending.json).toMatchObject({ saleId, tenderId, state: "pending" });
      const id = pending.json.id as string;
      const url = `/api/tender-refunds/${id}`;
      expect((await send(corrected.app, corrected.cookie, "GET", url)).json).toMatchObject({
        id,
        saleId,
        tenderId,
        state: "pending",
      });
      expect(
        (await press("/refunds", { ...leg, invoiceCorrectionId, submissionId: randomUUID() }))
          .status,
      ).toBe(409);
      const completed = { id, saleId, tenderId, state: "completed" };
      if (how === "unfiled") {
        const refused = vi
          .spyOn(venue().backend, "correctionAdmissionFor")
          .mockResolvedValue({ eligible: false, reason: "voided" } as never);
        onTestFinished(() => refused.mockRestore());
      }
      const finish =
        how === "retry" || how === "unfiled"
          ? await pressTill(url + "/retry", {})
          : await press("/refunds", { ...leg, invoiceCorrectionId });
      expect(finish.json).toMatchObject(completed);
      expect((await press("/refunds", { ...leg, invoiceCorrectionId })).json).toMatchObject(
        completed,
      );
      expect(lost).toHaveBeenCalledTimes(1);
    }
    expect(ledger().kept).toBe("0.00");
    if (how === "unfiled") {
      const closed = await pressTill(`/api/invoice-corrections/${invoiceCorrectionId}/close`, {
        override: { personId: corrected.ownerId, pin: "1234" },
      });
      expect(closed.json).toMatchObject({ state: "closed", correctiveSaleId: null });
    }
    const day = (offset: number) =>
      new Date(venue().clock.now().instant.getTime() + offset * 86400000)
        .toISOString()
        .slice(0, 10);
    const data = await inTx(venue(), (tx) =>
      listAccountantExport(tx, { from: day(-1), to: day(1) }),
    );
    expect(
      data.refundsWithoutCorrective
        .filter((row) => row.saleId === saleId)
        .map((row) => row.amount)
        .sort(),
    ).toEqual(how === "unfiled" ? ["3.85", "34.65"] : []);
    if (how === "unfiled") return;
    expect(ledger().bills[0]!.filed).toEqual({});
    const { db } = venue();
    const rows = db.all<{ id: string; total: number }>(
      sql`select id,total from sales where corrects_sale_id = ${saleId} order by rowid`,
    );
    expect(rows.map((r) => r.total)).toEqual([385, -3850]);
    const [restated, refund] = rows.map((r) => filedInvoiceOf(db, r.id));
    expect(restated).toMatchObject({ correctionKind: "S", total: "38.50" });
    expect(refund).toMatchObject({ kind: "R5", correctionKind: "I", total: "-38.50" });
    expect(refund!.breakdown).toMatchObject(
      restated!.breakdown.map(({ rate, base, vat }) => ({
        rate,
        base: "-" + base,
        vat: "-" + vat,
      })),
    );
  },
);

it.each(["full", "replacement", "changed"])(
  "refunds the current invoice (%s) once",
  async (kind) => {
    const { saleId } = await paidAtFullPrice("cash");
    const full = await steps.makeFullInvoice(saleId!);
    const target =
      kind === "full"
        ? full
        : kind === "replacement"
          ? await steps.replace(full)
          : await steps.changeCustomer(full);
    const count = fiscalRecordCount(venue());
    await steps.giveBack(saleId!, "38.50");
    expect(fiscalRecordCount(venue())).toBe(count + 1);
    expect(ledger().kept).toBe("0.00");
    const { db } = venue();
    const [last] = db.all<{ id: string }>(sql`select id from sales order by rowid desc limit 1`);
    expect(filedInvoiceOf(db, last!.id)).toMatchObject({
      kind: "R1",
      correctionKind: "I",
      total: "-38.50",
      corrects: [{ number: filedInvoiceOf(db, target).number }],
    });
  },
);

it.each([true, false])(
  "deducts a prior return before refunding the remaining payment (repaid %s)",
  async (repaid) => {
    const bill = repaid ? await meal() : await reopenedWithTenOff();
    if (!repaid) await steps.removeDiscounts(bill);
    await reader(bill, repaid ? "38.50" : "3.85");
    const { saleId, payments: paid } = await balanceOf(bill.tabId);
    const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
    const back = await refundAsManager(
      till,
      bill.tabId,
      paid.at(-1)!.id,
      repaid ? "10.00" : "1.00",
      { outside: true, outsideNote: "TX1" },
    );
    expect(back.status, JSON.stringify(back.json)).toBe(200);
    if (repaid) {
      await steps.reopen(bill);
      expect(await steps.payRest(bill)).toBe("10.00");
    }
    const { ways, refundDestinations } = await refundView(saleId!);
    expect(refundDestinations).toMatchObject({
      goodwill: [{ maximum: repaid ? "38.50" : "37.50" }, expect.anything()],
    });
    const card = (ways as { way: string }[]).find((w) => w.way !== "cash")!;
    await refundCard(saleId!, card.way, repaid ? "28.50" : "2.85");
    await steps.giveBack(saleId!, repaid ? "10.00" : "34.65");
    expect(ledger().kept).toBe("0.00");
    expect((await balanceOf(bill.tabId)).outstanding).toBe(repaid ? "0.00" : "1.00");
  },
);

it.each([false, true])("leaves tips out of two later payments (Keep as tip %s)", async (keep) => {
  const bill = await meal();
  await steps.payRest(bill);
  await steps.reopen(bill);
  const drink = await specLineId(corrected.spec, bill.tabId, "Lemonade");
  await steps.order(bill, [{ name: "Lemonade", quantity: "2" }]);
  await reader(bill, "3.50", 2, "1.00");
  await reader(bill, "3.50");
  const { saleId } = await balanceOf(bill.tabId);
  if (keep) {
    await steps.reopen(bill);
    await steps.cancel(bill, drink);
    const kept = await post(`${bill.tabId}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid: "3.50",
    });
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    await steps.close(bill);
  }
  const { ways } = await refundView(saleId!);
  expect((ways as { moneyLeft: string }[]).map((w) => w.moneyLeft).sort()).toEqual(
    keep ? ["3.50", "38.50"] : ["3.50", "3.50", "38.50"],
  );
  if (keep) return;
  const before = fiscalRecordCount(venue());
  await steps.giveBack(saleId!, "7.00");
  expect(fiscalRecordCount(venue())).toBe(before + 1);
  expect(ledger().kept).toBe("38.50");
  expect(
    venue().db.all(sql`select total from sales where corrects_sale_id = ${saleId} order by rowid`),
  ).toEqual([{ total: 700 }, { total: -700 }]);
});
