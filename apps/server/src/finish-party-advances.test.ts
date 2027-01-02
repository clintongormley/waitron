import { pressClose } from "./testing/exactly-paid-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { IssuanceRefusal } from "@waitron/core";
import {
  advanceOutcomes,
  drawerEntries,
  incidents,
  lineServiceCancellations,
  printJobs,
  tenders,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { addDay, AppError, decimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readOrderDetail } from "./orders-detail.js";
import { tenderRefundBySubmission } from "./settled-bill-payable.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { startOnlinePayment } from "./online-payment.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  refundAsManager,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import {
  adminTillCookie,
  makeFullInvoice,
  markDelivered,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { reopenedAdvanceSteps } from "./testing/reopened-advance-steps.js";
import { scanTable } from "./testing/guest-scan.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import {
  cancelItemHttp,
  cancelItemsRequest,
  cancelReasonId,
  compWholeBill,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { sentHow } from "./testing/receipt-printing-till.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { dishesOf, reopenInPlace, revisionOf, serve } from "./testing/split-after-print-fixture.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
import { tillWithout } from "./testing/till-without.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { priceForIssuance } from "./working-order-invoice.js";
import "./errors.js";

vi.mock("./working-order-invoice.js", { spy: true });

// Finish table over dishes never served, when the bill's payments on account come to more than
// what is left of it.

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const steps = settledBillSteps(venue);
const bills = advanceBills(() => advanceVenue);

const CROQUETTES = "Ham croquettes";
const PAELLA = "House paella";
const BREAD = "Bread basket";
const DISHES = [CROQUETTES, PAELLA, BREAD];

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
const partyOf = async (billId: string) =>
  (await venue().db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!.partyId!;
const tableOf = (partyId: string) =>
  venue().db.get<{ state: string }>(sql`select state from parties where id = ${partyId}`)!.state;

/** "own reader 26.70" is a card reader's payment on account, with its own receipt. */
async function pay(billId: string, pays: readonly string[]) {
  for (const one of pays) {
    const [amount, by, own] = one.split(" ").reverse();
    if (by === "phone") {
      await payByPhone(billId, amount!);
      continue;
    }
    const card = { method: "card", entry: by === "keyed" ? "manual" : by, tendered: undefined };
    ok(
      await bills.cash(billId, amount!, { ...(by !== "cash" && card), ownReceipt: own === "own" }),
    );
  }
}

/** Pays all `amount` still owed from a guest's phone, as the table's own page does. */
async function payByPhone(billId: string, amount: string) {
  const { tableId } = venue().db.get<{ tableId: string }>(sql`
    select table_id as tableId from party_tables where party_id = ${await partyOf(billId)}`)!;
  const { ring, pass } = await scanTable(venue().db, tableId);
  const { db, backend, clock, cfg } = venue();
  await setPhonePaymentForTest(db, true, ring);
  const paid = { state: "paid", checkoutId: randomUUID(), externalRef: randomUUID() } as const;
  const request = {
    workingOrderId: billId,
    submissionId: randomUUID(),
    applied: decimal(amount),
    tip: decimal("0.00"),
    receiptEmail: "guest@example.org",
    visit: { ring, pass, language: "en" },
  };
  expect(
    await startOnlinePayment(
      {
        db,
        backend,
        clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      cfg,
      request,
      {
        provider: "sumup",
        initiate: async () => paid,
        lookup: async () => paid,
        cancel: async () => "unresolved",
      },
      "https://example.org",
    ),
  ).toEqual({ state: "paid" });
}

/** A €28.90 table of the three dishes, paid, all served but `unserved`. */
async function paidTable(pays: readonly string[], unserved: readonly string[] = [CROQUETTES]) {
  const billId = await bills.seated(...DISHES);
  await pay(billId, pays);
  expect(await statusOf(venue(), billId)).toBe("settled");
  const partyId = await partyOf(billId);
  const served = DISHES.filter((name) => !unserved.includes(name));
  if (served.length) ok(await serve(venue(), { partyId }, billId, ...served));
  return { billId, partyId };
}

async function takeOff(billId: string, advanceSaleId: string) {
  const path = `/api/working-orders/${billId}/booking-payments`;
  const ask = { submissionId: randomUUID(), advanceSaleId };
  ok(await send(venue().app, venue().cookie, "POST", path, ask));
}

/** `count` of `dish`, the first `served` of them served, paid with a booking's `booked` and then
 * `pays` after its first. */
async function bookedTable(
  dish: string,
  count: string,
  booked: string,
  pays: readonly string[],
  served: number,
) {
  const at = { ...advanceVenue, offerFor: () => advanceVenue.offerFor(dish) };
  const opts = { quantity: count, amount: booked };
  const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", opts);
  await takeOff(billId, advanceSaleId);
  await pay(billId, pays.slice(1));
  expect(await statusOf(venue(), billId)).toBe("settled");
  const partyId = await partyOf(billId);
  const lines = (await dishesOf(venue(), billId)).slice(0, served);
  ok(
    await send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue(), partyId),
      items: lines.map((line) => ({ lineId: line.id, quantity: "1.000" })),
    }),
  );
  return { billId, partyId };
}

const finishWith = (partyId: string, body: Record<string, unknown>) =>
  send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/finish`, body);

/** Finish as the till sends it, ticking a refund for each of `billIds`' dishes `unserved` names. */
async function finishBody(
  partyId: string,
  billIds: readonly string[],
  unserved: (dish: { name: string; index: number }) => boolean,
) {
  const cancellations = [];
  for (const billId of billIds) {
    const dishes = await dishesOf(venue(), billId);
    for (const dish of dishes.filter(({ name }, index) => unserved({ name, index }))) {
      const path = `/api/parties/${partyId}/lines/${dish.id}/cancellation?finish=true`;
      const { json } = await send(venue().app, venue().cookie, "GET", path);
      cancellations.push({
        lineId: dish.id,
        quantity: "1.000",
        expectedBillRevision: json.billRevision,
        expectedContext: json.context,
        preparationStarted: false,
        removeCharge: true,
        reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.houseVoid)),
      });
    }
  }
  return {
    submissionId: randomUUID(),
    expectedPartyRevision: revisionOf(venue(), partyId),
    expectedEdits: await inTx(venue(), (tx) =>
      Promise.all([...billIds].sort().map((id) => readBillEditState(tx, id))),
    ),
    cancellations,
    approver: { personId: venue().adminId, pin: "1234" },
  };
}

const finish = async (partyId: string, billIds: readonly string[], unserved: readonly string[]) =>
  finishWith(partyId, await finishBody(partyId, billIds, ({ name }) => unserved.includes(name)));

const refund = (
  billId: string,
  paymentId: string,
  amount: string,
  more: Parameters<typeof steps.refund>[3] = {},
) => steps.refund(billId, paymentId, amount, { overpaid: true, ...more });

/** Each way offered to give the excess back, as "cash: 7.80 of own cash 26.70". */
async function offersOn(billId: string, pays: readonly string[]) {
  const { payments, refundDestinations } = await balanceOf(billId);
  const offers = new Map<string, { paymentId: string; amount: string; from: string }[]>();
  for (const { method, paymentId, shares, maximum } of refundDestinations?.overpaid ?? []) {
    const parts = (shares ?? [{ paymentId: paymentId!, amount: maximum }]).map((part) => ({
      ...part,
      from: pays[payments.findIndex(({ id }) => id === part.paymentId)]!,
    }));
    const said = parts.map(({ amount, from }) => `${amount} of ${from}`);
    offers.set(`${method}: ${said.join(" + ")}`, parts);
  }
  return offers;
}
const waysOn = async (billId: string, pays: readonly string[]) => [
  ...(await offersOn(billId, pays)).keys(),
];

/** One Refund press on `offer`, as the till sends it: one refund per payment. */
async function press(
  billId: string,
  pays: readonly string[],
  offer: string,
  more?: Parameters<typeof steps.refund>[3],
) {
  expect(await waysOn(billId, pays)).toContain(offer);
  const inCash = offer.startsWith("cash");
  for (const { paymentId, amount, from } of (await offersOn(billId, pays)).get(offer)!)
    ok(
      await refund(billId, paymentId, amount, {
        ...(inCash && !/cash|booking/.test(from) && { cashInstead: true }),
        ...(!inCash && from.includes("keyed") && { manualConfirmed: true }),
        ...more,
      }),
    );
}

/** Moves the reopened bill's dishes from the one at `from` on to a new bill. */
async function moveDishes(billId: string, partyId: string, from: number) {
  return send(venue().app, venue().cookie, "POST", `/api/bills/${billId}/move-dishes`, {
    lineIds: (await dishesOf(venue(), billId)).slice(from).map(({ id }) => id),
    toBillId: null,
    expectedPartyRevision: revisionOf(venue(), partyId),
    expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, billId))],
  });
}

/** Gives `amount` of a dish back in cash from the closed bill. */
async function dishBack(billId: string, name: string, amount: string) {
  const saleId = await bills.restId(billId);
  const { lines } = await bills.viewOf(saleId);
  const ask = { purpose: "dishes", lineIds: [lines[DISHES.indexOf(name)]!.id] };
  ok(await bills.press(saleId, await bills.pressBody(saleId, amount, "cash", ask)));
}

/** The bill is settled, its payments hold `kept` cents and its documents declare as much. */
async function closedHolding(billId: string, kept: number, declared = kept) {
  expect(await statusOf(venue(), billId)).toBe("settled");
  expect(bills.keptAndDeclared(billId)).toEqual({ kept, declared });
  expect(await bills.integrityIssues()).toEqual([]);
}

/** What the bill's own receipt and each payment on account's were corrected to or by. */
async function corrections(billId: string) {
  const filed = await bills.backOutFiled(
    await bills.restId(billId),
    await bills.advancesOf(billId),
  );
  return [filed.table, ...filed.advances].map((rows) =>
    rows.map(({ kind, total }) => `${kind} ${total}`).join(),
  );
}

describe("Finish with a dish never served", () => {
  const day = dayCloseReopenedSteps(() => advanceVenue);
  it.each(["manual close", "day close"])(
    "keeps the cash refund when filing is refused and corrects once at %s",
    async (how) => {
      const { billId, partyId } = await paidTable(["cash 28.90"]);
      const filed = fiscalRecordCount(venue());
      ok(await finish(partyId, [billId], [CROQUETTES]));
      const [payment] = (await balanceOf(billId)).payments;
      const submissionId = randomUUID();
      const giveBack = () => refund(billId, payment!.id, "7.80", { submissionId });
      const record = vi.spyOn(venue().backend, "recordCorrection").mockRejectedValueOnce(
        new IssuanceRefusal(new AppError("fiscal.fingerprint_mismatch", {}), {
          origin: venue().cfg.origin,
          detectedAt: new Date(),
        }),
      );
      try {
        ok(await giveBack());
        expect(await pressClose(venue(), venue().cookie, billId)).toMatchObject({
          status: 409,
          json: { code: "fiscal.fingerprint_mismatch" },
        });
        expect(record).toHaveBeenCalledOnce();
      } finally {
        record.mockRestore();
      }
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2890 });
      expect(await statusOf(venue(), billId)).toBe("open");
      expect(fiscalRecordCount(venue())).toBe(filed);

      const listed = await send(
        venue().app,
        venue().cookie,
        "GET",
        `/api/parties/${partyId}/bills`,
      );
      ok(listed);
      expect(listed.json).toMatchObject([
        { workingOrderId: billId, reopened: true, outstanding: "0.00", total: "21.10" },
      ]);

      if (how === "manual close") await steps.closeReopenedByPrint(billId);
      else expect(await newDayCloseJob(venue(), await day.nextDayClose()).pass()).toBeNull();
      const corrected = await day.correctionsOf(billId);
      expect(corrected).toMatchObject([{ total: -780, leaves: 2110 }]);
      ok(await giveBack());
      await closedHolding(billId, 2110);
      expect(await day.correctionsOf(billId)).toEqual(corrected);
    },
  );

  it("corrects at day close without paying out, then refunds without another correction", async () => {
    const pays = ["cash 28.90"];
    const { billId, partyId } = await paidTable(pays);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    expect(await newDayCloseJob(venue(), await day.nextDayClose()).pass()).toBeNull();
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2890, declared: 2110 });
    const corrected = await day.correctionsOf(billId);
    expect(corrected).toMatchObject([{ total: -780, leaves: 2110 }]);
    await press(billId, pays, "cash: 7.80 of cash 28.90");
    await closedHolding(billId, 2110);
    expect(await day.correctionsOf(billId)).toEqual(corrected);
  });

  it("keeps the excess after a failed card refund on Order and corrects once on retry", async () => {
    const v = venue();
    const { billId } = await paidTable(["reader 28.90"]);
    const before = fiscalRecordCount(v);
    const calls = v.card.refundCalls.length;
    ok(
      await cancelItemHttp(v.db, v.app, v.cookie, billId, 1, undefined, {
        reasonId: await inTx(v, cancelReasonId),
      }),
    );
    const [payment] = (await balanceOf(billId)).payments;
    v.card.scriptNextRefund({ made: "failed", answer: "made" });
    expect(await refund(billId, payment!.id, "7.80")).toMatchObject({
      status: 200,
      json: { refund: { state: "failed" } },
    });
    expect(await balanceOf(billId)).toMatchObject({ status: "open", overpaid: "7.80" });
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2890, declared: 2890 });
    expect(fiscalRecordCount(v)).toBe(before);

    v.card.scriptNextRefund({ made: "completed", answer: "made" });
    const submissionId = randomUUID();
    const retry = () => refund(billId, payment!.id, "7.80", { submissionId });
    ok(await retry());
    ok(await retry());
    expect(v.card.refundCalls).toHaveLength(calls + 2);
    ok(await pressClose(venue(), venue().cookie, billId));
    await closedHolding(billId, 2110);
    expect(await corrections(billId)).toEqual(["R5 S 21.10"]);
  });

  it("waits for clock confirmation after the reader refunds the dish, then files without paying twice", async () => {
    const { billId, partyId } = await paidTable(["reader 28.90"]);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    const [payment] = (await balanceOf(billId)).payments;
    const { card, backend } = venue();
    const before = card.refundCalls.length;
    const filed = fiscalRecordCount(venue());
    let confirmed = false;
    const holds = () => !confirmed && card.refundCalls.length > before;
    const app = venue().appWith({
      backend: gateSeatOnStartClock(backend, holds),
      clockUnconfirmed: holds,
    });
    const submissionId = randomUUID();
    card.scriptNextRefund({ made: "completed", answer: "made" });
    const giveBack = () => refund(billId, payment!.id, "7.80", { submissionId, app });
    expect(await giveBack()).toMatchObject({ status: 200, json: { refund: { state: "pending" } } });
    expect(card.refundCalls).toHaveLength(before + 1);
    expect(await statusOf(venue(), billId)).toBe("open");
    expect(fiscalRecordCount(venue())).toBe(filed);

    confirmed = true;
    expect(await giveBack()).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" } },
    });
    expect(card.refundCalls).toHaveLength(before + 1);
    ok(await pressClose(venue(), venue().cookie, billId));
    await closedHolding(billId, 2110);
    expect(await day.correctionsOf(billId)).toMatchObject([{ total: -780, leaves: 2110 }]);
  });

  // Several presses are split by "; ". `filed` names the bill's own receipt first.
  it.each`
    pays                                           | unserved        | back                                                             | kept    | filed
    ${"own cash 26.70, cash 2.20"}                 | ${[CROQUETTES]} | ${"cash: 7.80 of own cash 26.70"}                                | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own keyed 26.70, cash 2.20"}                | ${[CROQUETTES]} | ${"card: 7.80 of own keyed 26.70"}                               | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own keyed 26.70, cash 2.20"}                | ${[CROQUETTES]} | ${"cash: 7.80 of own keyed 26.70"}                               | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own reader 26.70, reader 2.20"}             | ${[CROQUETTES]} | ${"card: 7.80 of own reader 26.70"}                              | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own cash 14.45, cash 14.45"}                | ${[PAELLA]}     | ${"cash: 14.45 of cash 14.45 + 4.45 of own cash 14.45"}          | ${1000} | ${["R5 I -14.45", "R5 S 10.00"]}
    ${"own reader 14.45, reader 14.45"}            | ${[PAELLA]}     | ${"card: 14.45 of reader 14.45; card: 4.45 of own reader 14.45"} | ${1000} | ${["R5 I -14.45", "R5 S 10.00"]}
    ${"own cash 10.00, own cash 10.00, cash 8.90"} | ${[PAELLA]}     | ${"cash: 8.90 of cash 8.90 + 10.00 of own cash 10.00"}           | ${1000} | ${["R5 I -8.90", "", "R5 I -10.00"]}
    ${"own cash 28.00, cash 0.90"}                 | ${DISHES}       | ${"cash: 0.90 of cash 0.90 + 28.00 of own cash 28.00"}           | ${0}    | ${["R5 I -0.90", "R5 I -28.00"]}
    ${"own cash 26.70, phone 2.20"}                | ${DISHES}       | ${"cash: 2.20 of phone 2.20 + 26.70 of own cash 26.70"}          | ${0}    | ${["R5 I -2.20", "R5 I -26.70"]}
    ${"own cash 20.00, cash 8.90"}                 | ${[CROQUETTES]} | ${"cash: 7.80 of cash 8.90"}                                     | ${2110} | ${["R5 S 1.10", ""]}
  `("$pays, without $unserved, gives back $back", async (row) => {
    const { unserved, back, kept, filed } = row as Record<"unserved" | "filed", string[]> & {
      back: string;
      kept: number;
    };
    const pays = (row.pays as string).split(", ");
    const { billId, partyId } = await paidTable(pays, unserved);
    const overpaid = ((2890 - kept) / 100).toFixed(2);
    expect((await finish(partyId, [billId], unserved)).json).toEqual({
      state: "open",
      changedBillIds: [billId],
    });
    expect(tableOf(partyId)).toBe("open");
    expect(await balanceOf(billId)).toMatchObject({ status: "open", overpaid });

    const [first, ...more] = back.split("; ");
    await press(billId, pays, first!);
    for (const offer of more) {
      expect(await finish(partyId, [billId], [])).toMatchObject({
        json: { code: "party.bill_outstanding" },
      });
      await press(billId, pays, offer);
    }
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "0.00" });
    expect(bills.keptAndDeclared(billId)).toEqual({ kept, declared: kept });
    expect(await corrections(billId)).toEqual(filed);
    expect(tableOf(partyId)).toBe("open");
    expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    expect(tableOf(partyId)).toBe("closed");
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("refunds the cancelled dish and a later discount together, correcting the receipt once", async () => {
    const pays = ["cash 28.90"];
    const { billId, partyId } = await paidTable(pays);
    const filed = fiscalRecordCount(venue());
    expect((await finish(partyId, [billId], [CROQUETTES])).json).toEqual({
      state: "open",
      changedBillIds: [billId],
    });
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "7.80" });
    ok(await steps.billDiscount(billId, "3.00"));
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "10.80" });
    expect(fiscalRecordCount(venue())).toBe(filed);
    await press(billId, pays, "cash: 10.80 of cash 28.90");
    ok(await pressClose(venue(), venue().cookie, billId));
    await closedHolding(billId, 1810);
    expect(fiscalRecordCount(venue())).toBe(filed + 1);
  });

  it("keeps both bills open when one guest paid on account", async () => {
    const plain = await paidTable(["cash 28.90"]);
    const onAccount = await paidTable(["own cash 26.70", "cash 2.20"]);
    const { partyId } = plain;
    await inTx(venue(), (tx) =>
      combineParties(tx, venue().cfg, {
        from: onAccount.partyId,
        into: partyId,
        tables: "join",
        operatorId: venue().adminId,
      } as Parameters<typeof combineParties>[2]),
    );
    const billIds = [plain.billId, onAccount.billId];

    const body = await finishBody(partyId, billIds, ({ name }) => name === CROQUETTES);
    const filed = fiscalRecordCount(venue());
    const finished = await finishWith(partyId, body);
    ok(finished);
    expect.soft(finished.json).toEqual({ state: "open", changedBillIds: billIds });
    expect(await finishWith(partyId, body)).toEqual(finished);
    expect(await finishWith(partyId, { ...body, submissionId: randomUUID() })).toMatchObject({
      status: 409,
      json: { code: "party.out_of_date" },
    });
    for (const billId of billIds)
      expect.soft(await balanceOf(billId)).toMatchObject({ status: "open", overpaid: "7.80" });
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(tableOf(partyId)).toBe("open");

    await press(plain.billId, ["cash 28.90"], "cash: 7.80 of cash 28.90");
    await press(onAccount.billId, ["own cash 26.70", "cash 2.20"], "cash: 7.80 of own cash 26.70");
    for (const id of billIds) ok(await pressClose(venue(), venue().cookie, id));
    expect((await finish(partyId, billIds, [])).json).toEqual({ state: "closed" });
    for (const billId of billIds)
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2110 });
  });

  it("corrects a payment on account exactly when only a dish at another VAT rate comes off", async () => {
    const pays = ["own cash 15.00", "own cash 5.00", "cash 13.00"];
    const billId = await bills.seatedTakeaway("Bottle of wine", "Salad");
    await pay(billId, pays);
    const partyId = await partyOf(billId);
    ok(await serve(venue(), { partyId }, billId, "Salad"));
    ok(await finish(partyId, [billId], ["Bottle of wine"]));
    await press(billId, pays, "cash: 13.00 of cash 13.00 + 9.00 of own cash 15.00");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 1100, declared: 1100 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it.each([
    { missing: BREAD, served: "Bread roll", overpaid: "2.05", kept: 1855 },
    { missing: "Bread roll", served: BREAD, overpaid: "0.98", kept: 1962 },
  ])(
    "files nothing on an unchanged close after refunding $missing with 7% off the bill",
    async ({ missing, served, overpaid, kept }) => {
      const id = await bills.seated(PAELLA, BREAD, "Bread roll");
      const partyId = await partyOf(id);
      await compWholeBill(venue(), id, 700);
      const pays = ["cash 20.60"];
      await pay(id, pays);
      ok(await serve(venue(), { partyId }, id, PAELLA, served));
      expect(await finish(partyId, [id], [missing])).toMatchObject({
        json: { state: "open", changedBillIds: [id] },
      });
      await press(id, pays, `cash: ${overpaid} of cash 20.60`);
      ok(await pressClose(venue(), venue().cookie, id));
      expect(bills.keptAndDeclared(id)).toEqual({ kept, declared: kept });

      const filed = fiscalRecordCount(venue());
      ok(await reopenInPlace(venue(), id));
      await steps.closeReopenedByPrint(id);
      expect(fiscalRecordCount(venue())).toBe(filed);
      expect(bills.keptAndDeclared(id)).toEqual({ kept, declared: kept });
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it.each([
    { pays: ["own cash 0.50", "own cash 13.48", "cash 0.02"] },
    { pays: ["own cash 13.48", "own cash 0.50", "cash 0.02"] },
  ])("reopens and closes the bill again after $pays, filing only a change", async ({ pays }) => {
    const billId = await bills.seatedTakeaway("Wine", "Snack");
    await pay(billId, pays);
    const partyId = await partyOf(billId);
    ok(await serve(venue(), { partyId }, billId, "Snack"));
    ok(await finish(partyId, [billId], ["Wine"]));
    await press(billId, pays, "cash: 10.00 of own cash 13.48");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 400, declared: 400 });

    const filed = fiscalRecordCount(venue());
    ok(await reopenInPlace(venue(), billId));
    await steps.closeReopenedByPrint(billId);
    expect(fiscalRecordCount(venue())).toBe(filed);

    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, "Snack", "0.01"));
    await press(billId, pays, "cash: 0.01 of cash 0.02");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 399, declared: 399 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  // The limit is 8: three dish rows, the one taken off now at 0.00, and one payment, each twice.
  it.each([
    [8, "files", true],
    [9, "refuses", false],
  ] as const)("with base and VAT %i cents wrong, %s the close", async (cents, _does, files) => {
    const pays = ["own cash 26.70", "cash 2.20"];
    const { billId, partyId } = await paidTable(pays);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    const filed = fiscalRecordCount(venue());
    const real = await vi.importActual<{ priceForIssuance: typeof priceForIssuance }>(
      "./working-order-invoice.js",
    );
    const wrong = vi.mocked(priceForIssuance).mockImplementation(async (...asked) => {
      const invoice = await real.priceForIssuance(...asked);
      const [one, ...others] = invoice.priced.vatBreakdown;
      const by = (amount: string, more: number) => decimal((Number(amount) + more).toFixed(2));
      const moved = { ...one!, base: by(one!.base, cents / 100), tax: by(one!.tax, -cents / 100) };
      return { ...invoice, priced: { ...invoice.priced, vatBreakdown: [moved, ...others] } };
    });
    try {
      await press(billId, pays, "cash: 7.80 of own cash 26.70");
      expect(await statusOf(venue(), billId)).toBe("open");
      expect(fiscalRecordCount(venue())).toBe(filed);
      const closed = await pressClose(venue(), venue().cookie, billId);
      if (files) ok(closed);
      else {
        expect(closed.status).toBe(400);
        expect(closed.json).toMatchObject({ code: "sale.correction_breakdown_invalid" });
      }
    } finally {
      wrong.mockReset();
    }
    expect(fiscalRecordCount(venue()) > filed).toBe(files);
    expect(await statusOf(venue(), billId)).toBe(files ? "settled" : "open");
    const [advance] = await bills.advancesOf(billId);
    const alerts = venue().db.select().from(incidents).where(eq(incidents.saleId, advance!));
    expect((await alerts).map(({ code }) => code)).toEqual(
      files ? [] : ["invoice_correction.filing_refused"],
    );
    await bills.sweep();
    if (!files) {
      expect(await statusOf(venue(), billId)).toBe("open");
      ok(await pressClose(venue(), venue().cookie, billId));
    }
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2110 });
  });

  it("gives dishes back while only a payment on account is still charged", async () => {
    const pays = ["own cash 21.10", "cash 7.80"];
    const { billId, partyId } = await paidTable(pays, [BREAD]);
    await dishBack(billId, CROQUETTES, "7.80");
    expect((await finish(partyId, [billId], [BREAD])).json).toEqual({
      state: "open",
      changedBillIds: [billId],
    });
    expect((await balanceOf(billId)).overpaid).toBe("2.20");
    await press(billId, pays, "cash: 2.20 of own cash 21.10");
    ok(await pressClose(venue(), venue().cookie, billId));
    const filed = fiscalRecordCount(venue());
    ok(await reopenInPlace(venue(), billId));
    await steps.closeReopenedByPrint(billId);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 1890, declared: 1890 });
    expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("reopens a bill until its last payment on account is refunded too", async () => {
    const pays = ["own cash 7.80", "own cash 18.90", "cash 2.20"];
    const { billId } = await paidTable(pays, []);
    for (const [name, amount, from] of [
      [BREAD, "2.20", pays[2]],
      [PAELLA, "18.90", pays[1]],
      [CROQUETTES, "7.80", pays[0]],
    ] as const) {
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.discountDish(billId, name, amount));
      await press(billId, pays, `cash: ${amount} of ${from}`);
      ok(await pressClose(venue(), venue().cookie, billId));
      expect(await statusOf(venue(), billId)).toBe("settled");
    }
    expect(await reopenInPlace(venue(), billId)).toMatchObject({
      status: 409,
      json: { code: "bill.closed_at_zero" },
    });
  });

  it("leaves a booking's payment alone while the guests' own money covers the excess", async () => {
    const pays = ["booking", "own cash 30.00", "cash 20.00"];
    const { billId, partyId } = await bookedTable("Salad bowl", "5", "50.00", pays, 3);
    const finished = await finishWith(
      partyId,
      await finishBody(partyId, [billId], ({ index }) => index > 2),
    );
    expect(finished.json).toEqual({ state: "open", changedBillIds: [billId] });
    expect((await balanceOf(billId)).overpaid).toBe("40.00");
    await press(billId, pays, "cash: 20.00 of cash 20.00 + 20.00 of own cash 30.00");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 6000, declared: 6000 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  // The third's goodwill gives back all the bill's own receipt holds.
  describe.each`
    booked     | paid                          | goodwill   | served | worth      | over       | back
    ${"10.00"} | ${"own cash 5.00,cash 20.00"} | ${"18.00"} | ${4}   | ${"2.00"}  | ${"15.00"} | ${"2.00 of cash 20.00 + 5.00 of own cash 5.00 + 8.00 of booking"}
    ${"10.00"} | ${"own cash 5.00,cash 20.00"} | ${"20.00"} | ${5}   | ${"5.00"}  | ${"10.00"} | ${"5.00 of own cash 5.00 + 5.00 of booking"}
    ${"12.00"} | ${"own cash 8.00,cash 15.00"} | ${"15.00"} | ${5}   | ${"10.00"} | ${"10.00"} | ${"8.00 of own cash 8.00 + 2.00 of booking"}
  `(
    "a meal worth $worth, below the booking's $booked, after $goodwill of goodwill",
    ({ booked, paid, goodwill, served, worth, over, back: offer }: Record<string, string>) => {
      const pays = ["booking", ...paid!.split(",")];
      const kept = Number(worth) * 100;

      async function table() {
        const { billId, partyId } = await bookedTable("Small plate", "7", booked!, pays, +served!);
        await bills.giveBack(await bills.restId(billId), goodwill!);
        const before = bills.keptAndDeclared(billId);
        expect(before.declared).toBe(before.kept);
        const body = await finishBody(partyId, [billId], ({ index }) => index >= +served!);
        return { billId, partyId, before, body, filed: fiscalRecordCount(venue()) };
      }
      async function back(billId: string) {
        await press(billId, pays, `cash: ${offer}`);
        ok(await pressClose(venue(), venue().cookie, billId));
        await closedHolding(billId, kept);
      }

      it("gives the difference back after Finish, the guests' money before the booking's", async () => {
        const { billId, partyId, body } = await table();
        expect((await finishWith(partyId, body)).json).toEqual({
          state: "open",
          changedBillIds: [billId],
        });
        expect((await balanceOf(billId)).overpaid).toBe(over);
        await back(billId);
        const { payments } = await balanceOf(billId);
        // A refund that no correction was filed for is still counted in what is left, on its own
        // payment alone.
        for (const { applied, left, givenBack, refunds } of payments.slice(0, 2)) {
          const back = refunds.reduce((sum, { appliedAmount }) => sum + Number(appliedAmount), 0);
          expect(Number(applied) - Number(left) + Number(givenBack)).toBeCloseTo(back);
        }
        expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
      });

      it("still charges the dishes when asked, and gives the difference back once reopened", async () => {
        const { billId, partyId, before, body, filed } = await table();
        for (const dish of body.cancellations) dish.removeCharge = false;
        ok(await finishWith(partyId, body));
        expect(tableOf(partyId)).toBe("closed");
        expect(fiscalRecordCount(venue())).toBe(filed);
        expect(bills.keptAndDeclared(billId)).toEqual(before);

        ok(await reopenInPlace(venue(), billId));
        expect(await steps.billDiscount(billId, "35.00")).toMatchObject({
          status: 409,
          json: { code: "bill.dish_holds_goodwill" },
        });
        ok(await steps.billDiscount(billId, over!));
        await back(billId);
      });

      it("gives the difference back once the dishes are moved to a new bill", async () => {
        const { billId, partyId } = await table();
        ok(await reopenInPlace(venue(), billId));
        const moved = await moveDishes(billId, partyId, +served!);
        ok(moved);
        await back(billId);
        const newBillId = moved.json.billId as string;
        const owed = (7 - +served!) * 5;
        expect(await balanceOf(newBillId)).toMatchObject({
          status: "open",
          outstanding: owed.toFixed(2),
          payments: [],
        });
        await pay(newBillId, [`cash ${owed.toFixed(2)}`]);
        await closedHolding(newBillId, owed * 100);
        await closedHolding(billId, kept);
      });
    },
  );

  it("gives 7.80 back once when two tills ask together", async () => {
    const { billId, partyId } = await paidTable(["own cash 26.70", "cash 2.20"]);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    const [onAccount] = (await balanceOf(billId)).payments;
    const asked = await Promise.all([1, 2].map(() => refund(billId, onAccount!.id, "7.80")));
    expect(asked.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(asked.find(({ status }) => status === 409)!.json).toMatchObject({
      code: "bill.overpaid_changed",
      params: { workingOrderId: billId, overpaid: "0.00" },
    });
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2110 });
  });
});

describe("a refund of a booking's payment", () => {
  /** A table of `dishes` whose booking paid `amounts`, all but the first `laterPaidDaysAgo` days
   * ago, none of it on the bill yet. */
  async function booked(
    dishes: readonly string[],
    amounts: readonly string[],
    {
      laterPaidDaysAgo = 0,
      ...opts
    }: {
      invoice?: "full" | "ticket";
      dining?: "takeaway";
      laterPaidDaysAgo?: number;
      place?: string;
    } = {},
  ) {
    const { billId, bookingId, tableId, advanceSaleId } = await bookedParty(
      advanceVenue,
      "Set dinner",
      { dishes, amount: amounts[0]!, ...opts },
    );
    const advances = [advanceSaleId];
    const paid = { ...venue(), clock: clockAt(Date.now() - laterPaidDaysAgo * 86_400_000) };
    const booking = { bookingId, tableId, day: addDay(venueToday(), -laterPaidDaysAgo) };
    for (const amount of amounts.slice(1))
      advances.push(await issueBookingPayment({ venue: paid }, booking, { amount, ...opts }));
    return { billId, partyId: await partyOf(billId), advances };
  }

  it("keeps both ticked dishes charged after goodwill on a reopened bill", async () => {
    const v = venue();
    const id = await bills.seated("Burger", "Side");
    await steps.pay(id, "cash", "22.50");
    await bills.giveBack(await bills.restId(id), "2.00");
    ok(await reopenInPlace(v, id));
    const ids = (await dishesOf(v, id)).map(({ id }) => id);
    expect(ids).toHaveLength(2);
    const { path, body } = await cancelItemsRequest(v.db, id, ids, {
      outcome: "keep_charge",
      preparationStarted: false,
    });
    ok(await send(v.app, v.cookie, "POST", path, body));
    expect(bills.keptAndDeclared(id)).toEqual({ kept: 2050, declared: 2050 });
  });

  it.each([false, true])(
    "keeps an unstarted dish charged after a partial goodwill refund, reopened %s",
    async (reopened) => {
      const v = venue();
      const billId = await bills.seated("Side");
      await steps.pay(billId, "cash", "6.00");
      await bills.giveBack(await bills.restId(billId), "2.00");
      if (reopened) ok(await reopenInPlace(v, billId));
      const before = fiscalRecordCount(v);
      expect(await cancelItemHttp(v.db, v.app, v.cookie, billId, 1)).toMatchObject({
        status: 409,
        json: { code: "bill.dish_holds_goodwill" },
      });
      ok(
        await cancelItemHttp(v.db, v.app, v.cookie, billId, 1, undefined, {
          outcome: "keep_charge",
          preparationStarted: false,
        }),
      );
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 400, declared: 400 });
      expect(fiscalRecordCount(v)).toBe(before);
    },
  );

  it.each([
    { route: "Order", source: "none", cash: "22.50", filed: ["R5 S 16.50"] },
    {
      route: "Order while records need checking",
      source: "none",
      cash: "22.50",
      filed: ["R5 S 16.50"],
    },
    { route: "Order next day", source: "none", cash: "22.50", filed: ["R5 S 16.50"] },
    { route: "Order then day close", source: "none", cash: "22.50", filed: ["R5 S 16.50"] },
    { route: "Order then tip", source: "none", cash: "22.50", filed: ["R5 S 16.50"] },
    { route: "Order then goodwill", source: "none", cash: "22.50", filed: ["R5 S 16.50"] },
    { route: "Order then invoice", source: "none", cash: "22.50", filed: ["R5 S 16.50"] },
    { route: "Order", source: "guest", cash: "12.50", filed: ["R5 S 6.50", ""] },
    { route: "Order", source: "booking", cash: "12.50", filed: ["R5 S 6.50", ""] },
    { route: "Finish", source: "booking", cash: "12.50", filed: ["R5 S 6.50", ""] },
    { route: "Order", source: "booking", cash: "4.00", filed: ["R5 I -4.00", "R1 S 16.50"] },
  ])(
    "corrects the unserved Side once via $route ($source, cash $cash)",
    async ({ route, source, cash, filed }) => {
      const afterClose = route === "Order then day close";
      const nextDay = route === "Order next day";
      const today = venueToday();
      if (afterClose || nextDay) {
        const mealDay = addDay(today, afterClose ? -2 : -1);
        vi.setSystemTime(new Date(mealDay + "T12:00:00Z"));
        onTestFinished(() => void vi.useRealTimers());
      }
      const dishes = ["Burger", "Side"];
      const split = cash === "4.00";
      let billId: string;
      if (source === "booking") {
        const table = await booked(dishes, [split ? "18.50" : "10.00"]);
        billId = table.billId;
        await takeOff(billId, table.advances[0]!);
      } else {
        billId = await bills.seated(...dishes);
        if (source === "guest") await bills.advance(billId, "10.00");
      }
      const v = venue();
      const partyId = await partyOf(billId);
      ok(await serve(v, { partyId }, billId, "Burger"));
      const payment = await steps.pay(billId, "cash", cash);
      await closedHolding(billId, 2250);
      const sale = await bills.restId(billId);
      if (split) {
        // The receipt is the difference between the meal and the booking invoice, each rounded separately.
        expect(bills.recordBreakdown(sale)).toEqual([["10.00", "3.63", "0.37"]]);
        expect(bills.recordBreakdown((await bills.advancesOf(billId))[0]!)).toEqual([
          ["10.00", "16.82", "1.68"],
        ]);
      }
      const before = fiscalRecordCount(v);
      if (nextDay) vi.useRealTimers();
      if (route === "Finish") ok(await finish(partyId, [billId], ["Side"]));
      else
        ok(
          await cancelItemHttp(v.db, v.app, v.cookie, billId, 2, undefined, {
            reasonId: await inTx(v, cancelReasonId),
            ...(nextDay && { approver: { personId: v.adminId, pin: "1234" } }),
          }),
        );
      expect(await balanceOf(billId)).toMatchObject({
        status: "open",
        total: "16.50",
        overpaid: "6.00",
      });
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2250, declared: 2250 });
      expect(fiscalRecordCount(v)).toBe(before);
      if (afterClose) {
        const meal = venueToday();
        const day = dayCloseReopenedSteps(() => advanceVenue);
        const close = await day.nextDayClose();
        vi.useRealTimers();
        const printer = await useDepartmentPrinters(v);
        expect(await newDayCloseJob(v, close).pass()).toBeNull();
        expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2250, declared: 1650 });
        expect(await corrections(billId)).toEqual(filed);
        const [correction] = await bills.correctivesAgainst(sale);
        expect(filedInvoiceOf(v.db, correction!.id)).toMatchObject({
          issuedOn: spanishDay(addDay(meal, 1)),
          operationDate: spanishDay(meal),
        });
        expect(sentHow(v, correction!.id).prints).toEqual([printer.printsOn]);
      }
      const tip = route === "Order then tip";
      const submissionId = randomUUID();
      const giveBack = () =>
        refund(billId, payment, split || tip ? "4.00" : "6.00", { submissionId });
      if (route === "Order while records need checking") {
        const alerts = () =>
          v.db.all(sql`select id from incidents where code = 'chain.verification_failed'`).length;
        const previous = alerts();
        const check = vi.spyOn(v.backend, "checkIntegrity").mockResolvedValue({
          ok: false,
          checked: 1,
          issues: [{ code: "predecessor-hash-mismatch", params: {} }],
        });
        try {
          ok(await giveBack());
          ok(await pressClose(v, v.cookie, billId));
        } finally {
          check.mockRestore();
        }
        expect(alerts()).toBe(previous + 1);
      } else ok(await giveBack());
      if (split || tip) {
        expect(await balanceOf(billId)).toMatchObject({ status: "open", overpaid: "2.00" });
        expect(fiscalRecordCount(v)).toBe(before);
        if (tip) {
          const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
          ok(
            await send(v.app, v.cookie, "POST", keep, {
              submissionId: randomUUID(),
              overpaid: "2.00",
            }),
          );
          expect((await balanceOf(billId)).payments).toMatchObject([{ tip: "2.00" }]);
        } else {
          const [booking] = (await balanceOf(billId)).payments;
          ok(await refund(billId, booking!.id, "2.00"));
        }
      }
      if (!afterClose && route !== "Order while records need checking")
        ok(await pressClose(v, v.cookie, billId));
      await closedHolding(billId, 1650);
      ok(await giveBack());
      expect(await corrections(billId)).toEqual(filed);
      const [credit] = await bills.correctivesAgainst(sale);
      if (nextDay) {
        expect(filedInvoiceOf(v.db, credit!.id)).toMatchObject({
          issuedOn: spanishDay(today),
          operationDate: spanishDay(addDay(today, -1)),
        });
      }
      expect((await bills.filedAs(credit!.id)).names).toEqual([await bills.numberOf(sale)]);
      expect(bills.recordBreakdown(credit!.id)).toEqual([
        [
          "10.00",
          ...(split
            ? ["-3.63", "-0.37"]
            : source === "none"
              ? ["15.00", "1.50"]
              : ["5.91", "0.59"]),
        ],
      ]);
      const checkRefund = async (id: string, amount: number) => {
        expect(
          v.db.all(sql`select tender_id, state, applied_amount from refunds where sale_id = ${id}`),
        ).toEqual([
          { tender_id: await bills.tenderOf(id), state: "completed", applied_amount: amount },
        ]);
      };
      await checkRefund(sale, split || tip ? 400 : 600);
      if (route === "Order then goodwill") {
        await bills.giveBack(sale, "6.00");
        await closedHolding(billId, 1050);
      }
      if (route === "Order then invoice") {
        const admin = await inTx(v, (tx) => adminTillCookie(tx, v, true));
        const { creditSaleId, invoiceSaleId } = await makeFullInvoice(v.app, admin, sale);
        expect((await bills.filedAs(creditSaleId)).total).toBe("-16.50");
        expect((await bills.filedAs(invoiceSaleId)).total).toBe("16.50");
        const { filedByRate } = reopenedAdvanceSteps(() => advanceVenue);
        expect(filedByRate(billId)).toEqual({ "10.00": 1650 });
        expect(bills.keptAndDeclared(billId).kept).toBe(1650);
        expect(await bills.integrityIssues()).toEqual([]);
      }
      if (split) {
        const [advance] = await bills.advancesOf(billId);
        await checkRefund(advance!, 200);
        expect(await correctiveBreakdowns(advance!)).toEqual([[["10.00", "15.00", "1.50"]]]);
      }
    },
  );

  it("corrects the full invoice once when the receipt was converted before Order cancelled Side", async () => {
    const v = venue();
    const billId = await bills.seated("Burger", "Side");
    ok(await serve(v, { partyId: await partyOf(billId) }, billId, "Burger"));
    const payment = await steps.pay(billId, "cash", "22.50");
    const receipt = await bills.restId(billId);
    const admin = await inTx(v, (tx) => adminTillCookie(tx, v, true));
    const { invoiceSaleId } = await makeFullInvoice(v.app, admin, receipt);
    const before = fiscalRecordCount(v);
    ok(
      await cancelItemHttp(v.db, v.app, v.cookie, billId, 2, undefined, {
        reasonId: await inTx(v, cancelReasonId),
      }),
    );
    expect(fiscalRecordCount(v)).toBe(before);
    ok(await refund(billId, payment, "6.00"));
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(fiscalRecordCount(v)).toBe(before + 1);
    expect((await bills.backOutFiled(invoiceSaleId, [])).table).toEqual([
      { kind: "R1 S", total: "16.50", names: [await bills.numberOf(invoiceSaleId)] },
    ]);
    expect(await statusOf(v, billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId).kept).toBe(1650);
    const { filedByRate } = reopenedAdvanceSteps(() => advanceVenue);
    expect(filedByRate(billId)).toEqual({ "10.00": 1650 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("refuses Pay and Left without paying for the refunded Side, even after an unchanged reopen", async () => {
    const v = venue();
    const billId = await bills.seated("Burger", "Side");
    const partyId = await partyOf(billId);
    ok(await serve(v, { partyId }, billId, "Burger"));
    const payment = await steps.pay(billId, "cash", "22.50");
    ok(
      await cancelItemHttp(v.db, v.app, v.cookie, billId, 2, undefined, {
        reasonId: await inTx(v, cancelReasonId),
      }),
    );
    ok(await refund(billId, payment, "6.00"));
    ok(await pressClose(venue(), venue().cookie, billId));
    const filed = fiscalRecordCount(v);
    for (const reopen of [false, true]) {
      if (reopen) {
        ok(await reopenInPlace(v, billId));
        await steps.closeReopenedByPrint(billId);
      }
      await expect(steps.pay(billId, "cash", "6.00")).rejects.toThrow(
        '"code":"working_order.not_open"',
      );
      expect(await steps.leaveUnpaid(partyId, billId)).toMatchObject({
        status: 409,
        json: { code: "unpaid_departure.nothing_outstanding" },
      });
      expect(await steps.departuresOf(billId)).toEqual([]);
      await closedHolding(billId, 1650);
      expect(fiscalRecordCount(v)).toBe(filed);
    }
  });

  it("corrects two separate Side refunds without changing the wine's VAT", async () => {
    const v = venue();
    const billId = await bills.seatedTakeaway("Wine", "Side", "Side");
    ok(await serve(v, { partyId: await partyOf(billId) }, billId, "Wine"));
    const payment = await steps.pay(billId, "cash", "22.00");
    const sale = await bills.restId(billId);
    const wine = ["21.00", "8.26", "1.74"];
    expect(bills.recordBreakdown(sale)).toEqual([["10.00", "10.90", "1.10"], wine]);
    for (const [line, kept] of [
      [3, 1600],
      [2, 1000],
    ] as const) {
      ok(
        await cancelItemHttp(v.db, v.app, v.cookie, billId, line, undefined, {
          reasonId: await inTx(v, cancelReasonId),
        }),
      );
      expect(await balanceOf(billId)).toMatchObject({ overpaid: "6.00" });
      ok(await refund(billId, payment, "6.00"));
      ok(await pressClose(venue(), venue().cookie, billId));
      await closedHolding(billId, kept);
    }
    expect(await correctiveBreakdowns(sale)).toEqual([[["10.00", "5.45", "0.55"], wine], [wine]]);
  });

  it.each(["cash", "outside_waitron"])(
    "lists a prepaid table without an excess and lets Finish keep the payment as a tip, paid by %s",
    async (by) => {
      const place = by === "cash" ? (await inTx(venue(), readRefundDrawers))[0]!.id : by;
      const { billId, partyId, advances } = await booked([], ["10.00"], { place });
      await takeOff(billId, advances[0]!);
      const filed = fiscalRecordCount(venue());
      const listed = await send(
        venue().app,
        venue().cookie,
        "GET",
        `/api/parties/${partyId}/bills`,
      );
      ok(listed);
      expect(listed.json).toMatchObject([
        { workingOrderId: billId, total: "0.00", outstanding: "0.00", holdsMoney: true },
      ]);
      expect
        .soft(listed.json)
        .not.toContainEqual(expect.objectContaining({ overpaid: expect.anything() }));
      const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
      ok(
        await send(venue().app, venue().cookie, "POST", keep, {
          submissionId: randomUUID(),
          overpaid: "10.00",
        }),
      );
      expect(await balanceOf(billId)).toMatchObject({ status: "open", tips: "10.00" });
      expect((await finish(partyId, [billId], [])).json).toMatchObject({
        code: "bill.payments_received",
      });
      ok(await pressClose(venue(), venue().cookie, billId));
      expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
      expect(await balanceOf(billId)).toMatchObject({ status: "settled", tips: "10.00" });
      expect(fiscalRecordCount(venue())).toBe(filed + 1);
    },
  );

  it("returns the unused booking payment at Finish without issuing an empty bill", async () => {
    const { billId, partyId, advances } = await booked([], ["10.00"]);
    await takeOff(billId, advances[0]!);
    const filed = fiscalRecordCount(venue());
    const balance = await balanceOf(billId);
    expect(balance).toMatchObject({ total: "0.00", received: "10.00", overpaid: "0.00" });
    expect(await waysOn(billId, ["booking"])).toEqual([]);
    expect((await finish(partyId, [billId], [])).json).toMatchObject({
      code: "bill.payments_received",
    });
    ok(await refund(billId, balance.payments[0]!.id, "10.00", { outside: true }));
    expect(await balanceOf(billId)).toMatchObject({ received: "0.00", status: "open" });
    expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    expect(fiscalRecordCount(venue())).toBe(filed + 1);
  });

  /** {@link booked}, paid in full by the booking and all but `unserved` served, once Finish has
   * taken those off: the bill is over, and nothing is filed for it yet. */
  async function overpaidByBooking(
    unserved: string,
    ...[dishes, amounts, opts]: Parameters<typeof booked>
  ) {
    const table = await booked(dishes, amounts, opts);
    const { billId, partyId, advances } = table;
    for (const saleId of advances) await takeOff(billId, saleId);
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    const served = dishes.filter((name) => name !== unserved);
    if (served.length) ok(await serve(venue(), { partyId }, billId, ...served));
    const filed = fiscalRecordCount(venue());
    const finished = await finish(partyId, [billId], [unserved]);
    expect(finished.json).toMatchObject({ state: "open", changedBillIds: [billId] });
    expect(fiscalRecordCount(venue())).toBe(filed);
    return table;
  }

  const spanishDay = (day: string) => day.split("-").reverse().join("-");
  const drawers = () => venue().db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const storedRefunds = async (advances: readonly string[]) =>
    (await Promise.all(advances.map((saleId) => bills.refundsOf(saleId)))).flat();
  const NOTE = "Transfer 28 Dec";
  const storedNotes = () =>
    venue()
      .db.all<{ note: string | null }>(sql`select note from refunds order by rowid`)
      .map(({ note }) => note);
  const expectNoteReused = async (press: (outsideNote?: string) => Promise<Answer>) => {
    for (const other of ["Transfer 29 Dec", undefined])
      expect(await press(other)).toMatchObject({
        status: 409,
        json: { code: "submission.id_reused" },
      });
  };
  const correctiveBreakdowns = async (saleId: string) =>
    (await bills.correctivesAgainst(saleId)).map(({ id }) => bills.recordBreakdown(id));

  /** The booking's payment as the Dashboard's Bookings list reads it. */
  async function shownOnBooking(saleId: string) {
    const services = bookingAdvanceServices(venue().cfg, {
      admission: testTradingAdmission(),
      backend: venue().backend,
      clock: venue().clock,
    });
    return (await inTx(venue(), (tx) => services.describeAdvances(tx, [saleId])))[0]!;
  }

  it.each`
    invoice     | dishes                            | back       | as        | left      | breakdown
    ${"full"}   | ${[CROQUETTES, BREAD]}            | ${"7.80"}  | ${"R1 S"} | ${"2.20"} | ${["2.00", "0.20"]}
    ${"ticket"} | ${[CROQUETTES, BREAD]}            | ${"7.80"}  | ${"R5 S"} | ${"2.20"} | ${["2.00", "0.20"]}
    ${"full"}   | ${["Small plate", "Small plate"]} | ${"10.00"} | ${"R1 I"} | ${"0.00"} | ${["-9.09", "-0.91"]}
    ${"ticket"} | ${["Small plate", "Small plate"]} | ${"10.00"} | ${"R5 I"} | ${"0.00"} | ${["-9.09", "-0.91"]}
  `(
    "gives $back of 10.00 back in cash once and corrects its $invoice document ($as) to $left",
    async ({ invoice, dishes, back, as, left, breakdown }) => {
      const { billId, partyId, advances } = await overpaidByBooking(dishes[0], dishes, ["10.00"], {
        invoice,
      });
      const [advance] = advances as [string];
      expect(await waysOn(billId, ["booking"])).toEqual([
        `cash: ${back} of booking`,
        `outside_waitron: ${back} of booking`,
      ]);
      const [paid] = (await balanceOf(billId)).payments;
      expect(
        await venue().db.select().from(tenders).where(eq(tenders.saleId, advance)),
      ).toMatchObject([{ method: "other", billPaymentId: paid!.id }]);
      const drawersBefore = await drawers();
      expect(await refund(billId, paid!.id, back, { withoutPin: true })).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
      });
      expect(await drawers()).toBe(drawersBefore);
      const submissionId = randomUUID();

      const refunded = await refund(billId, paid!.id, back, { submissionId });

      ok(refunded);
      expect((await shownOnBooking(advance)).usedOn?.countsOnOpenBill === true).toBe(
        left !== "0.00",
      );
      expect(refunded.json.refund).toMatchObject({
        method: "cash",
        appliedAmount: back,
        state: "completed",
      });
      expect(await drawers()).toBe(drawersBefore + 1);
      ok(await pressClose(venue(), venue().cookie, billId));
      expect((await shownOnBooking(advance)).usedOn?.countsOnOpenBill).toBeUndefined();
      const total = left === "0.00" ? `-${back}` : left;
      expect(await corrections(billId)).toEqual(["R5 I 0.00", `${as} ${total}`]);
      expect(await correctiveBreakdowns(advance)).toEqual([[["10.00", ...breakdown]]]);
      expect(await balanceOf(billId)).toMatchObject({
        status: "settled",
        total: left,
        received: left,
        overpaid: "0.00",
        payments: [
          {
            applied: "10.00",
            left,
            refundable: { applied: left, tip: "0.00" },
            refunds: [{ method: "cash" }],
          },
        ],
      });
      const cents = Math.round(Number(left) * 100);
      await closedHolding(billId, cents);

      const filed = fiscalRecordCount(venue());
      const again = await refund(billId, paid!.id, back, { submissionId });
      ok(again);
      expect(again.json.refund).toEqual(refunded.json.refund);
      const found = (bill: string, sent: string) =>
        inTx(venue(), (tx) => tenderRefundBySubmission(tx, sql`(${bill})`, sent));
      expect(await found(billId, submissionId)).toMatchObject({ saleId: advance });
      expect(await found(billId, randomUUID())).toBeUndefined();
      expect(await found(randomUUID(), submissionId)).toBeUndefined();
      const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue(), true));
      const secondTill = { ...venue(), cookie };
      const late = await refundAsManager(secondTill, billId, paid!.id, back, { overpaid: true });
      expect(late).toMatchObject({
        status: 409,
        json: { code: "bill.overpaid_changed", params: { overpaid: "0.00" } },
      });
      expect(await storedRefunds(advances)).toEqual([
        { appliedAmount: 1000 - cents, state: "completed" },
      ]);
      expect(await drawers()).toBe(drawersBefore + 1);
      expect(fiscalRecordCount(venue())).toBe(filed);
      expect(tableOf(partyId)).toBe("open");
      expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
      expect(tableOf(partyId)).toBe("closed");
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it("goes in the booking's history each time until all is back, a guest's own refund beside it does not", async () => {
    const pays = ["booking", "own cash 3.00", "cash 2.40"];
    const { billId } = await bookedTable(PAELLA, "1", "13.50", pays, 1);
    const advances = await bills.advancesOf(billId);
    const shown = { waiting: false, outcome: null, usedOn: { table: expect.any(String) } };
    expect(await shownOnBooking(advances[0]!)).toMatchObject(shown);
    for (const [off, offer] of [
      ["8.00", "cash: 2.40 of cash 2.40 + 3.00 of own cash 3.00 + 2.60 of booking"],
      ["10.90", "cash: 10.90 of booking"],
    ] as const) {
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.billDiscount(billId, off));
      await press(billId, pays, offer);
      ok(await pressClose(venue(), venue().cookie, billId));
    }
    const correctives = await bills.correctivesAgainst(advances[0]!);
    const back = { advanceSaleId: advances[0], outcome: "given_back" };
    expect(
      await venue()
        .db.select()
        .from(advanceOutcomes)
        .where(inArray(advanceOutcomes.advanceSaleId, advances))
        .orderBy(advanceOutcomes.amount),
    ).toMatchObject(
      [260, 1090].map((amount, i) => ({
        ...back,
        amount,
        correctiveSaleId: correctives[i]!.id,
        recordedBy: venue().operatorId,
      })),
    );
    expect(await shownOnBooking(advances[0]!)).toMatchObject({
      ...shown,
      usedOn: { refunded: "13.50" },
    });
  });

  it("adds up on the booking's row over several reopenings of a bill that got goodwill", async () => {
    const { billId, advances } = await booked(["Burger", "Side"], ["10.00"]);
    const [advance] = advances as [string];
    const guest = await bills.advance(billId, "5.00");
    await takeOff(billId, advance);
    ok(await bills.cash(billId, "7.50"));
    await bills.giveBack(await bills.restId(billId), "7.50");
    expect((await shownOnBooking(advance)).usedOn).not.toHaveProperty("refunded");

    const pays = ["own cash", "booking", "cash"];
    for (const [off, total] of [
      ["4.00", undefined],
      ["2.00", "1.00"],
      ["6.00", "7.00"],
    ] as const) {
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.billDiscount(billId, off));
      await press(billId, pays, (await waysOn(billId, pays))[0]!);
      ok(await pressClose(venue(), venue().cookie, billId));
      expect((await shownOnBooking(advance)).usedOn!.refunded).toBe(total);
    }
    // The guest's own 5.00: 4.00 back, which leaves 1.00, then the rest.
    const guests = [{ kind: "R5 S", total: "1.00" }, { total: "-1.00" }];
    expect((await bills.backOutFiled(guest, [])).table).toMatchObject(guests);
    await closedHolding(billId, 300);
  });

  it("spreads one press over two booking payments, one emailed and one paid 100 days ago, and files both corrections", async () => {
    const { billId, partyId, advances } = await overpaidByBooking(
      CROQUETTES,
      [CROQUETTES, BREAD],
      ["6.00", "4.00"],
      { laterPaidDaysAgo: 100 },
    );
    const emailed = { medium: "email" as const, recipient: "accounts@acme.example" };
    await markDelivered(venue(), advances[0]!, emailed);
    await inTx(venue(), (tx) => setReceiptContact(tx, "dining@example.test"));
    const [six, rest] = ["6.00 of booking 6.00", "1.80 of booking 4.00"];
    const offer = `cash: ${rest} + ${six}`;
    const pays = ["booking 4.00", "booking 6.00"];
    expect(await waysOn(billId, pays)).toEqual([offer, `outside_waitron: ${six} + ${rest}`]);
    const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

    await press(billId, pays, offer, { app });
    ok(await pressClose({ ...venue(), app }, venue().cookie, billId));

    const correctives = await Promise.all(advances.map((id) => bills.correctivesAgainst(id)));
    const [first, second] = correctives.map(([only]) => only!.id);
    expect(sentHow(venue(), first!).deliveries).toMatchObject([{ ...emailed, status: "queued" }]);
    expect(filedInvoiceOf(venue().db, second!)).toMatchObject({
      issuedOn: spanishDay(venueToday()),
      operationDate: spanishDay(addDay(venueToday(), -100)),
    });
    expect(await storedRefunds(advances)).toEqual([
      { appliedAmount: 600, state: "completed" },
      { appliedAmount: 180, state: "completed" },
    ]);
    expect(await corrections(billId)).toEqual(["R5 I 0.00", "R1 I -6.00", "R1 S 2.20"]);
    expect(await balanceOf(billId)).toMatchObject({
      status: "settled",
      payments: [
        { left: "2.20", refunds: [{ appliedAmount: "1.80" }] },
        { left: "0.00", refunds: [{ appliedAmount: "6.00" }] },
      ],
    });
    await closedHolding(billId, 220);
    expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
  });

  it("corrects a payment at 10% exactly on a bill with another VAT rate", async () => {
    const { billId, advances } = await overpaidByBooking("Snack", ["Wine", "Snack"], ["14.00"], {
      dining: "takeaway",
    });
    const own = await bills.restId(billId);
    expect(bills.recordBreakdown(own)).toEqual([
      ["10.00", "-9.09", "-0.91"],
      ["21.00", "8.26", "1.74"],
    ]);

    await press(billId, ["booking"], "cash: 4.00 of booking");
    ok(await pressClose(venue(), venue().cookie, billId));

    expect(await corrections(billId)).toEqual(["R5 I 0.00", "R1 S 10.00"]);
    expect(await correctiveBreakdowns(advances[0]!)).toEqual([[["10.00", "9.09", "0.91"]]]);
    expect(await correctiveBreakdowns(own)).toEqual([[["10.00", "0.00", "0.00"]]]);
    expect(await balanceOf(billId)).toMatchObject({ payments: [{ left: "10.00" }] });
    await closedHolding(billId, 1000);
  });

  async function bookingWithTip() {
    const { billId, partyId, advances } = await booked(["Side"], ["10.00"]);
    await takeOff(billId, advances[0]!);
    const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    ok(
      await send(venue().app, venue().cookie, "POST", keep, {
        submissionId: randomUUID(),
        overpaid: "4.00",
      }),
    );
    ok(await pressClose(venue(), venue().cookie, billId));
    return { billId, partyId };
  }

  it("Finish offers the €6 dish back and leaves the €4 booking tip alone", async () => {
    const { billId, partyId } = await bookingWithTip();
    ok(await finish(partyId, [billId], ["Side"]));
    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      total: "0.00",
      overpaid: "6.00",
      tips: "4.00",
    });
    expect(await waysOn(billId, ["booking"])).toEqual([
      "cash: 6.00 of booking",
      "outside_waitron: 6.00 of booking",
    ]);
    await press(billId, ["booking"], "cash: 6.00 of booking");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await corrections(billId)).toEqual(["R5 I 0.00", "R1 S 6.00,R1 I -6.00"]);
    expect(await balanceOf(billId)).toMatchObject({
      status: "settled",
      overpaid: "0.00",
      tips: "4.00",
    });
    expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("Keep charge cancels the dish without changing its €6 price or the €4 booking tip", async () => {
    const { billId, partyId } = await bookingWithTip();
    const body = await finishBody(partyId, [billId], () => true);
    const { lineId } = body.cancellations[0]!;
    body.cancellations[0]!.removeCharge = false;
    const v = venue();
    const before = fiscalRecordCount(v);
    const cancellations = () =>
      v.db
        .select()
        .from(lineServiceCancellations)
        .where(eq(lineServiceCancellations.lineId, lineId));
    expect(await cancellations()).toEqual([]);
    expect((await finishWith(partyId, body)).json).toEqual({ state: "closed" });
    expect(await cancellations()).toMatchObject([{ quantity: 1000, wasStarted: false }]);
    expect(await balanceOf(billId)).toMatchObject({
      total: "6.00",
      overpaid: "0.00",
      tips: "4.00",
    });
    expect(fiscalRecordCount(v)).toBe(before);
  });

  it.each([
    ["full", "R1 S 2.00,R1 I -2.00"],
    ["ticket", "R5 S 2.00,R5 I -2.00"],
  ] as const)(
    "refunds a further discount after returning €8 of the second booking payment (%s)",
    async (invoice, corrected) => {
      const { billId, advances } = await booked(["Side", "Side"], ["10.00", "10.00"], { invoice });
      for (const sale of advances) await takeOff(billId, sale);
      const second = (await balanceOf(billId)).payments[1]!;
      ok(await refund(billId, second.id, "8.00"));
      ok(await pressClose(venue(), venue().cookie, billId));
      expect(await statusOf(venue(), billId)).toBe("settled");
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.billDiscount(billId, "2.00"));
      const pays = ["booking used whole", "booking partly refunded"];
      const offer = "cash: 2.00 of booking partly refunded";
      expect(await waysOn(billId, pays)).toEqual([
        offer,
        "outside_waitron: 2.00 of booking partly refunded",
      ]);

      await press(billId, pays, offer);
      ok(await pressClose(venue(), venue().cookie, billId));

      expect(await corrections(billId)).toEqual(["R5 I 0.00", "", corrected]);
      expect(await balanceOf(billId)).toMatchObject({
        total: "10.00",
        overpaid: "0.00",
        payments: [
          { applied: "10.00", left: "10.00" },
          { applied: "10.00", left: "0.00" },
        ],
      });
      await closedHolding(billId, 1000);
    },
  );

  it("is refused in cash without a cash source or the right to take cash, writing nothing, and recorded outside Waitron without either", async () => {
    const { billId, advances } = await overpaidByBooking(
      CROQUETTES,
      [CROQUETTES, BREAD],
      ["10.00"],
    );
    const [paid] = (await balanceOf(billId)).payments;
    const before = [await drawers(), fiscalRecordCount(venue())];
    for (const [lacks, status, code] of [
      ["drawer", 409, "drawer.assignment_changed"],
      ["cash", 403, "device.cash_not_allowed"],
    ] as const)
      await tillWithout(venue(), lacks, async () =>
        expect(await refund(billId, paid!.id, "7.80")).toMatchObject({ status, json: { code } }),
      );
    expect(await storedRefunds(advances)).toEqual([]);
    expect([await drawers(), fiscalRecordCount(venue())]).toEqual(before);
    for (const [lacks, amount] of [
      ["drawer", "3.00"],
      ["cash", "4.80"],
    ] as const)
      await tillWithout(venue(), lacks, async () =>
        ok(await refund(billId, paid!.id, amount, { outside: true })),
      );
    expect(await drawers()).toBe(before[0]);
  });

  // The whole goes back outside Waitron, or in two parts, one each way, or is kept as a tip.
  it.each([
    { through: "Finish", over: "7.80", first: "7.80", filed: ["R5 S 18.90", "R1 S 2.20"] },
    { through: "Finish", over: "7.80", tip: "7.80" },
    {
      through: "a reopened bill",
      over: "8.00",
      first: "3.00",
      rest: "5.00",
      filed: ["R5 S 13.90", "R1 S 7.00"],
    },
  ])(
    "waits, beside the guests' 18.90, for a business dinner's $over over through $through (tip: $tip)",
    async ({ through, over, first, rest, filed, tip }) => {
      const { billId, partyId, advances } = await booked(DISHES, ["10.00"], { invoice: "full" });
      await takeOff(billId, advances[0]!);
      const pays = ["booking", "cash 18.90"];
      await pay(billId, ["cash 18.90"]);
      if (through === "Finish") {
        ok(await serve(venue(), { partyId }, billId, PAELLA, BREAD));
        expect((await finish(partyId, [billId], [CROQUETTES])).json).toEqual({
          state: "open",
          changedBillIds: [billId],
        });
        expect((await balanceOf(billId)).overpaid).toBe(over);
      } else {
        ok(await reopenInPlace(venue(), billId));
        ok(await steps.billDiscount(billId, over));
        ok(await serve(venue(), { partyId }, billId, ...DISHES));
      }
      expect(await waysOn(billId, pays)).toEqual([
        `cash: ${over} of cash 18.90`,
        `outside_waitron: ${over} of booking`,
      ]);
      if (first === undefined) {
        expect((await finish(partyId, [billId], [])).json).toMatchObject({
          code: "party.bill_outstanding",
        });
        const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
        const ask = { submissionId: randomUUID(), overpaid: tip };
        ok(await send(venue().app, venue().cookie, "POST", keep, ask));
        ok(await pressClose(venue(), venue().cookie, billId));
        expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
        return;
      }
      const [paid] = (await balanceOf(billId)).payments;
      const fromTills = async () => [await drawers(), await venue().db.$count(drawerEntries)];
      const before = await fromTills();
      const outside = { outside: true, submissionId: randomUUID() } as const;
      expect(await refund(billId, paid!.id, first, { ...outside, withoutPin: true })).toMatchObject(
        {
          status: 403,
          json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
        },
      );
      expect(await storedRefunds(advances)).toEqual([]);

      const refunded = await refund(billId, paid!.id, first, outside);

      ok(refunded);
      expect(refunded.json.refund).toMatchObject({ method: "outside_waitron", state: "completed" });
      const again = await refund(billId, paid!.id, first, outside);
      ok(again);
      expect(again.json.refund).toEqual(refunded.json.refund);
      const { submissionId } = outside;
      expect(await refund(billId, paid!.id, first, { submissionId })).toMatchObject({
        status: 409,
        json: { code: "submission.id_reused" },
      });
      expect(await storedRefunds(advances)).toEqual([
        { appliedAmount: Math.round(Number(first) * 100), state: "completed" },
      ]);
      expect(await fromTills()).toEqual(before);
      if (rest !== undefined) {
        expect(await statusOf(venue(), billId)).toBe("open");
        await press(billId, pays, `cash: ${rest} of cash 18.90`);
      }

      ok(await pressClose(venue(), venue().cookie, billId));
      await closedHolding(billId, Math.round((28.9 - Number(over)) * 100));
      expect(await corrections(billId)).toEqual(filed);
      expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    },
  );

  it("names what went back each way on the booking's row, the bill, its order and the sales", async () => {
    const { billId, advances } = await booked(DISHES, ["10.00"]);
    await takeOff(billId, advances[0]!);
    await pay(billId, ["cash 18.90"]);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.billDiscount(billId, "10.00"));
    const [paid] = (await balanceOf(billId)).payments;
    ok(await refund(billId, paid!.id, "8.00", { outside: true }));
    ok(await refund(billId, paid!.id, "2.00"));

    expect((await shownOnBooking(advances[0]!)).usedOn?.countsOnOpenBill).toBeUndefined();
    expect(await shownOnBooking(advances[0]!)).toMatchObject({
      usedOn: { refunded: "2.00", refundedOutside: "8.00" },
    });
    expect((await balanceOf(billId)).payments).toMatchObject([
      { refunds: [{ method: "outside_waitron" }, { method: "cash" }] },
      { refunds: [] },
    ]);
    const order = await inTx(venue(), (tx) => readOrderDetail(tx, billId, "all", false));
    expect(order.payments).toMatchObject([
      {
        method: "outside_waitron",
        booking: true,
        applied: "10.00",
        refunds: [
          { method: "outside_waitron", applied: "8.00", tip: "0.00", state: "completed" },
          { method: "cash", applied: "2.00", tip: "0.00", state: "completed" },
        ],
      },
      { method: "cash", applied: "18.90", refunds: [] },
    ]);
    const query = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "refund" }));
    const { rows } = await inTx(venue(), (tx) => readFindTransactions(tx, query));
    expect(rows.slice(0, 2).map(({ amount, methods }) => [amount, methods])).toEqual([
      ["-2.00", [{ method: "cash", last4: null }]],
      ["-8.00", [{ method: "outside_waitron", last4: null }]],
    ]);
  });

  it.each([
    { off: "a free dish", cash: "16.70", refunds: undefined },
    { off: "a dish, its payment already given back,", cash: "18.90", refunds: "2.20" },
  ])("checks the balance when Finish takes off $off", async ({ cash, refunds }) => {
    const { billId, partyId, advances } = await booked(DISHES, ["10.00"]);
    await takeOff(billId, advances[0]!);
    if (refunds === undefined) ok(await steps.discountDish(billId, BREAD, "2.20"));
    await pay(billId, [`cash ${cash}`]);
    if (refunds !== undefined) {
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.discountDish(billId, PAELLA, "10.00"));
      await press(billId, ["booking", "cash"], "outside_waitron: 10.00 of booking");
      ok(await pressClose(venue(), venue().cookie, billId));
    }
    ok(await serve(venue(), { partyId }, billId, CROQUETTES, PAELLA));
    const result = await finish(partyId, [billId], [BREAD]);
    expect(result.json).toEqual({ state: "open", changedBillIds: [billId] });
    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      overpaid: refunds ?? "0.00",
      outstanding: refunds === undefined ? "0.00" : "-2.20",
    });
    if (refunds === undefined) {
      await steps.closeReopenedByPrint(billId);
      expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    }
  });

  it("no longer goes back outside Waitron once the bill has closed over it", async () => {
    const { billId, advances } = await booked(DISHES, ["10.00"]);
    await takeOff(billId, advances[0]!);
    await pay(billId, ["cash 18.90"]);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.billDiscount(billId, "8.00"));
    await steps.closeReopenedByPrint(billId);
    const { status, payments } = await balanceOf(billId);
    expect(status).toBe("settled");
    expect(await waysOn(billId, ["booking", "cash"])).toEqual([
      "cash: 8.00 of cash",
      "outside_waitron: 8.00 of cash",
    ]);
    expect(await refund(billId, payments[0]!.id, "8.00", { outside: true })).toMatchObject({
      json: { code: "advance.taken_off_final_invoice" },
    });
    expect(await storedRefunds(advances)).toEqual([]);
  });

  it("goes back outside Waitron from two booking payments in one press, or not at all", async () => {
    const amounts = ["6.00", "4.00"];
    const { billId, advances } = await booked(DISHES, amounts, { invoice: "full" });
    for (const saleId of advances) await takeOff(billId, saleId);
    await pay(billId, ["cash 18.90"]);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.billDiscount(billId, "8.00"));
    const pays = [...amounts.map((amount) => `booking ${amount}`), "cash 18.90"];
    const offer = "outside_waitron: 6.00 of booking 6.00 + 2.00 of booking 4.00";
    expect(await waysOn(billId, pays)).toEqual(["cash: 8.00 of cash 18.90", offer]);
    const [first] = (await offersOn(billId, pays)).get(offer)!;
    const outside = {
      outside: true,
      split: true,
      submissionId: randomUUID(),
      outsideNote: ` ${NOTE} `,
    } as const;
    const filed = fiscalRecordCount(venue());
    venue().db.run(sql`create trigger refuse_second before insert on refunds
      when new.applied_amount = 200 begin select raise(abort, 'second part refused'); end`);
    try {
      expect((await refund(billId, first!.paymentId, "8.00", outside)).status).toBe(500);
    } finally {
      venue().db.run(sql`drop trigger refuse_second`);
    }
    expect(await storedRefunds(advances)).toEqual([]);
    expect(fiscalRecordCount(venue())).toBe(filed);

    for (let sent = 0; sent < 2; sent++) {
      ok(await refund(billId, first!.paymentId, "8.00", outside));
      expect(await storedRefunds(advances)).toEqual([
        { appliedAmount: 600, state: "completed" },
        { appliedAmount: 200, state: "completed" },
      ]);
    }
    expect(storedNotes().slice(-2)).toEqual([NOTE, NOTE]);
    await expectNoteReused((outsideNote) =>
      refund(billId, first!.paymentId, "8.00", { ...outside, outsideNote }),
    );
    ok(await pressClose(venue(), venue().cookie, billId));
    await closedHolding(billId, 2090);
    expect(await corrections(billId)).toEqual(["R5 S 18.90", "R1 I -6.00", "R1 S 2.00"]);
  });

  it.each([
    ...["cash", "reader", "keyed"].flatMap((by) =>
      ["open", "closed", "reopened", "kept"].map((at) => [by, at] as const),
    ),
    ["own cash", "reopened"],
    ["own reader", "reopened"],
  ] as const)(
    "records 8.00 of a guest's %s payment, on a bill %s, as given back outside Waitron, filing what cash does",
    async (by, at) => {
      const over = at === "closed" || at === "reopened";
      const documents: unknown[] = [];
      for (const way of ["cash", "outside"] as const) {
        const billId = await bills.seated(...DISHES);
        await pay(billId, [`${by} 26.70`, ...(at === "open" ? [] : ["cash 2.20"])]);
        if (at !== "open") {
          ok(await reopenInPlace(venue(), billId));
          ok(await steps.billDiscount(billId, "8.00"));
        }
        if (at === "closed") await steps.closeReopenedByPrint(billId);
        if (at === "kept") {
          const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
          const ask = { submissionId: randomUUID(), overpaid: "8.00" };
          ok(await send(venue().app, venue().cookie, "POST", keep, ask));
        }
        const [paid] = (await balanceOf(billId)).payments;
        const press = (more: Parameters<typeof steps.refund>[3] = {}) =>
          steps.refund(billId, paid!.id, at === "kept" ? "0.00" : "8.00", {
            ...(over && { overpaid: true }),
            ...(at === "kept" && { tip: "8.00", keptTip: true }),
            ...(way === "outside" && { outside: true }),
            outsideNote: NOTE,
            ...(way === "cash" && !by.includes("cash") && { cashInstead: true }),
            ...more,
          });
        const untouched = async () => [
          await drawers(),
          await venue().db.$count(drawerEntries),
          venue().card.refundCalls.length,
        ];
        const before = await untouched();
        if (way === "outside")
          expect(await press({ withoutPin: true })).toMatchObject({
            status: 403,
            json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
          });
        const submissionId = randomUUID();
        const refunded = await press({ submissionId });
        ok(refunded);
        expect(
          venue().db.get(sql`select method, state, manual, provider, applied_amount as applied,
          tip_amount as tip from refunds order by rowid desc limit 1`),
        ).toEqual({
          method: way === "cash" ? "cash" : "outside_waitron",
          state: "completed",
          manual: 0,
          provider: null,
          applied: at === "kept" ? 0 : 800,
          tip: at === "kept" ? 800 : 0,
        });
        expect(storedNotes().at(-1)).toBe(way === "outside" ? NOTE : null);
        if (way === "cash")
          expect(await untouched()).toEqual([before[0]! + 1, before[1]! + 1, before[2]]);
        else {
          const again = await press({ submissionId });
          expect(again.json).toMatchObject({ replayed: true, refund: refunded.json.refund });
          expect(refunded.json.refund).toMatchObject({ note: NOTE });
          await expectNoteReused((outsideNote) => press({ submissionId, outsideNote }));
          expect(await untouched()).toEqual(before);
        }
        if (at === "reopened") ok(await pressClose(venue(), venue().cookie, billId));
        if (over) await closedHolding(billId, 2090);
        documents.push(
          at === "open" ? fiscalRecordCount(venue(), billId) : await corrections(billId),
        );
      }
      expect(documents[1]).toEqual(documents[0]);
    },
  );

  it("records the guests' 8.00 outside Waitron beside their payment, correcting no booking's document", async () => {
    const { billId, advances } = await booked(DISHES, ["10.00"], { invoice: "full" });
    await takeOff(billId, advances[0]!);
    await pay(billId, ["cash 18.90"]);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.billDiscount(billId, "8.00"));
    const guests = (await balanceOf(billId)).payments[1]!.id;
    ok(await refund(billId, guests, "8.00", { outside: true }));
    ok(await pressClose(venue(), venue().cookie, billId));
    await closedHolding(billId, 2090);
    expect(await corrections(billId)).toEqual(["R5 S 10.90", ""]);
  });

  it.each(["overpaid", "keptTip"] as const)(
    "gives 35.00 of a cash 30.00 and a card 20.00 back outside Waitron in one press (%s)",
    async (what) => {
      const pays = ["cash 30.00", "reader 20.00"];
      const billId = await bills.seated("Salad bowl", "Wine", "Wine", "Wine");
      await pay(billId, pays);
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.billDiscount(billId, "35.00"));
      if (what === "keptTip") {
        const keep = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
        const ask = { submissionId: randomUUID(), overpaid: "35.00" };
        ok(await send(venue().app, venue().cookie, "POST", keep, ask));
      }
      const { shares, ...way } = (await balanceOf(billId)).refundDestinations![what].at(-1)!;
      expect(way).toMatchObject({ method: "outside_waitron", maximum: "35.00" });
      expect(shares!.map(({ amount }) => amount)).toEqual(["30.00", "5.00"]);
      const submissionId = randomUUID();
      const press = () =>
        steps.refund(billId, shares![0]!.paymentId, what === "overpaid" ? "35.00" : "0.00", {
          ...(what === "overpaid" ? { overpaid: true } : { tip: "35.00", keptTip: true }),
          outside: true,
          split: true,
          submissionId,
          outsideNote: NOTE,
        });
      const stored = async () =>
        (await balanceOf(billId)).payments.map(({ refunds }) =>
          refunds.map((r) => [r.method, r.appliedAmount, r.tipAmount, r.note]),
        );
      const row = (amount: string) => [
        "outside_waitron",
        ...(what === "overpaid" ? [amount, "0.00"] : ["0.00", amount]),
        NOTE,
      ];
      for (let sent = 0; sent < 2; sent++) {
        ok(await press());
        expect(await stored()).toEqual([[row("30.00")], [row("5.00")]]);
      }
    },
  );

  it("records a guest's payment as given back outside Waitron, but not as cash instead of a card too", async () => {
    const { billId, advances } = await booked(DISHES, ["10.00"]);
    const outside = { outside: true } as const;
    expect(await refund(billId, advances[0]!, "8.00", outside)).toMatchObject({
      status: 404,
      json: { code: "bill.payment_not_found" },
    });
    await takeOff(billId, advances[0]!);
    await pay(billId, ["own cash 3.00", "cash 5.00"]);
    const refused = (field: string) => ({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
    const cash = (await balanceOf(billId)).payments[2]!.id;
    const submissionId = randomUUID();
    ok(await steps.refund(billId, cash, "1.00", { submissionId }));
    expect(await steps.refund(billId, cash, "1.00", { ...outside, submissionId })).toMatchObject({
      status: 409,
      json: { code: "submission.id_reused" },
    });
    await pay(billId, ["reader 11.90"]);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.billDiscount(billId, "8.00"));
    const before = [await drawers(), fiscalRecordCount(venue())];
    const [booking, ...guests] = (await balanceOf(billId)).payments;
    expect(guests).toHaveLength(3);
    for (const { id } of [booking!, ...guests])
      expect(await refund(billId, id, "1.00", { ...outside, cashInstead: true })).toMatchObject(
        refused("cashInstead"),
      );
    expect(
      await refund(billId, guests[2]!.id, "1.00", { ...outside, manualConfirmed: true }),
    ).toMatchObject(refused("outside"));
    expect((await balanceOf(billId)).payments.flatMap(({ refunds }) => refunds)).toHaveLength(1);
    expect([await drawers(), fiscalRecordCount(venue())]).toEqual(before);
    for (const { id } of guests) ok(await refund(billId, id, "1.00", outside));
    expect((await balanceOf(billId)).payments.slice(1)).toMatchObject([
      { refunds: [{ method: "outside_waitron" }] },
      { refunds: [{}, { method: "outside_waitron" }] },
      { refunds: [{ method: "outside_waitron" }] },
    ]);
    expect(await drawers()).toBe(before[0]);
  });

  it.each(["guest", "booking"])(
    "keeps dishes worth a %s's payment on account, and names that bill, once overpaid, when the dishes moved off are paid",
    async (who) => {
      const dishes = ["Side", "Side", "Wine"];
      const { billId, partyId, advances } = await booked(dishes, ["10.00"]);
      if (who === "guest") await bills.advance(billId, "10.00");
      else await takeOff(billId, advances[0]!);
      await pay(billId, ["cash 12.00"]);
      ok(await reopenInPlace(venue(), billId));
      const filed = fiscalRecordCount(venue());
      expect(await moveDishes(billId, partyId, 1)).toMatchObject({
        status: 409,
        json: { code: "bill.below_advances", params: { advances: "10.00", excess: "4.00" } },
      });
      expect(fiscalRecordCount(venue())).toBe(filed);
      const moved = await moveDishes(billId, partyId, 2);
      ok(await steps.billDiscount(billId, "8.00"));
      expect(await bills.cash(moved.json.billId as string, "10.00")).toEqual({
        status: 409,
        json: { code: "bill.overpaid", params: { workingOrderId: billId } },
      });
    },
  );
});

describe("Finish on a bill an earlier reopening closed again", () => {
  /** A table of `names` paid in cash with none served, reopened, `change` made, and closed again. */
  async function closedAgain(names: string[], paid: string, change?: (billId: string) => unknown) {
    const billId = await bills.seated(...names);
    await pay(billId, [`cash ${paid}`]);
    const partyId = await partyOf(billId);
    ok(await reopenInPlace(venue(), billId));
    await change?.(billId);
    await steps.closeReopenedByPrint(billId);
    return { billId, partyId };
  }

  /** The dishes Finish lists as never served, by name, and whether the box is to price each. */
  async function listed(partyId: string, billId: string) {
    const body = await finishBody(partyId, [billId], () => false);
    const { code, params } = (await finishWith(partyId, body)).json;
    expect(code).toBe("party.unserved_dishes");
    const { dishes } = params as { dishes: { name: string; needsFinishPreview?: boolean }[] };
    return Object.fromEntries(dishes.map((dish) => [dish.name, dish.needsFinishPreview === true]));
  }

  it.each([
    ["two dishes", [CROQUETTES, PAELLA], "26.70", "21.70"],
    ["three dishes", DISHES, "28.90", "23.90"],
  ])(
    "prices %s at what the refund then asks for, once the paella was made 5.00 cheaper",
    async (_, names, paid, overpaid) => {
      const { billId, partyId } = await closedAgain(names, paid, async (id) =>
        ok(await steps.discountDish(id, PAELLA, "5.00")),
      );
      await press(billId, [`cash ${paid}`], `cash: 5.00 of cash ${paid}`);
      expect(await listed(partyId, billId)).toEqual(
        Object.fromEntries(names.map((name) => [name, true])),
      );

      const body = await finishBody(partyId, [billId], () => true);
      const quote = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/parties/${partyId}/finish/preview`,
        {
          ...body,
          billId,
          expectedBillRevision: body.cancellations[0]!.expectedBillRevision,
          selected: body.cancellations.map(({ lineId, quantity }) => ({ lineId, quantity })),
        },
      );
      expect(quote.json).toEqual({
        overpaid,
      });
      const expectedRefunds = [{ billId, overpaid }];
      expect((await finishWith(partyId, { ...body, expectedRefunds })).json).toEqual({
        state: "open",
        changedBillIds: [billId],
      });
      const back = `cash: ${overpaid} of cash ${paid}`;
      expect(await waysOn(billId, [`cash ${paid}`])).toEqual([
        back,
        `outside_waitron: ${overpaid} of cash ${paid}`,
      ]);
      await press(billId, [`cash ${paid}`], back);
      ok(await pressClose(venue(), venue().cookie, billId));
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 0, declared: 0 });
    },
  );

  it("leaves a bill closed again unchanged to the till, and prices one that had money given back", async () => {
    const same = await closedAgain([CROQUETTES, PAELLA], "26.70");
    expect(await listed(same.partyId, same.billId)).toEqual({
      [CROQUETTES]: false,
      [PAELLA]: false,
    });
    const back = await paidTable(["cash 28.90"], [CROQUETTES, PAELLA]);
    await bills.giveBack(await bills.restId(back.billId), "5.00");
    expect(await listed(back.partyId, back.billId)).toEqual({
      [CROQUETTES]: true,
      [PAELLA]: true,
    });
  });
});

describe("the ways offered to give an excess back", () => {
  const offered = async (pays: readonly string[], cut: string, dish: string) => {
    const billId = await bills.seated(...DISHES);
    await pay(billId, pays);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, dish, cut));
    const { overpaid } = await balanceOf(billId);
    return { billId, overpaid, offers: await waysOn(billId, pays) };
  };

  it("leaves a payment on account alone while ordinary payments cover the excess together", async () => {
    const pays = ["own cash 19.00", "cash 5.00", "cash 4.90"];
    expect(await offered(pays, "7.80", PAELLA)).toMatchObject({
      overpaid: "7.80",
      offers: [
        "cash: 5.00 of cash 5.00 + 2.80 of cash 4.90",
        "outside_waitron: 5.00 of cash 5.00 + 2.80 of cash 4.90",
      ],
    });
  });

  it("offers no payment on account once the bill has closed over it", async () => {
    const pays = ["own cash 20.00", "cash 8.90"];
    const { billId } = await offered(pays, "7.80", PAELLA);
    const [onAccount] = (await balanceOf(billId)).payments;
    ok(await refund(billId, onAccount!.id, "7.80"));
    ok(await pressClose(venue(), venue().cookie, billId));
    await bills.giveBack(await bills.restId(billId), "12.00");
    await bills.sweep();
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, PAELLA, "3.00"));
    expect(await waysOn(billId, pays)).toEqual([
      "cash: 3.00 of own cash 20.00",
      "outside_waitron: 3.00 of own cash 20.00",
    ]);
    await steps.closeReopenedByPrint(billId);
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "3.00" });
    expect(await waysOn(billId, pays)).toEqual([]);
  });

  it("gives the day close's extra back from the payment that holds it", async () => {
    const pays = ["own cash 19.00", "cash 9.00"];
    const billId = await bills.seated(...DISHES);
    await pay(billId, pays);
    ok(await steps.discountDish(billId, CROQUETTES, "1.10"));
    expect((await closeBillOnNextDay(venue(), billId)).outcome.kind).toBe("issued");
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, PAELLA, "12.00"));
    await press(billId, pays, "cash: 0.20 of cash 9.00 + 12.00 of own cash 19.00");
    ok(await pressClose(venue(), venue().cookie, billId));
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "0.00" });
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 1580, declared: 1580 });
  });

  it("still refuses a payment on account of a closed bill whose excess is on another", async () => {
    const { billId, partyId } = await paidTable(["own cash 20.00", "cash 8.90"]);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    await steps.closeReopenedByPrint(billId);
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "7.80" });
    const [onAccount] = (await balanceOf(billId)).payments;
    const code = async (amount: string) => (await refund(billId, onAccount!.id, amount)).json.code;
    expect(await code("7.80")).toBe("advance.taken_off_final_invoice");
  });
});
