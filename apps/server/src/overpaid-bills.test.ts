import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { guestHistory } from "./guest-order-money.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  billKeptTips,
  billPayments,
  readVenueClock,
  serviceCommands,
  taxpayer,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { loginWithPin } from "@waitron/identity";
import { payments } from "@waitron/payments";
import { businessDayAt, businessDayBounds, saleId as brandSaleId } from "@waitron/shared";
import { liftPaymentGuard } from "@waitron/payments/src/testing/lift-payment-guard.js";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { creditToZero } from "./cancel-credit.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { openExcess, overpaidRelation, overpaidReport } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import { advanceBills } from "./testing/advance-bills.js";
import {
  inTx,
  provisionBillVenue,
  refundAsManager,
  seatedWith,
  send,
  takeContribution,
  torteByReaderBody,
  type BillVenue,
} from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { issueOrderInvoice, printOrderForTest } from "./testing/issue-order.js";
import { closeBillOnNextDay, managementPayments } from "./testing/later-sale-date-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { pressClose, storeCash } from "./testing/exactly-paid-fixture.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { readTillPartyBills } from "./till-party-bills.js";
import { withTransactionUndone } from "./undone-write.js";
import { handOverOrder, placeOrder } from "./working-order-counter.js";
import { parkOrder } from "./working-order-open.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    const base = await provisionBillVenue(db, { printReceipts: true });
    const dishes = { Soup: "6.00", Hake: "15.00", "Tasting menu": "120.00", "Salad bowl": "20.00" };
    const ids = new Map<string, string>();
    const offers = await inTx(base, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      for (const [name, unitPrice] of Object.entries(dishes)) {
        const product = await createProduct(tx, {
          categoryId: categoryId!,
          name,
          customerName: { es: `${name} (customer)` },
          kitchenName: name.toUpperCase(),
          pricingUnit: "each",
          unitPrice,
        });
        ids.set(name, product.id);
      }
      await tx.update(taxpayer).set({ taxpayerDomicile: "2 Main Street, Madrid" });
      return offerProducts(tx, { zone: "tables" });
    });
    const offerFor = (name: string) =>
      ids.has(name) ? offers.offerFor(ids.get(name)!) : base.offerFor(name);
    venue = { ...base, offerFor };
  },
});

const OPENED = "2027-01-12";
const at = (instant: string) => vi.setSystemTime(new Date(instant));
const nextDay = () => at("2027-01-13T10:00:00.000Z");
beforeEach(() => at("2027-01-12T12:00:00.000Z"));
afterEach(() => vi.useRealTimers());

const steps = settledBillSteps(() => venue);
const { giveBack } = advanceBills(() => ({ venue }) as never);
const adminPin = () => ({ approver: { personId: venue.adminId, pin: "1234" } });

function expectOk(answer: { status: number; json: unknown }) {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

const refund = (billId: string, paymentId: string, amount: string) =>
  refundAsManager(venue, billId, paymentId, amount, { overpaid: true });

const keepAsTip = (billId: string, overpaid: string) =>
  send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId: randomUUID(),
    overpaid,
  });

/** Pays for the bill's second dish on a bill of its own. */
async function paySecondDishApart(billId: string, price: string) {
  const path = `/api/working-orders/${billId}/item-payments`;
  const body = await torteByReaderBody(venue, billId, price);
  expectOk(await send(venue.app, venue.cookie, "POST", path, body));
}

async function cancelDish(billId: string, lineNo: number) {
  const { db, app, cookie } = venue;
  const ask = { reasonId: await inTx(venue, (tx) => cancelReasonId(tx)), ...adminPin() };
  seedUnserved(venue, billId, lineNo);
  expectOk(await cancelItemHttp(db, app, cookie, billId, lineNo, undefined, ask));
}

interface PaidBill {
  billId: string;
  payments: string[];
}

/** A €21.00 bill printed, `amounts` paid towards it, and its €15.00 hake then paid for apart. */
async function hakePaidApart({
  method = "cash" as "cash" | "card",
  amounts = ["15.00"],
  tip = "0.00",
  fullInvoice = false,
} = {}): Promise<PaidBill> {
  const party = await seatedWith(venue, "Soup", "Hake");
  const billId = party.tabId;
  if (fullInvoice) await chooseFullInvoice(venue, billId);
  await fixture.printed(venue, party);
  const payments: string[] = [];
  for (const amount of amounts)
    payments.push(await takeContribution(venue, billId, amount, { method, tip }));
  await paySecondDishApart(billId, "15.00");
  return { billId, payments };
}

/** A bill of `dishes` with `paid` in cash, reopened and then changed. */
async function reopenedThen(
  dishes: string[],
  paid: string,
  change: (billId: string) => Promise<void>,
  print = true,
): Promise<PaidBill> {
  const party = await seatedWith(venue, ...dishes);
  const billId = party.tabId;
  if (print) await fixture.printed(venue, party);
  const payment = await takeContribution(venue, billId, paid);
  expectOk(await fixture.reopenInPlace(venue, billId));
  await change(billId);
  return { billId, payments: [payment] };
}

const discounted = (thenPrint = false) =>
  reopenedThen(["Octopus", "Croquettes"], "28.00", async (billId) => {
    expectOk(await steps.discountDish(billId, "Octopus", "9.50"));
    if (thenPrint) await steps.closeReopenedByPrint(billId);
  });
const everyDishCancelled = () =>
  reopenedThen(["Soup", "Hake"], "15.00", async (billId) => {
    await cancelDish(billId, 2);
    await cancelDish(billId, 1);
  });
const paidThenSoupCancelled = () =>
  reopenedThen(["Soup", "Hake"], "21.00", (billId) => cancelDish(billId, 1), false);

/** Issued while already overpaid, so never reopened. */
async function printedOverpaid(): Promise<PaidBill> {
  const party = await seatedWith(venue, "Soup", "Hake");
  const payment = await takeContribution(venue, party.tabId, "20.00");
  await cancelDish(party.tabId, 1);
  const { db, backend, clock, cfg, operatorId } = venue;
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  await printOrderForTest(deps, cfg, party.tabId, operatorId);
  expect(fixture.reopeningsOf(venue, party.tabId)).toEqual([]);
  return { billId: party.tabId, payments: [payment] };
}

async function advanceBesideACard(): Promise<PaidBill> {
  const party = await seatedWith(venue, "Tasting menu", "Salad bowl");
  const payment = await takeContribution(venue, party.tabId, "100.00", { method: "card" });
  await takeContribution(venue, party.tabId, "30.00", { method: "card", ownReceipt: true });
  await fixture.printed(venue, party);
  await paySecondDishApart(party.tabId, "20.00");
  return { billId: party.tabId, payments: [payment] };
}

async function counterOrder(paid = "28.00"): Promise<PaidBill> {
  const billId = randomUUID();
  const { db, backend, clock, cfg, operatorId } = venue;
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  await parkOrder(deps, cfg, {
    id: billId,
    lines: ["Octopus", "Croquettes"].map((name) => ({
      menuItemId: venue.offerFor(name),
      quantity: "1",
    })),
    zoneId: venue.zoneId,
    operatorId,
  });
  await issueOrderInvoice(deps, cfg, billId, operatorId);
  const edit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  await placeOrder(deps, cfg, billId, operatorId, edit);
  const payment = await takeContribution(venue, billId, paid);
  expectOk(await fixture.reopenInPlace(venue, billId));
  await cancelDish(billId, 2);
  return { billId, payments: [payment] };
}

const overpaidRows = parseTransactionsQuery(
  new URLSearchParams({ preset: "any", type: "overpaid" }),
);

/** Every overpaid bill and its amount, first with the settled bills {@link openExcess} picks out, then
 * with every reopened, settled bill that is due to be listed worked out in full. */
async function listedEitherWay(tx: Transaction, now: Date) {
  const clock = await readVenueClock(tx);
  const open = JSON.parse(await openExcess(tx, clock, now)) as { id: string }[];
  const dayStartedAt = businessDayBounds(clock, businessDayAt(clock, now)).startAt;
  const everyReopened = tx.all<{ id: string }>(sql`select distinct wo.id from bill_reopenings br
    join working_orders wo on wo.id = br.working_order_id
    left join parties p on p.id = wo.party_id
    where wo.status = 'settled'
      and (br.reopened_by_close = 1 or br.reopened_at < ${dayStartedAt}
        or wo.party_id is null or p.state = 'closed')`);
  return [open, [...open, ...everyReopened]].map((named) =>
    tx.all<{ bill: string; cents: number }>(
      sql`select * from (${overpaidRelation(JSON.stringify(named))}) where cents > 0 order by bill`,
    ),
  );
}

/** What Find a bill, the alert and Sales & takings each say of the bill now, and the till's own
 * figure for it. */
function shown(billId: string, day = OPENED) {
  return inTx(venue, async (tx) => {
    const now = new Date();
    const [listedNow, workedOutInFull] = await listedEitherWay(tx, now);
    expect(listedNow).toEqual(workedOutInFull);
    const found = (await readFindTransactions(tx, overpaidRows)).rows.filter(
      (row) => row.workingOrderId === billId && row.type === "overpaid",
    );
    const alert = (await overpaidBillAlertSource().read({ tx, now })).find(
      ({ code }) => code === "bill.overpaid",
    );
    const alerted = (alert?.params.billIds ?? []) as string[];
    const [{ orderNumber, partyId }] = venue.db.all<{ orderNumber: number; partyId: string }>(
      sql`select order_number as orderNumber, party_id as partyId from working_orders where id = ${billId}`,
    );
    const { overpaid } = await readBillBalance(tx, billId, { now });
    if (partyId !== null) {
      const bills = await readTillPartyBills(tx, venue, venue.cfg, () => {}, partyId);
      const row = bills.find((bill) => bill.workingOrderId === billId);
      expect(row?.wholeOverpaid ?? row?.overpaid ?? "0.00").toBe(overpaid);
    }
    const report = await overpaidReport(tx, await readVenueClock(tx), day);
    const listed = report.rows.filter((row) => row.orderNumber === orderNumber);
    return {
      findABill: found.map((row) => ({
        amount: row.amount,
        day: row.businessDay,
        closedAtDayClose: row.closedAtDayClose ?? false,
        issuedAtDayClose: row.issuedAtDayClose ?? false,
      })),
      alerts: alerted.filter((id) => id === billId).length,
      sales: listed.flatMap((row) => (row.keptBy === undefined ? [row.amount] : [])),
      keptAsTip: listed.flatMap((row) => (row.keptBy === undefined ? [] : [row.amount])),
      till: overpaid,
    };
  });
}
const nowhere = (till = "0.00", keptAsTip: string[] = []) => ({
  findABill: [],
  alerts: 0,
  sales: [],
  keptAsTip,
  till,
});
const everywhere = (
  amount: string,
  { day = OPENED, closedAtDayClose = false, issuedAtDayClose = false } = {},
) => ({
  findABill: [{ amount, day, closedAtDayClose, issuedAtDayClose }],
  alerts: 1,
  sales: [amount],
  keptAsTip: [],
  till: amount,
});

it.each<[string, () => Promise<PaidBill>, string, "refund" | "keep"]>([
  ["a dish paid for apart, after cash", () => hakePaidApart(), "9.00", "refund"],
  ["a dish paid for apart, after a card", () => hakePaidApart({ method: "card" }), "9.00", "keep"],
  ["a card with a tip", () => hakePaidApart({ method: "card", tip: "2.00" }), "9.00", "refund"],
  ["a full invoice", () => hakePaidApart({ fullInvoice: true }), "9.00", "keep"],
  ["a paid bill reopened, a dish cancelled", paidThenSoupCancelled, "6.00", "refund"],
  ["a discount after reopening", () => discounted(), "7.50", "keep"],
  ["a discount after reopening, printed again", () => discounted(true), "7.50", "refund"],
  ["a bill issued when already overpaid", printedOverpaid, "5.00", "refund"],
  ["every dish cancelled after paying", everyDishCancelled, "15.00", "refund"],
  ["a card beside an advance", advanceBesideACard, "10.00", "keep"],
  ["a Counter order, a dish cancelled", () => counterOrder(), "8.00", "keep"],
])(
  "lists what an open bill with its receipt was overpaid from the next business day until settled: %s",
  async (_name, make, over, settle) => {
    const { billId, payments } = await make();
    expect(await shown(billId)).toEqual(nowhere(over));
    // The venue's day turns at 05:00 in Madrid.
    at("2027-01-13T03:59:00.000Z");
    expect(await shown(billId)).toEqual(nowhere(over));
    at("2027-01-13T04:00:00.000Z");
    expect(await shown(billId)).toEqual(everywhere(over));
    nextDay();
    expectOk(
      settle === "keep" ? await keepAsTip(billId, over) : await refund(billId, payments[0]!, over),
    );
    if (settle === "keep") expectOk(await pressClose(venue, venue.cookie, billId));
    expect(await shown(billId)).toEqual(nowhere("0.00", settle === "keep" ? [over] : []));
  },
);

/** The card with no answer that is paying for a dish of this bill apart. */
function waitingCard(billId: string) {
  const [card] = venue.db.all<{ id: string; itemsBill: string; submissionId: string }>(sql`
    select bp.id, wo.id as itemsBill, bp.submission_id as submissionId from bill_payments bp
    join working_orders wo on wo.id = bp.working_order_id
    where wo.items_paid_from = ${billId} and bp.state = 'pending'`);
  return card!;
}

it.each([
  ["taken", { outcome: "captured" }, "received", everywhere("9.00")],
  ["not taken", { outcome: "failed", cancelledAtProvider: true }, "not_charged", nowhere()],
] as const)(
  "lists nothing while the card paying for its dish apart has no answer, then as the card was %s",
  async (_name, answer, outcome, after) => {
    venue.card.stallNextCollect();
    const { billId } = await hakePaidApart();
    nextDay();
    expect(await shown(billId)).toEqual(nowhere("9.00"));
    const { id } = waitingCard(billId);
    venue.card.scriptAbandonedAttempt(answer);
    const manager = await managementPayments(venue, new Date().toISOString());
    const resolved = await manager(`/management-api/payments/bill-payments/${id}/resolve`);
    expect(resolved).toMatchObject({ status: 200, json: { outcome } });
    expect(await shown(billId)).toEqual(after);
  },
);

it("lists a bill once staff count the card paying for its dish apart as paid", async () => {
  venue.card.stallNextCollect();
  const { billId } = await hakePaidApart();
  const { id, itemsBill, submissionId } = waitingCard(billId);
  // The test reader is neither provider whose waiting card staff may count as paid.
  await liftPaymentGuard(venue.db, () =>
    venue.db
      .update(payments)
      .set({ provider: "sumup", readerDispatchedAt: new Date().toISOString() })
      .where(eq(payments.billPaymentId, id)),
  );
  nextDay();
  expect(await shown(billId)).toEqual(nowhere("9.00"));
  const path = `/api/working-orders/${itemsBill}/payments/${submissionId}/count-paid`;
  const counted = await send(venue.app, venue.cookie, "POST", path);
  expect(counted).toMatchObject({ status: 200, json: { outcome: "count-paid" } });
  expect(waitingCard(billId)).toMatchObject({ id });
  expect(await shown(billId)).toEqual(everywhere("9.00"));
});

it("lists a bill opened exactly when the business day turns only from the next turn", async () => {
  const turn = "2027-01-13T04:00:00.000Z";
  at(turn);
  const { billId } = await hakePaidApart();
  expect(
    venue.db.all(sql`select trusted_opened_at as opened from working_orders where id = ${billId}`),
  ).toEqual([{ opened: turn }]);
  nextDay();
  expect(await shown(billId, "2027-01-13")).toEqual(nowhere("9.00"));
  at("2027-01-14T04:00:00.000Z");
  expect(await shown(billId, "2027-01-13")).toEqual(everywhere("9.00", { day: "2027-01-13" }));
});

it("dates a bill paid, reopened and overpaid on the next day by the day it was opened", async () => {
  const { tabId: billId } = await seatedWith(venue, "Soup", "Hake");
  nextDay();
  await takeContribution(venue, billId, "21.00");
  expectOk(await fixture.reopenInPlace(venue, billId));
  await cancelDish(billId, 1);
  expect(await shown(billId)).toEqual(everywhere("6.00"));
});

it("offers no more than the €9.00 extra across two payments, and lists what a part refund leaves", async () => {
  const { billId, payments } = await hakePaidApart({ amounts: ["10.00", "5.00"] });
  nextDay();
  expect(await shown(billId)).toEqual(everywhere("9.00"));
  const balance = await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));
  expect(balance.refundDestinations?.overpaid).toMatchObject([
    { method: "cash", paymentId: payments[0], maximum: "9.00" },
    { method: "outside_waitron", paymentId: payments[0], maximum: "9.00" },
  ]);
  expectOk(await refund(billId, payments[1]!, "4.00"));
  expect(await shown(billId)).toEqual(everywhere("5.00"));
  expectOk(await refund(billId, payments[0]!, "5.00"));
  expect(await shown(billId)).toEqual(nowhere());
});

it("keeps listing the whole extra while its card refund is still waiting", async () => {
  const { billId, payments } = await hakePaidApart({ method: "card" });
  nextDay();
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  const asked = await refund(billId, payments[0]!, "9.00");
  expect(asked.json).toMatchObject({ refund: { state: "pending" } });
  expect(await shown(billId)).toEqual(everywhere("9.00"));
});

it("lists an extra that lies only in an advance until it is refunded, and refuses a stale amount", async () => {
  const party = await seatedWith(venue, "Soup", "Hake");
  const billId = party.tabId;
  const advance = await takeContribution(venue, billId, "15.00", { ownReceipt: true });
  await fixture.printed(venue, party);
  expectOk(await fixture.reopenInPlace(venue, billId));
  await cancelDish(billId, 2);
  nextDay();
  expect(await shown(billId)).toEqual(everywhere("9.00"));

  expect(await keepAsTip(billId, "9.01")).toMatchObject({
    status: 409,
    json: { code: "bill.overpaid_changed" },
  });
  expect(await shown(billId)).toEqual(everywhere("9.00"));
  expectOk(await refund(billId, advance, "9.00"));
  expect(await shown(billId)).toEqual(nowhere());
});

it.each(["refunded", "kept as a tip"])(
  "lists an extra that lies partly in an advance after goodwill, the cash's part %s",
  async (cashPart) => {
    const { tabId: billId } = await seatedWith(venue, "Tasting menu", "Salad bowl");
    const advance = await takeContribution(venue, billId, "100.00", { ownReceipt: true });
    const cash = await takeContribution(venue, billId, "40.00");
    await giveBack((await fixture.invoiceOf(venue, billId)).id, "30.00");
    expectOk(await fixture.reopenInPlace(venue, billId));
    expectOk(await steps.discountDish(billId, "Tasting menu", "20.00"));
    nextDay();
    expect(await shown(billId)).toEqual(everywhere("20.00"));

    expect(await keepAsTip(billId, "20.01")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed" },
    });
    expectOk(await refund(billId, advance, "10.00"));
    expect(await shown(billId)).toEqual(everywhere("10.00"));
    expectOk(
      cashPart === "refunded"
        ? await refund(billId, cash, "10.00")
        : await keepAsTip(billId, "10.00"),
    );
    if (cashPart === "kept as a tip") expectOk(await pressClose(venue, venue.cookie, billId));
    expect(await shown(billId)).toEqual(nowhere("0.00", cashPart === "refunded" ? [] : ["10.00"]));
  },
);

it("says the day close issued the receipt, and not that it closed the bill, for a bill overpaid only on the next day", async () => {
  const { tabId: billId } = await seatedWith(venue, "Soup", "Hake");
  await storeCash(venue, billId, "21.00");
  expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
  nextDay();
  expect(await shown(billId)).toEqual(nowhere());
  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expectOk(await steps.discountDish(billId, "Hake", "9.00"));
  expect(await shown(billId)).toEqual(everywhere("9.00", { issuedAtDayClose: true }));
});

it("lists money the day close set aside once, before and after the bill is reopened", async () => {
  const { tabId: billId } = await seatedWith(venue, "Soup", "Hake");
  await takeContribution(venue, billId, "20.00");
  await cancelDish(billId, 1);
  expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
  expect(await shown(billId)).toEqual(
    everywhere("5.00", { closedAtDayClose: true, issuedAtDayClose: true }),
  );
  const balance = await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));
  const { history } = await inTx(venue, (tx) => guestHistory(tx, balance, {}));
  expect(history.payments).toMatchObject([{ applied: "15.00", held: "5.00" }]);
  nextDay();
  expect(await shown(billId)).toEqual(
    everywhere("5.00", { closedAtDayClose: true, issuedAtDayClose: true }),
  );
  const listedAt = () =>
    inTx(venue, async (tx) =>
      (await readFindTransactions(tx, overpaidRows)).rows.flatMap((row) =>
        row.workingOrderId === billId ? [row.issuedAt] : [],
      ),
    );
  // The last moment of the business day it was opened on.
  const dayEnd = ["2027-01-13T03:59:59.999Z"];
  expect(await listedAt()).toEqual(dayEnd);
  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expect(await shown(billId)).toEqual(everywhere("5.00", { issuedAtDayClose: true }));
  expect(await listedAt()).toEqual(dayEnd);
  await steps.closeReopenedByPrint(billId);
  expect(venue.db.all(sql`select status from working_orders where id = ${billId}`)).toEqual([
    { status: "settled" },
  ]);
  expect(await shown(billId)).toEqual(everywhere("5.00", { issuedAtDayClose: true }));
});

it("says the day close closed a bill it issued no receipt for", async () => {
  const { tabId: billId } = await seatedWith(venue, "Soup");
  await takeContribution(venue, billId, "5.00");
  await cancelDish(billId, 1);
  await closeBillOnNextDay(venue, billId);
  nextDay();
  expect(await shown(billId)).toEqual(everywhere("5.00", { closedAtDayClose: true }));
  const balance = await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));
  const { history } = await inTx(venue, (tx) => guestHistory(tx, balance, {}));
  expect(history.payments).toMatchObject([{ applied: "0.00", held: "5.00" }]);
});

it("says the day close closed a printed bill it reopened itself, until staff reopen it", async () => {
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const party = await seatedWith(venue, "Soup");
  const { tabId: billId } = party;
  await addDish(venue, party, venue.offerFor("Hake"), "hold");
  expectOk(await fixture.printBill(venue, party, billId, true));
  await storeCash(venue, billId, "10.00");
  await dayCloses();

  expect(closes(billId)).toEqual({ how: ["day_close"], filed: 1 });
  expect(await shown(billId)).toEqual(everywhere("4.00", { closedAtDayClose: true }));

  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  await steps.closeReopenedByPrint(billId);
  expect(await shown(billId)).toEqual(everywhere("4.00"));
});

/** Those of `billIds` Find a bill's Overpaid list has for `dates`, in its order. */
function listedFor(dates: Record<string, string>, ...billIds: string[]) {
  const query = parseTransactionsQuery(new URLSearchParams({ type: "overpaid", ...dates }));
  return inTx(venue, async (tx) =>
    (await readFindTransactions(tx, query)).rows.flatMap(({ workingOrderId, type, businessDay }) =>
      billIds.includes(workingOrderId!) ? [{ workingOrderId, type, businessDay }] : [],
    ),
  );
}
const custom = (from: string, to = from) => ({ preset: "custom", from, to });

it("finds overpaid bills by the business day each row shows, newest first", async () => {
  const { tabId: closed } = await seatedWith(venue, "Soup", "Hake");
  await takeContribution(venue, closed, "20.00");
  await cancelDish(closed, 1);
  // 03:00 in Madrid, two hours before the venue's day turns.
  at("2027-01-13T02:00:00.000Z");
  const { billId: open } = await hakePaidApart();
  // Sets the closed bill's extra aside at 04:59:59.999 on the 13th.
  expect((await closeBillOnNextDay(venue, closed)).outcome.kind).toBe("issued");
  nextDay();
  const both = [open, closed].map((workingOrderId) => ({
    workingOrderId,
    type: "overpaid",
    businessDay: OPENED,
  }));
  const listed = (dates: Record<string, string>) => listedFor(dates, closed, open);

  expect(await listed({ preset: "any" })).toEqual(both);
  expect(await listed(custom("2027-01-12"))).toEqual(both);
  expect(await listed(custom("2027-01-11", "2027-01-12"))).toEqual(both);
  expect(await listed(custom("2027-01-12", "2027-01-13"))).toEqual(both);
  expect(await listed(custom("2027-01-11"))).toEqual([]);
  expect(await listed(custom("2027-01-13"))).toEqual([]);
  expect(await listed({ preset: "yesterday" })).toEqual(both);
  expect(await listed({ preset: "last-7-days" })).toEqual(both);
  expect(await listed({ preset: "today" })).toEqual([]);
  expect(await listed({ preset: "business-day" })).toEqual([]);
});

it("dates a kept tip by the business day its bill was opened, and finds it by that day", async () => {
  at("2027-01-13T02:00:00.000Z");
  const { billId } = await hakePaidApart();
  nextDay();
  expect(await shown(billId)).toEqual(everywhere("9.00"));
  expectOk(await keepAsTip(billId, "9.00"));
  expectOk(await pressClose(venue, venue.cookie, billId));
  const tip = [{ workingOrderId: billId, type: "tip", businessDay: OPENED }];
  expect(await listedFor({ preset: "any" }, billId)).toEqual(tip);
  expect(await listedFor(custom("2027-01-12"), billId)).toEqual(tip);
  expect(await listedFor({ preset: "yesterday" }, billId)).toEqual(tip);
  expect(await listedFor(custom("2027-01-13"), billId)).toEqual([]);
  expect(await listedFor({ preset: "today" }, billId)).toEqual([]);
});

const forgetOpening = (billId: string) =>
  venue.db.run(sql`update working_orders set trusted_opened_at = null where id = ${billId}`);

it("dates a kept tip by the day its bill was closed when it was opened before the time was confirmed", async () => {
  const waiting = venue.appWith({ clock: venue.clock, clockUnconfirmed: () => true });
  const party = await seatedWith({ ...venue, app: waiting }, "Soup", "Hake");
  const billId = party.tabId;
  expect(
    venue.db.all(sql`select trusted_opened_at as opened from working_orders where id = ${billId}`),
  ).toEqual([{ opened: null }]);
  await fixture.printed(venue, party);
  await takeContribution(venue, billId, "15.00");
  await paySecondDishApart(billId, "15.00");
  nextDay();
  expectOk(await keepAsTip(billId, "9.00"));
  expectOk(await pressClose(venue, venue.cookie, billId));
  const tip = [{ workingOrderId: billId, type: "tip", businessDay: OPENED }];
  expect(await listedFor({ preset: "any" }, billId)).toEqual(tip);
  expect(await listedFor(custom(OPENED), billId)).toEqual(tip);
  expect(await listedFor(custom("2027-01-13"), billId)).toEqual([]);
});

it("dates an undecided bill opened before the time was confirmed by the day it was closed", async () => {
  const { tabId: billId } = await steps.settledCardBill();
  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expectOk(await steps.discountDish(billId, "Octopus", "9.50"));
  forgetOpening(billId);
  await steps.closeReopenedByPrint(billId);
  nextDay();
  const undecided = [{ workingOrderId: billId, type: "overpaid", businessDay: OPENED }];
  expect(await listedFor({ preset: "any" }, billId)).toEqual(undecided);
  expect(await listedFor(custom(OPENED), billId)).toEqual(undecided);
  expect(await listedFor(custom("2027-01-13"), billId)).toEqual([]);
});

it("dates an open bill holding a guest's money by when it was held, while its opening is unconfirmed", async () => {
  const { tabId: billId } = await seatedWith(venue, "Soup", "Hake");
  const paymentId = await takeContribution(venue, billId, "20.00");
  await cancelDish(billId, 1);
  forgetOpening(billId);
  await inTx(venue, (tx) =>
    tx.insert(serviceCommands).values({
      scopeKind: "bill",
      scopeId: billId,
      submissionId: `guest-unavailable:${paymentId}`,
      kind: "guest-unavailable",
      fingerprint: paymentId,
      createdAt: new Date().toISOString(),
      result: { value: { kept: [], unavailable: [], held: "9.00" } },
    }),
  );
  nextDay();
  const undecided = [{ workingOrderId: billId, type: "overpaid", businessDay: OPENED }];
  expect(await listedFor({ preset: "any" }, billId)).toEqual(undecided);
  expect(await listedFor(custom(OPENED), billId)).toEqual(undecided);
});

it("lists kept tips and undecided bills by when each was opened, not when its tip was kept", async () => {
  const { billId: older } = await hakePaidApart();
  const { billId: undecided } = await (at("2027-01-12T13:00:00.000Z"), hakePaidApart());
  const { billId: newer } = await (at("2027-01-12T14:00:00.000Z"), hakePaidApart());
  nextDay();
  for (const billId of [newer, older]) {
    expectOk(await keepAsTip(billId, "9.00"));
    expectOk(await pressClose(venue, venue.cookie, billId));
    at("2027-01-13T11:00:00.000Z");
  }
  const listed = await listedFor({ preset: "any" }, older, undecided, newer);
  expect(listed.map(({ workingOrderId }) => workingOrderId)).toEqual([newer, undecided, older]);
});

it("loses and repeats no kept tip across pages when many bills were opened at one moment", async () => {
  const { billId } = await hakePaidApart();
  expectOk(await keepAsTip(billId, "9.00"));
  expectOk(await pressClose(venue, venue.cookie, billId));
  const opened = ["2026-11-20T12:00:00.000Z", "2026-11-20T13:00:00.000Z"];
  const made = await inTx(venue, async (tx) => {
    const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const [payment] = await tx
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, billId));
    const [tip] = await tx
      .select()
      .from(billKeptTips)
      .where(eq(billKeptTips.billPaymentId, payment!.id));
    const ids: string[][] = [[], []];
    for (let i = 0; i < 104; i++) {
      const [id, billPaymentId] = [randomUUID(), randomUUID()];
      ids[i % 2]!.push(id);
      await tx.insert(workingOrders).values({
        ...order!,
        id,
        orderNumber: 800_000 + i,
        billNumber: null,
        partyId: null,
        trustedOpenedAt: opened[i % 2]!,
      });
      await tx
        .insert(billPayments)
        .values({ ...payment!, id: billPaymentId, workingOrderId: id, submissionId: randomUUID() });
      const keptAt = new Date(Date.parse("2026-11-21T12:00:00.000Z") - i * 1000).toISOString();
      await tx.insert(billKeptTips).values({ ...tip!, id: randomUUID(), billPaymentId, keptAt });
    }
    return ids;
  });
  const day = { type: "overpaid", ...custom("2026-11-20") };
  const pages = await inTx(venue, async (tx) => {
    const ids: (string | null)[] = [];
    for (const page of ["0", "1", "2"]) {
      const query = parseTransactionsQuery(new URLSearchParams({ ...day, page }));
      ids.push(...(await readFindTransactions(tx, query)).rows.map((row) => row.workingOrderId));
    }
    return ids;
  });
  expect(pages).toHaveLength(104);
  expect(new Set(pages.slice(0, 52))).toEqual(new Set(made[1]));
  expect(new Set(pages.slice(52))).toEqual(new Set(made[0]));
});

it.each<[string, string[]]>([
  ["unpaid", []],
  ["part paid", ["15.00"]],
  ["paid exactly", ["21.00"]],
])("never lists a printed bill %s", async (_name, amounts) => {
  const party = await seatedWith(venue, "Soup", "Hake");
  await fixture.printed(venue, party);
  for (const amount of amounts) await takeContribution(venue, party.tabId, amount);
  nextDay();
  expect(await shown(party.tabId)).toEqual(nowhere());
});

it("never lists a goodwill refund on a bill then reopened", async () => {
  const { tabId: billId, cardId } = await steps.settledCardBill();
  const { id: saleId } = await fixture.invoiceOf(venue, billId);
  await giveBack(saleId, "10.00", (await steps.tenderOf(cardId)).id);
  nextDay();
  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expect(await shown(billId)).toEqual(nowhere());
});

it("hides a printed bill copied by a restore while it is marked as a copy", async () => {
  const { billId } = await hakePaidApart();
  nextDay();
  expect(await shown(billId)).toEqual(everywhere("9.00"));
  venue.db.run(sql`update working_orders set before_restore = 1 where id = ${billId}`);
  expect(await shown(billId)).toEqual(nowhere("9.00"));
});

const { dishMovedBetweenPaidBills } = dayCloseReopenedSteps(() => ({ venue }) as never);

/** The day close of the 12th, an hour into the 13th; moves the clock there. */
async function dayCloses() {
  at("2027-01-13T05:00:00.000Z");
  expect(await newDayCloseJob(venue, { at: new Date() }).pass()).toBeNull();
}

/** How each of the bill's reopenings closed, and how many corrections were filed. */
const closes = (billId: string) => ({
  how: venue.db
    .all<{ how: string | null }>(
      sql`select closed_how as how from bill_reopenings where working_order_id = ${billId}`,
    )
    .map(({ how }) => how),
  filed: venue.db.all(sql`select c.id from sales c join sales s on s.id = c.corrects_sale_id
    where s.working_order_id = ${billId}`).length,
});

/** A paid €30.00 card bill, reopened with €9.50 off. */
async function paidThenCheaper(): Promise<PaidBill> {
  const { tabId: billId, cardId } = await steps.settledCardBill();
  await steps.reopenedWithDiscount(billId);
  return { billId, payments: [cardId] };
}

async function finishedThenCheaper(): Promise<PaidBill> {
  const bill = await steps.settledCardBill();
  expectOk(await fixture.serve(venue, bill, bill.tabId));
  await fixture.finishTable(venue, bill);
  await steps.reopenedWithDiscount(bill.tabId);
  return { billId: bill.tabId, payments: [bill.cardId] };
}

async function paidThenEmptied(): Promise<PaidBill> {
  const { tabId: billId, cardId } = await steps.settledCardBill();
  expectOk(await fixture.reopenInPlace(venue, billId));
  await cancelDish(billId, 2);
  await cancelDish(billId, 1);
  return { billId, payments: [cardId] };
}

async function fullInvoiceThenCheaper(): Promise<PaidBill> {
  const { tabId: billId } = await seatedWith(venue, "Soup", "Hake");
  await chooseFullInvoice(venue, billId);
  const payment = await takeContribution(venue, billId, "21.00");
  expectOk(await fixture.reopenInPlace(venue, billId));
  expectOk(await steps.discountDish(billId, "Hake", "5.00"));
  return { billId, payments: [payment] };
}

/** €20.00 paid with its own receipt and €6.00 with the bill's, and €4.00 then taken off. */
async function besideAnAdvanceThenCheaper(): Promise<PaidBill> {
  const { tabId: billId } = await seatedWith(venue, "Salad bowl", "Soup");
  await takeContribution(venue, billId, "20.00", { ownReceipt: true });
  const payment = await takeContribution(venue, billId, "6.00");
  expectOk(await fixture.reopenInPlace(venue, billId));
  expectOk(await steps.discountDish(billId, "Salad bowl", "4.00"));
  return { billId, payments: [payment] };
}

/** €10.00 given back as goodwill on a €30.00 bill, and €9.50 then taken off. */
async function goodwillThenCheaper(): Promise<PaidBill> {
  const { tabId: billId, cardId } = await steps.settledCardBill();
  const { id: saleId } = await fixture.invoiceOf(venue, billId);
  await giveBack(saleId, "10.00", (await steps.tenderOf(cardId)).id);
  await steps.reopenedWithDiscount(billId);
  return { billId, payments: [cardId] };
}

async function dishMovedToAnotherPaidBill(): Promise<PaidBill> {
  const { from, paymentId } = await dishMovedBetweenPaidBills();
  return { billId: from, payments: [paymentId] };
}

it.each<[string, () => Promise<PaidBill>, string, "refund" | "keep", string?]>([
  ["a dish made cheaper", paidThenCheaper, "9.50", "refund"],
  ["a dish made cheaper in a finished table", finishedThenCheaper, "9.50", "keep"],
  ["a paid Counter order", () => counterOrder("30.00"), "10.00", "keep"],
  ["every dish cancelled", paidThenEmptied, "30.00", "refund"],
  ["a full invoice made cheaper", fullInvoiceThenCheaper, "5.00", "refund"],
  ["cheaper, part of it paid in advance", besideAnAdvanceThenCheaper, "4.00", "keep"],
  ["closed on the way to another", dishMovedToAnotherPaidBill, "10.00", "refund", "split"],
])(
  "lists what a paid bill the day close closed was overpaid until settled: %s",
  async (_name, make, over, settle, how = "day_close") => {
    // Leaves out of the day close what earlier tests left reopened.
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    const { billId, payments } = await make();
    await dayCloses();
    expect(closes(billId)).toEqual({ how: [how], filed: 1 });

    expect(await shown(billId)).toEqual(everywhere(over));

    expectOk(
      settle === "keep" ? await keepAsTip(billId, over) : await refund(billId, payments[0]!, over),
    );
    expect(await shown(billId)).toEqual(nowhere("0.00", settle === "keep" ? [over] : []));
    expect(closes(billId)).toEqual({ how: [how], filed: 1 });
  },
);

/** €20.00 paid with its own receipt and €6.00 with the bill's, and the bill then cut to €12.00. */
async function belowItsAdvance(): Promise<PaidBill> {
  const { tabId: billId } = await seatedWith(venue, "Salad bowl", "Soup");
  const advance = await takeContribution(venue, billId, "20.00", { ownReceipt: true });
  const cash = await takeContribution(venue, billId, "6.00");
  expectOk(await fixture.reopenInPlace(venue, billId));
  expectOk(await steps.discountDish(billId, "Salad bowl", "14.00"));
  return { billId, payments: [advance, cash] };
}

it("lists what an advance holds over its bill, with cash held beside it, and drops it once refunded", async () => {
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const { billId, payments } = await belowItsAdvance();
  const [advance, cash] = payments;
  await dayCloses();
  expect(closes(billId)).toEqual({ how: ["day_close"], filed: 1 });

  expect(await shown(billId)).toEqual(everywhere("14.00"));

  expectOk(await refund(billId, cash!, "6.00"));
  expect(await shown(billId)).toEqual(everywhere("8.00"));

  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expectOk(await refund(billId, advance!, "8.00"));
  expectOk(await pressClose(venue, venue.cookie, billId));
  expect(venue.db.all(sql`select status from working_orders where id = ${billId}`)).toEqual([
    { status: "settled" },
  ]);
  expect(await shown(billId)).toEqual(nowhere());
});

it("lists an advance on a bill the day close closed with no dish left", async () => {
  const { tabId: billId } = await seatedWith(venue, "Salad bowl", "Soup");
  await takeContribution(venue, billId, "20.00", { ownReceipt: true });
  const { tabId: other } = await seatedWith(venue, "Soup");
  // The till refuses to leave a bill below its advance.
  venue.db
    .run(sql`update working_order_lines set working_order_id = ${other}, line_no = line_no + 100
    where working_order_id = ${billId}`);
  expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("closed_empty");
  nextDay();

  expect(await shown(billId)).toEqual(everywhere("20.00", { closedAtDayClose: true }));
});

it("never lists the advance of a bill credited whole", async () => {
  const { tabId: billId } = await seatedWith(venue, "Salad bowl", "Soup");
  await takeContribution(venue, billId, "20.00", { ownReceipt: true });
  await takeContribution(venue, billId, "6.00");
  const { id } = await fixture.invoiceOf(venue, billId);
  await inTx(venue, async (tx) => {
    const { deviceId, adminId: personId, backend, clock, cfg } = venue;
    const { id: sessionId } = await loginWithPin(tx, { deviceId, personId, pin: "1234" });
    const receipt = { id: brandSaleId(id), total: 600 };
    const ask = { reason: "other", personId, askedAt: cfg.origin } as const;
    await creditToZero(tx, { backend, clock }, cfg, receipt, { sessionId }, ask);
  });
  nextDay();
  expect(await shown(billId)).toMatchObject({ findABill: [], alerts: 0, sales: [] });
});

it("lists a booking excess kept as a tip only as a tip", async () => {
  const { billId, advanceSaleId } = await bookedParty(
    { venue, offerFor: () => venue.offerFor("Soup") },
    "Set dinner",
    { quantity: "1" },
  );
  expectOk(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/booking-payments`, {
      submissionId: randomUUID(),
      advanceSaleId,
    }),
  );
  expectOk(await keepAsTip(billId, "994.00"));
  expectOk(await pressClose(venue, venue.cookie, billId));
  nextDay();
  expect(await shown(billId)).toEqual(nowhere("0.00", ["994.00"]));
});

it("never lists an advance its bill takes off whole", async () => {
  const { tabId: billId } = await seatedWith(venue, "Salad bowl", "Soup");
  await takeContribution(venue, billId, "20.00", { ownReceipt: true });
  await takeContribution(venue, billId, "6.00");
  nextDay();
  expect(await shown(billId)).toEqual(nowhere());
});

it.each(["refund", "keep"])(
  "lists what a paid bill closed with Print was overpaid from the next business day until a %s settles it",
  async (settle) => {
    const { billId, payments } = await paidThenCheaper();
    await steps.closeReopenedByPrint(billId);
    expect(await shown(billId)).toEqual(nowhere("9.50"));
    at("2027-01-13T03:59:00.000Z");
    expect(await shown(billId)).toEqual(nowhere("9.50"));
    at("2027-01-13T04:00:00.000Z");
    expect(await shown(billId)).toEqual(everywhere("9.50"));
    nextDay();
    expectOk(await refund(billId, payments[0]!, "4.00"));
    expect(await shown(billId)).toEqual(everywhere("5.50"));
    expectOk(
      settle === "keep"
        ? await keepAsTip(billId, "5.50")
        : await refund(billId, payments[0]!, "5.50"),
    );
    expect(await shown(billId)).toEqual(nowhere("0.00", settle === "keep" ? ["5.50"] : []));
  },
);

it("lists a paid bill reopened and closed at its open table on a later day only from the day after that", async () => {
  const { tabId: billId } = await steps.settledCardBill();
  nextDay();
  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expectOk(await steps.discountDish(billId, "Octopus", "9.50"));
  await steps.closeReopenedByPrint(billId);
  expect(await shown(billId)).toEqual(nowhere("9.50"));
  at("2027-01-14T04:00:00.000Z");
  expect(await shown(billId)).toEqual(everywhere("9.50"));
});

it("lists at once a paid bill made cheaper on a later day, when it was already reopened on an earlier one", async () => {
  const { tabId: billId } = await steps.settledCardBill();
  expectOk(await fixture.reopenInPlace(venue, billId));
  await steps.closeReopenedByPrint(billId);
  nextDay();
  expect(await shown(billId)).toEqual(nowhere());
  expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
  expectOk(await steps.discountDish(billId, "Octopus", "9.50"));
  await steps.closeReopenedByPrint(billId);
  expect(await shown(billId)).toEqual(everywhere("9.50"));
});

it("lists what a dish made cheaper left over beside goodwill given back earlier", async () => {
  const { billId, payments } = await goodwillThenCheaper();
  await steps.closeReopenedByPrint(billId);
  nextDay();
  const over = (await shown(billId)).till;
  expect(over).toBe("9.50");
  expect(await shown(billId)).toEqual(everywhere(over));
  expectOk(await refund(billId, payments[0]!, over));
  expect(await shown(billId)).toEqual(nowhere());
});

it("works out in full only a settled reopened bill holding more than it was invoiced", async () => {
  const named = (now: Date) =>
    inTx(venue, async (tx) => {
      const open = await openExcess(tx, await readVenueClock(tx), now);
      return (JSON.parse(open) as { id: string }[]).map(({ id }) => id);
    });
  const { tabId: exact } = await steps.settledCardBill();
  expectOk(await fixture.reopenInPlace(venue, exact));
  await steps.closeReopenedByPrint(exact);
  const { billId: over, payments } = await paidThenCheaper();
  await steps.closeReopenedByPrint(over);
  nextDay();

  expect(await named(new Date())).toContain(over);
  expect(await named(new Date())).not.toContain(exact);

  expectOk(await refund(over, payments[0]!, "9.50"));
  expect(await named(new Date())).not.toContain(over);
});

it("never lists a paid bill reopened and closed exactly paid", async () => {
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const { tabId: byDayClose } = await steps.settledCardBill();
  const { tabId: byHand } = await steps.settledCardBill();
  for (const billId of [byDayClose, byHand]) expectOk(await fixture.reopenInPlace(venue, billId));
  await steps.closeReopenedByPrint(byHand);
  await dayCloses();
  for (const billId of [byDayClose, byHand]) {
    expect(closes(billId).how).not.toContain(null);
    expect(await shown(billId)).toEqual(nowhere());
  }
});

/** The time the alert gives `billIds`, with every other test's bills left out of it. */
const alertSince = (billIds: string[]) =>
  withTransactionUndone(venue.db, async (tx) => {
    tx.run(sql`drop trigger working_orders_enforce_transition`);
    tx.run(sql`update working_orders set before_restore = 1 where id not in ${billIds}`);
    const alerts = await overpaidBillAlertSource().read({ tx, now: new Date() });
    const alert = alerts.find(({ code }) => code === "bill.overpaid");
    expect(alert?.params.billIds).toEqual(expect.arrayContaining(billIds));
    expect(alert?.params.count).toBe(billIds.length);
    return alert!.since;
  });

it.each([
  ["at its open table", paidThenCheaper, "printed"],
  ["by the day close, off its table", finishedThenCheaper, "day_close"],
  ["by the day close, on the way to another", dishMovedToAnotherPaidBill, "split"],
])("dates the alert of a bill closed %s by the end of its day", async (_name, make, how) => {
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const { billId } = await make();
  if (how === "printed") {
    await steps.closeReopenedByPrint(billId);
    nextDay();
  } else await dayCloses();
  expect(closes(billId).how).toEqual([how]);
  expect(await alertSince([billId])).toBe("2027-01-13T04:00:00.000Z");
});

/** A paid €30.00 bill off its table, reopened the same day or the next, and closed while €10.00 overpaid. */
describe.each(["finished table", "Counter"])("an overpaid %s bill closed by hand", (place) => {
  const openRow = async (billId: string) => {
    const read = await send(venue.app, venue.cookie, "GET", "/api/transactions?type=open");
    const { rows } = read.json as unknown as { rows: { bill?: { workingOrderId: string } }[] };
    return rows.filter((row) => row.bill?.workingOrderId === billId).length;
  };
  async function closedOverpaid(later: boolean): Promise<PaidBill> {
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    let bill: PaidBill;
    if (place === "Counter") {
      const { db, backend, clock, cfg, operatorId } = venue;
      const deps = { db, backend, clock, admission: testTradingAdmission() };
      const billId = randomUUID();
      const lines = ["Octopus", "Croquettes"].map((name) => ({
        menuItemId: venue.offerFor(name),
        quantity: "1",
      }));
      await parkOrder(deps, cfg, { id: billId, lines, zoneId: venue.zoneId, operatorId });
      await issueOrderInvoice(deps, cfg, billId, operatorId);
      await placeOrder(
        deps,
        cfg,
        billId,
        operatorId,
        await inTx(venue, (tx) => readBillEditState(tx, billId)),
      );
      bill = {
        billId,
        payments: [await takeContribution(venue, billId, "30.00", { method: "card" })],
      };
      await inTx(venue, (tx) => handOverOrder(tx, cfg, billId));
    } else {
      const party = await steps.settledCardBill();
      expectOk(await fixture.serve(venue, party, party.tabId));
      await fixture.finishTable(venue, party);
      bill = { billId: party.tabId, payments: [party.cardId] };
    }
    if (later) nextDay();
    expectOk(await fixture.reopenInPlace(venue, bill.billId, later ? adminPin() : undefined));
    expectOk(await steps.discountDish(bill.billId, "Octopus", "10.00"));
    expect(await openRow(bill.billId)).toBe(1);
    await steps.closeReopenedByPrint(bill.billId);
    expect(await openRow(bill.billId)).toBe(0);
    return bill;
  }
  const dayAfter = () => at("2027-01-14T05:00:00.000Z");

  it.each([true, false])(
    "is listed at once, reopened on a later day %s, and filed once",
    async (later) => {
      const { billId } = await closedOverpaid(later);
      expect(await shown(billId)).toEqual(everywhere("10.00"));
      dayAfter();
      expect(await newDayCloseJob(venue, { at: new Date() }).pass()).toBeNull();
      expect(await shown(billId)).toEqual(everywhere("10.00"));
      expect(closes(billId)).toEqual({ how: ["printed"], filed: 1 });
    },
  );

  it.each([
    [false, "2027-01-12T12:00:00.000Z", "2027-01-12T12:00:00.000Z"],
    [true, "2027-01-13T10:00:00.000Z", "2027-01-13T04:00:00.000Z"],
  ])(
    "dates its alert by when it was closed on every later day, never by a time still to come, reopened on a later day %s",
    async (later, closed, besideAtTable) => {
      const { billId } = await closedOverpaid(later);
      expect(await alertSince([billId])).toBe(closed);
      const putBack = new Date(Date.parse(closed) - 3_600_000).toISOString();
      at(putBack);
      expect(await alertSince([billId])).toBe(putBack);
      dayAfter();
      expect(await newDayCloseJob(venue, { at: new Date() }).pass()).toBeNull();
      expect(await alertSince([billId])).toBe(closed);

      at("2027-01-12T13:00:00.000Z");
      const { billId: atTable } = await paidThenCheaper();
      await steps.closeReopenedByPrint(atTable);
      dayAfter();
      expect(await alertSince([billId, atTable])).toBe(besideAtTable);
      expectOk(await fixture.reopenInPlace(venue, billId, adminPin()));
      expect(await alertSince([billId, atTable])).toBe("2027-01-13T04:00:00.000Z");
    },
  );

  it.each([
    ["refund", false],
    ["refund", true],
    ["keep", false],
    ["keep", true],
  ] as const)(
    "settles by %s, after the next day close %s, filing nothing",
    async (settle, wait) => {
      const { billId, payments } = await closedOverpaid(true);
      if (wait) dayAfter();
      if (wait) expect(await newDayCloseJob(venue, { at: new Date() }).pass()).toBeNull();
      expectOk(
        settle === "keep"
          ? await keepAsTip(billId, "10.00")
          : await refund(billId, payments[0]!, "10.00"),
      );
      expect(await shown(billId)).toEqual(nowhere("0.00", settle === "keep" ? ["10.00"] : []));
      expect(closes(billId)).toEqual({ how: ["printed"], filed: 1 });
    },
  );
});

it("never lists a finished table's bill reopened and closed exactly paid", async () => {
  const party = await steps.settledCardBill();
  expectOk(await fixture.serve(venue, party, party.tabId));
  await fixture.finishTable(venue, party);
  expectOk(await fixture.reopenInPlace(venue, party.tabId));
  await steps.closeReopenedByPrint(party.tabId);
  expect(await shown(party.tabId)).toEqual(nowhere());
});

/** A €20.00 bill at a finished table, €10.00 of it a booking's payment and €10.00 in cash. */
async function finishedBooking() {
  const { billId, advanceSaleId } = await bookedParty(
    { venue, offerFor: () => venue.offerFor("Salad bowl") },
    "Set dinner",
    { quantity: "1", amount: "10.00" },
  );
  const path = `/api/working-orders/${billId}/booking-payments`;
  const body = { submissionId: randomUUID(), advanceSaleId };
  expectOk(await send(venue.app, venue.cookie, "POST", path, body));
  const cash = await takeContribution(venue, billId, "10.00");
  const { partyId } = venue.db.get<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  )!;
  const party = { partyId, tabId: billId } as Parameters<typeof fixture.serve>[1];
  expectOk(await fixture.serve(venue, party, billId));
  await fixture.finishTable(venue, party);
  const { id: advance } = venue.db.get<{ id: string }>(
    sql`select bill_payment_id as id from bill_advances where advance_sale_id = ${advanceSaleId}`,
  )!;
  return { billId, cash, advance };
}

it.each(["refund", "keep"])(
  "closes a finished table's bill once a booking's part of the extra is refunded, lists the rest at once, and a %s settles it",
  async (settle) => {
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    const { billId, advance, cash } = await finishedBooking();
    expectOk(await fixture.reopenInPlace(venue, billId));
    expectOk(await steps.discountDish(billId, "Salad bowl", "14.00"));
    expect(await fixture.printReopened(venue, billId)).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid" },
    });
    expect(closes(billId)).toEqual({ how: [null], filed: 0 });

    const outside = { overpaid: true, outside: true } as const;
    expectOk(await refundAsManager(venue, billId, advance, "4.00", outside));
    await steps.closeReopenedByPrint(billId);
    expect(await shown(billId)).toEqual(everywhere("10.00"));
    const records = () => venue.db.get(sql`select count(*) as n from verifactu_records`);
    const before = records();
    expectOk(
      settle === "keep" ? await keepAsTip(billId, "10.00") : await refund(billId, cash, "10.00"),
    );
    const settled = nowhere("0.00", settle === "keep" ? ["10.00"] : []);
    expect(await shown(billId)).toEqual(settled);
    await dayCloses();
    expect(closes(billId)).toEqual({ how: ["printed"], filed: 1 });
    expect(records()).toEqual(before);
    expect(await shown(billId)).toEqual(settled);
  },
);
