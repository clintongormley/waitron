import { randomUUID } from "node:crypto";
import { eq, sql, type SQL } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  adjustments,
  billDiscounts,
  taxpayer,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  statusOf,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  printed,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import "./errors.js";

let v: ReopenedSettleVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
    await inTx(v.venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" }),
    );
  },
});

const venue = () => v.venue;
const {
  pay,
  refund,
  settledCardBill,
  settledTwoCardBill,
  discountDish,
  reopenedWithDiscount,
  closeReopenedByPrint,
  tenderRefundsOf,
} = settledBillSteps(venue);
const { ok, ownSale, correctivesOf, reopeningsOf, printersOf, emailedTo, email, printOnFirstTill } =
  reopenedSettleSteps(() => v);

const KNOWN = "known@example.test";
const CHOSEN = "chosen@example.test";
const PRINT = { medium: "print" };
const toEmail = (recipient: string) => ({ medium: "email", recipient });
const TO_CHOSEN = toEmail(` ${CHOSEN} `);
const unsendable = { receipt: TO_CHOSEN, canEmail: false };

const invoiceEmailAvailable = () => Promise.resolve(true);
const emailing = (more: Parameters<BillVenue["appWith"]>[0] = {}) =>
  venue().appWith({ invoiceEmailAvailable, ...more });

/** `bill`, its receipt emailed to the known address, reopened and €9.50 overpaid. */
async function overpaid<B extends { tabId: string }>(bill: B) {
  const saleId = await ownSale(bill.tabId);
  await email(saleId, KNOWN);
  await reopenedWithDiscount(bill.tabId);
  return { ...bill, saleId };
}

/** A €30.00 bill paid in cash, as a full invoice when asked, then {@link overpaid}. */
async function overpaidCashBill(fullInvoice = false) {
  const party = await seatedWith(venue(), "Octopus", "Croquettes");
  if (fullInvoice) await chooseFullInvoice(venue(), party.tabId);
  const paymentId = await pay(party.tabId, "cash", "30.00");
  return overpaid({ ...party, paymentId });
}

/** Refunds the whole €9.50 extra with the choice `receipt`. */
const refundExtra = (
  { tabId, paymentId }: { tabId: string; paymentId: string },
  receipt: unknown,
  more: { app?: ReturnType<typeof emailing>; submissionId?: string } = {},
) => refund(tabId, paymentId, "9.50", { overpaid: true, app: emailing(), receipt, ...more });

/** What the refund answered about the corrected receipt. */
function receiptIn(answer: Answer) {
  ok(answer);
  return answer.json.receipt;
}

async function close(tabId: string, receipt?: object, app = emailing()) {
  const answer = await pressClose({ db: venue().db, app }, venue().cookie, tabId, { receipt });
  ok(answer);
  return answer.json;
}

function untilTestEnds(set: SQL, undo: SQL) {
  venue().db.run(set);
  onTestFinished(() => void venue().db.run(undo));
}

function tillMayNotPrint() {
  const [device] = venue().db.all<{ profile: string; capabilities: string }>(
    sql`select p.id as profile, p.capabilities from devices d
      join device_profiles p on p.id = d.device_profile_id where d.id = ${venue().deviceId}`,
  );
  const { profile, capabilities } = device!;
  untilTestEnds(
    sql`update device_profiles set capabilities = (select json_group_array(value)
      from json_each(capabilities) where value <> 'print-receipt') where id = ${profile}`,
    sql`update device_profiles set capabilities = ${capabilities} where id = ${profile}`,
  );
}

const tillHasNoPrinter = () =>
  untilTestEnds(
    sql`update devices set receipt_printer_id = null where id = ${venue().deviceId}`,
    sql`update devices set receipt_printer_id = ${v.printer1} where id = ${venue().deviceId}`,
  );

const options = (billId: string, { app = emailing(), cookie = venue().cookie } = {}) =>
  send(app, cookie, "GET", `/api/invoice-delivery-options?orderId=${billId}`);

/** What the till is told about the correction due on the bill. */
async function correctionDue(billId: string, asked?: Parameters<typeof options>[1]) {
  const answer = await options(billId, asked);
  ok(answer);
  return answer.json.correctionDue;
}

/** The till that may not print receipts takes no payment either until the test ends. */
function cashTillTakesNoPayment() {
  const { capabilities } = venue().db.get<{ capabilities: string }>(
    sql`select capabilities from device_profiles where name = 'Cash till'`,
  )!;
  expect(capabilities).not.toContain("print-receipt");
  const set = (value: string) =>
    sql`update device_profiles set capabilities = ${value} where name = 'Cash till'`;
  untilTestEnds(set(JSON.stringify(["take-orders"])), set(capabilities));
}

/** The bill's stored rows that pricing it for a correction can write. */
const storedRows = (billId: string) =>
  inTx(venue(), async (tx) => ({
    bill: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId)),
    held: await tx.select().from(billDiscounts).where(eq(billDiscounts.workingOrderId, billId)),
    given: await tx.select().from(adjustments).where(eq(adjustments.workingOrderId, billId)),
  }));

describe("closing a reopened bill after a refund, with a choice for the corrected receipt", () => {
  it.each([
    { what: "an address, not the known one", receipt: TO_CHOSEN, canEmail: true },
    { what: "Print, though an address is known", receipt: PRINT },
    { what: "an address, for a full invoice", receipt: TO_CHOSEN, full: true },
    { what: "Print, for a full invoice", receipt: PRINT, full: true },
    { what: "Print, where barred", receipt: PRINT, setUp: tillMayNotPrint, way: "listed" },
    { what: "an email the box cannot send", ...unsendable },
    { what: "that email, with no printer", ...unsendable, setUp: tillHasNoPrinter, way: "listed" },
  ])("delivers it: $what", async ({ receipt, full = false, canEmail = true, setUp, way }) => {
    const bill = await overpaidCashBill(full);
    setUp?.();
    const emailed = receipt === TO_CHOSEN && canEmail;
    const said = emailed
      ? { way: "emailed", recipient: CHOSEN }
      : { way: way ?? "printed", ...(way && { saleId: expect.any(String) }) };
    const app = canEmail ? emailing() : venue().app;
    const submissionId = randomUUID();

    expect(receiptIn(await refundExtra(bill, undefined, { app, submissionId }))).toBeUndefined();
    const closed = await close(bill.tabId, receipt, app);

    const { id } = correctivesOf(bill.saleId)[0]!;
    const { customer } = venue().db.get<{ customer: string | null }>(
      sql`select counterparty_tax_id as customer from sales where id = ${id}`,
    )!;
    expect(closed.correction).toEqual({ ...said, saleId: id, fullInvoice: full });
    expect(customer !== null).toBe(full);
    expect(await emailedTo(id)).toEqual(emailed ? [{ recipient: CHOSEN }] : []);
    expect(printersOf(id)).toEqual(said.way === "printed" ? [{ printerId: v.printer1 }] : []);
    expect(await alertsOf(venue(), id)).toEqual(said.way === "listed" ? ["failed"] : []);
    expect(await statusOf(venue(), bill.tabId)).toBe("settled");
    if (said.way !== "listed") return;
    await printOnFirstTill(id);
    expect(receiptIn(await refundExtra(bill, receipt, { app, submissionId }))).toEqual(said);
  });

  it("refuses a choice it cannot read before anything is written", async () => {
    const bill = await overpaidCashBill();
    const filed = fiscalRecordCount(venue());
    for (const [receipt, field] of [
      [null, "receipt"],
      [[PRINT], "receipt"],
      [{ medium: "a4" }, "receipt.medium"],
      [{ medium: ["email"], recipient: CHOSEN }, "receipt.medium"],
      [{ medium: "email" }, "receipt.recipient"],
      [toEmail("chosen@example"), "receipt.recipient"],
    ] as const)
      expect(await refundExtra(bill, receipt)).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field } },
      });

    expect(tenderRefundsOf(bill.tabId)).toEqual([]);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await reopeningsOf(bill.tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("answers the same refund sent again with a corrected address as first done, sending nothing more", async () => {
    const bill = await overpaidCashBill();
    const submissionId = randomUUID();
    expect(
      receiptIn(await refundExtra(bill, toEmail("unused@example.test"), { submissionId })),
    ).toBeUndefined();
    await close(bill.tabId, toEmail("anna@example.test"));
    const filed = fiscalRecordCount(venue());

    const again = await refundExtra(bill, toEmail("ana@example.test"), { submissionId });

    expect(receiptIn(again)).toEqual({ way: "emailed", recipient: "anna@example.test" });
    expect(tenderRefundsOf(bill.tabId)).toHaveLength(1);
    expect(fiscalRecordCount(venue())).toBe(filed);
    const correctives = correctivesOf(bill.saleId);
    expect(correctives).toHaveLength(1);
    expect(await emailedTo(correctives[0]!.id)).toEqual([{ recipient: "anna@example.test" }]);
    venue().db.run(sql`update invoice_deliveries set status = 'failed',
      failure_code = 'transport_failed', reported_at = created_at
      where sale_id = ${correctives[0]!.id}`);
    expect(receiptIn(await refundExtra(bill, PRINT, { submissionId }))).toEqual(receiptIn(again));
  });

  it("files and emails one correction for a refund spread over two payments, at Close", async () => {
    const { tabId, cardA, cardB, saleId } = await overpaid(await settledTwoCardBill());
    const part = (paymentId: string, amount: string) =>
      refund(tabId, paymentId, amount, { overpaid: true, app: emailing(), receipt: TO_CHOSEN });

    const first = await part(cardA, "4.00");
    expect(correctivesOf(saleId)).toEqual([]);
    const last = await part(cardB, "5.50");

    ok(first);
    expect(first.json).not.toHaveProperty("receipt");
    expect(receiptIn(last)).toBeUndefined();
    expect(correctivesOf(saleId)).toEqual([]);
    expect((await close(tabId, TO_CHOSEN)).correction).toMatchObject({
      way: "emailed",
      recipient: CHOSEN,
    });
    const correctives = correctivesOf(saleId);
    expect(correctives).toHaveLength(1);
    expect(await emailedTo(correctives[0]!.id)).toEqual([{ recipient: CHOSEN }]);
  });

  it("says nothing about a correction another press filed", async () => {
    const bill = await overpaidCashBill();
    const { tabId, paymentId } = bill;
    const submissionId = randomUUID();
    ok(await refundExtra(bill, PRINT, { submissionId }));

    await close(tabId, PRINT);
    const whileClosed = await refund(tabId, paymentId, "1.00", { receipt: PRINT });
    ok(await reopenInPlace(venue(), tabId));
    ok(await discountDish(tabId, "Croquettes", "2.00"));
    const part = { overpaid: true as const, submissionId: randomUUID() };
    ok(await refund(tabId, paymentId, "0.50", part));
    ok(
      await send(
        emailing(),
        venue().cookie,
        "POST",
        `/api/working-orders/${tabId}/close-reopened`,
        {
          how: "email",
          recipient: CHOSEN,
          requestKey: randomUUID(),
          expectedRevision: await billRevisionOf(venue(), tabId),
        },
      ),
    );

    expect(receiptIn(whileClosed)).toBeUndefined();
    expect(correctivesOf(bill.saleId)).toHaveLength(2);
    expect(receiptIn(await refundExtra(bill, PRINT, { submissionId }))).toBeUndefined();
    expect(receiptIn(await refund(tabId, paymentId, "0.50", part))).toBeUndefined();
  });

  it("emails the correction of another reopened bill a dish came from to that bill's own address", async () => {
    const { partyId, tabId } = await seatedWith(
      venue(),
      "Octopus",
      "Croquettes",
      "Red wine bottle",
    );
    const move = async (from: string, name: string, toBillId: string | null) => {
      const path = `/api/bills/${from}/move-dishes`;
      const line = (await dishesOf(venue(), from)).find((row) => row.name === name)!;
      const body = await observedBillActionBody(venue().db, path, {
        lineIds: [line.id],
        toBillId,
        partyId,
        expectedPartyRevision: await partyRevisionOf(venue(), from),
      });
      const moved = await send(venue().app, venue().cookie, "POST", path, body);
      ok(moved);
      return moved.json.billId as string;
    };
    const other = await move(tabId, "Red wine bottle", null);
    await pay(tabId, "cash", "30.00");
    const paymentId = await pay(other, "cash", "30.00");
    const saleId = await ownSale(tabId);
    const otherSale = await ownSale(other);
    await email(saleId, KNOWN);
    ok(await reopenInPlace(venue(), tabId));
    ok(await reopenInPlace(venue(), other));
    const { gross } = venue().db.get<{ gross: number }>(
      sql`select line_gross as gross from sale_lines where sale_id = ${saleId} and name = 'Croquettes'`,
    )!;
    await move(tabId, "Croquettes", other);
    ok(await discountDish(other, "Red wine bottle", ((gross + 950) / 100).toFixed(2)));

    ok(await refundExtra({ tabId: other, paymentId }, undefined));
    await close(other, TO_CHOSEN);

    expect(await emailedTo(correctivesOf(saleId)[0]!.id)).toEqual([{ recipient: KNOWN }]);
    expect(await emailedTo(correctivesOf(otherSale)[0]!.id)).toEqual([{ recipient: CHOSEN }]);
  });

  it("emails it at Close after the card provider answers late", async () => {
    const { tabId, cardId, saleId } = await overpaid(await settledCardBill());
    const calls = venue().card.refundCalls.length;
    const release = venue().card.holdNextRefund();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const asked = refundExtra({ tabId, paymentId: cardId }, undefined);
    while (venue().card.refundCalls.length === calls)
      await new Promise<void>((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(10_000);
    const waiting = await asked;
    vi.useRealTimers();
    expect(waiting).toMatchObject({ status: 200, json: { refund: { state: "pending" } } });
    expect(waiting.json).not.toHaveProperty("receipt");

    release();

    await vi.waitFor(() =>
      expect(
        venue().db.get(sql`select completed_at from refunds where sale_id = ${saleId}`),
      ).toMatchObject({ completed_at: expect.any(String) }),
    );
    expect(correctivesOf(saleId)).toEqual([]);
    await close(tabId, TO_CHOSEN);
    expect(correctivesOf(saleId)).toHaveLength(1);
    expect(await emailedTo(correctivesOf(saleId)[0]!.id)).toEqual([{ recipient: CHOSEN }]);
  });

  it("emails it at Close to the known address after card refund recovery", async () => {
    const { tabId, cardId, saleId } = await overpaid(await settledCardBill());
    venue().card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    expect(await refundExtra({ tabId, paymentId: cardId }, toEmail(CHOSEN))).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });

    const { db, backend, clock, cfg, pool } = venue();
    await recoverTenderRefunds({
      db,
      backend,
      clock,
      cfg,
      admission: testTradingAdmission(),
      refundProviderFor: (name) => pool.get(name),
      invoiceEmailAvailable,
    });

    expect(correctivesOf(saleId)).toEqual([]);
    await close(tabId);
    expect(await emailedTo(correctivesOf(saleId)[0]!.id)).toEqual([{ recipient: KNOWN }]);
  });
});

describe("the correction due on a reopened bill, in the invoice delivery options", () => {
  it.each([
    ["a receipt", false],
    ["a full invoice", true],
  ])(
    "names the address the box would email %s's to, leaving the bill's rows as they were",
    async (_name, fullInvoice) => {
      const { tabId } = await overpaidCashBill(fullInvoice);
      const before = await storedRows(tabId);

      expect(await correctionDue(tabId)).toEqual({ fullInvoice, emailedTo: KNOWN });

      expect(await storedRows(tabId)).toEqual(before);
    },
  );

  it("is absent for a bill closed overpaid or reopened unchanged, and names no address after a print", async () => {
    const { tabId } = await overpaidCashBill();
    await closeReopenedByPrint(tabId);

    const locks = vi.spyOn(venue().db, "withWriteLock");
    expect(await correctionDue(tabId)).toBeUndefined();
    expect(locks.mock.settledResults.map(({ type }) => type)).not.toContain("rejected");
    locks.mockRestore();
    ok(await reopenInPlace(venue(), tabId));
    expect(await correctionDue(tabId)).toBeUndefined();
    ok(await discountDish(tabId, "Croquettes", "2.00"));
    expect(await correctionDue(tabId)).toEqual({ fullInvoice: false });
  });

  it("is due on a printed bill reopened while part paid, whose Close after refund files it and emails it as chosen", async () => {
    const { tabId } = await printed(venue(), await seatedWith(venue(), "Octopus", "Croquettes"));
    const paymentId = await pay(tabId, "cash", "25.00");
    expect(await statusOf(venue(), tabId)).toBe("placed");
    await reopenedWithDiscount(tabId);
    const due = await correctionDue(tabId);

    const refunded = await refund(tabId, paymentId, "4.50", {
      overpaid: true,
      app: emailing(),
      receipt: TO_CHOSEN,
    });

    ok(refunded);
    expect(refunded.json.receipt).toBeUndefined();
    expect((await close(tabId, TO_CHOSEN)).correction).toMatchObject({
      way: "emailed",
      recipient: CHOSEN,
    });
    const correctives = correctivesOf(await ownSale(tabId));
    expect(correctives).toHaveLength(1);
    expect(await emailedTo(correctives[0]!.id)).toEqual([{ recipient: CHOSEN }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(due).toEqual({ fullInvoice: false });
  });

  it("is due on a bill with no dish left", async () => {
    const { tabId: billId } = await overpaidCashBill();
    const { tabId: other } = await seatedWith(venue(), "Octopus");
    // Written directly: the till's moves refuse to empty a bill that still holds its payment.
    venue().db.run(sql`update working_order_lines
      set working_order_id = ${other}, line_no = line_no + 100 where working_order_id = ${billId}`);
    expect((await storedRows(billId)).lines).toEqual([]);

    expect(await correctionDue(billId)).toEqual({ fullInvoice: false, emailedTo: KNOWN });
  });

  it("names the address only to a till that takes payments, proves its device, and can email it", async () => {
    const { tabId } = await overpaidCashBill();
    const mayNotPrint = { cookie: venue().cookieNoCard };
    const unproven = { cookie: venue().cookie.split("; ")[0]! };

    const known = { fullInvoice: false, emailedTo: KNOWN };
    expect(await correctionDue(tabId, mayNotPrint)).toEqual(known);
    for (const asked of [unproven, { app: venue().app }])
      expect(await correctionDue(tabId, asked)).toEqual({ fullInvoice: false });
    cashTillTakesNoPayment();
    expect(await correctionDue(tabId, mayNotPrint)).toEqual({ fullInvoice: false });
  });

  it("is left out when working it out is refused, and any other failure surfaces", async () => {
    const { tabId: billId } = await overpaidCashBill();
    const failing = (error: Error) =>
      emailing({
        backend: Object.create(venue().backend, {
          assertRecordableAt: {
            value: () => {
              throw error;
            },
          },
        }) as BillVenue["backend"],
      });

    const { correctionDue: due, ...rest } = (await options(billId)).json;
    expect(due).toBeDefined();
    const refused = await options(billId, {
      app: failing(new AppError("sale.correction_unsupported", { saleId: billId })),
    });

    ok(refused);
    expect(refused.json).toEqual(rest);
    expect((await options(billId, { app: failing(new Error("broken")) })).status).toBe(500);
  });
});

describe("closing an exactly paid bill after a refund to issue its first receipt", () => {
  /** A €30.00 bill that took €25.00 in cash and then a €9.50 discount: €4.50 overpaid, no receipt
   * yet. */
  async function openOverpaidBill(delivery?: object) {
    const { tabId } = await seatedWith(venue(), "Octopus", "Croquettes");
    if (delivery) await chooseFullInvoice({ ...venue(), app: emailing() }, tabId, delivery);
    const paymentId = await pay(tabId, "cash", "25.00");
    ok(await discountDish(tabId, "Octopus", "9.50"));
    return { tabId, paymentId, submissionId: randomUUID() };
  }
  type Open = Awaited<ReturnType<typeof openOverpaidBill>>;
  const giveBack = ({ tabId, paymentId, submissionId }: Open, app = emailing()) =>
    refund(tabId, paymentId, "4.50", { overpaid: true, app, submissionId });

  it.each([
    ["that has no receipt printer", tillHasNoPrinter],
    ["that may not print receipts", tillMayNotPrint],
  ])(
    "says a till %s only listed it, also once it is emailed and the refund repeated",
    async (_till, setUp) => {
      const bill = await openOverpaidBill();
      setUp();

      expect(receiptIn(await giveBack(bill))).toBeUndefined();
      await close(bill.tabId);
      expect(receiptIn(await giveBack(bill))).toEqual({ way: "listed" });

      const saleId = await ownSale(bill.tabId);
      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
      await email(saleId, CHOSEN);
      const filed = fiscalRecordCount(venue());
      expect(receiptIn(await giveBack(bill))).toEqual({ way: "listed" });
      expect(fiscalRecordCount(venue())).toBe(filed);
    },
  );

  it("says nothing while the till has yet to print it, and that it printed once it has", async () => {
    const bill = await openOverpaidBill();

    expect(receiptIn(await giveBack(bill))).toBeUndefined();
    await close(bill.tabId);
    expect(receiptIn(await giveBack(bill))).toBeUndefined();

    const saleId = await ownSale(bill.tabId);
    expect(printersOf(saleId)).toEqual([]);
    expect(await alertsOf(venue(), saleId)).toEqual([]);
    await printOnFirstTill(saleId);
    expect(receiptIn(await giveBack(bill))).toEqual({ way: "printed" });
    expect(receiptIn(await refund(bill.tabId, bill.paymentId, "1.00"))).toBeUndefined();
  });

  it("says where a full invoice went by the way saved for it", async () => {
    const { profileId } = venue().db.get<{ profileId: string }>(
      sql`select device_profile_id as profileId from devices where id = ${venue().deviceId}`,
    )!;
    const pagePrinterId = await inTx(venue(), async (tx) => {
      const id = await insertA4Printer(tx);
      await listInvoicePrinter(tx, { profileId, pagePrinterId: id, isDefault: false });
      return id;
    });
    const page = { medium: "a4", pagePrinterId };
    const emailed = await openOverpaidBill(toEmail(CHOSEN));
    const paged = await openOverpaidBill(page);
    const switchedOff = await openOverpaidBill(page);

    expect(receiptIn(await giveBack(emailed))).toBeUndefined();
    await close(emailed.tabId);
    expect(receiptIn(await giveBack(emailed))).toEqual({ way: "emailed", recipient: CHOSEN });
    expect(receiptIn(await giveBack(paged))).toBeUndefined();
    await close(paged.tabId);
    expect(receiptIn(await giveBack(paged))).toEqual({ way: "printed" });
    venue().db.run(sql`update printers set active = 0 where id = ${pagePrinterId}`);
    expect(receiptIn(await giveBack(switchedOff))).toBeUndefined();
    await close(switchedOff.tabId);
    expect(receiptIn(await giveBack(switchedOff))).toEqual({ way: "listed" });
  });
});
