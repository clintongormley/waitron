import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { billRevisionOf, dishesOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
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
  tenderRefundsOf,
} = settledBillSteps(venue);
const { ok, ownSale, correctivesOf, reopeningsOf, printersOf, emailedTo, email, printOnFirstTill } =
  reopenedSettleSteps(() => v);

const KNOWN = "known@example.test";
const CHOSEN = "chosen@example.test";
const PRINT = { medium: "print" };
const toEmail = (recipient: string) => ({ medium: "email", recipient });

const invoiceEmailAvailable = () => Promise.resolve(true);
const emailing = () => venue().appWith({ invoiceEmailAvailable });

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

describe("a refund that closes a reopened bill, with a choice for the corrected receipt", () => {
  it("emails it to the address chosen, not the one the box knows", async () => {
    const bill = await overpaidCashBill();

    const receipt = receiptIn(await refundExtra(bill, toEmail(` ${CHOSEN} `)));

    const [corrective] = correctivesOf(bill.saleId);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: CHOSEN }]);
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(receipt).toEqual({ way: "emailed", recipient: CHOSEN });
  });

  it("prints it when Print is chosen, though the box knows an address", async () => {
    const bill = await overpaidCashBill();

    const receipt = receiptIn(await refundExtra(bill, PRINT));

    const [corrective] = correctivesOf(bill.saleId);
    expect(printersOf(corrective!.id)).toEqual([{ printerId: v.printer1 }]);
    expect(await emailedTo(corrective!.id)).toEqual([]);
    expect(receipt).toEqual({ way: "printed" });
  });

  it("lists it under Alerts when Print is chosen on a till that may not print", async () => {
    const bill = await overpaidCashBill();
    tillMayNotPrint();
    const submissionId = randomUUID();

    const receipt = receiptIn(await refundExtra(bill, PRINT, { submissionId }));

    const [corrective] = correctivesOf(bill.saleId);
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(await emailedTo(corrective!.id)).toEqual([]);
    expect(await alertsOf(venue(), corrective!.id)).toEqual(["failed"]);
    expect(receipt).toEqual({ way: "listed" });
    await printOnFirstTill(corrective!.id);
    expect(receiptIn(await refundExtra(bill, PRINT, { submissionId }))).toEqual({ way: "listed" });
  });

  it.each([
    ["prints it", true, "printed"],
    ["lists it at a till with no printer", false, "listed"],
  ])("%s when an email is chosen that the box cannot send", async (_name, printer, way) => {
    const bill = await overpaidCashBill();
    if (!printer)
      untilTestEnds(
        sql`update devices set receipt_printer_id = null where id = ${venue().deviceId}`,
        sql`update devices set receipt_printer_id = ${v.printer1} where id = ${venue().deviceId}`,
      );

    const answer = await refundExtra(bill, toEmail(CHOSEN), { app: venue().app });

    expect(receiptIn(answer)).toEqual({ way });
    const [corrective] = correctivesOf(bill.saleId);
    expect(await emailedTo(corrective!.id)).toEqual([]);
    expect(printersOf(corrective!.id)).toHaveLength(printer ? 1 : 0);
    expect(await statusOf(venue(), bill.tabId)).toBe("settled");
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
    ok(await refundExtra(bill, toEmail("anna@example.test"), { submissionId }));
    const filed = fiscalRecordCount(venue());

    const again = await refundExtra(bill, toEmail("ana@example.test"), { submissionId });

    expect(receiptIn(again)).toEqual({ way: "emailed", recipient: "anna@example.test" });
    expect(tenderRefundsOf(bill.tabId)).toHaveLength(1);
    expect(fiscalRecordCount(venue())).toBe(filed);
    const correctives = correctivesOf(bill.saleId);
    expect(correctives).toHaveLength(1);
    expect(await emailedTo(correctives[0]!.id)).toEqual([{ recipient: "anna@example.test" }]);
  });

  it("files and emails one correction for a refund spread over two payments, at the last", async () => {
    const { tabId, cardA, cardB, saleId } = await overpaid(await settledTwoCardBill());
    const part = (paymentId: string, amount: string) =>
      refund(tabId, paymentId, amount, {
        overpaid: true,
        app: emailing(),
        receipt: toEmail(CHOSEN),
      });

    const first = await part(cardA, "4.00");
    expect(correctivesOf(saleId)).toEqual([]);
    const last = await part(cardB, "5.50");

    ok(first);
    expect(first.json).not.toHaveProperty("receipt");
    expect(receiptIn(last)).toEqual({ way: "emailed", recipient: CHOSEN });
    const correctives = correctivesOf(saleId);
    expect(correctives).toHaveLength(1);
    expect(await emailedTo(correctives[0]!.id)).toEqual([{ recipient: CHOSEN }]);
  });

  it("says nothing about a correction another press filed", async () => {
    const bill = await overpaidCashBill();
    const { tabId, paymentId } = bill;
    const submissionId = randomUUID();
    ok(await refundExtra(bill, PRINT, { submissionId }));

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

    ok(await refundExtra({ tabId: other, paymentId }, toEmail(CHOSEN)));

    expect(await emailedTo(correctivesOf(saleId)[0]!.id)).toEqual([{ recipient: KNOWN }]);
    expect(await emailedTo(correctivesOf(otherSale)[0]!.id)).toEqual([{ recipient: CHOSEN }]);
  });

  it("emails it to the address chosen when the card provider answers after the till was told to wait", async () => {
    const { tabId, cardId, saleId } = await overpaid(await settledCardBill());
    const calls = venue().card.refundCalls.length;
    const release = venue().card.holdNextRefund();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const asked = refundExtra({ tabId, paymentId: cardId }, toEmail(CHOSEN));
    while (venue().card.refundCalls.length === calls)
      await new Promise<void>((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(10_000);
    const waiting = await asked;
    vi.useRealTimers();
    expect(waiting).toMatchObject({ status: 200, json: { refund: { state: "pending" } } });
    expect(waiting.json).not.toHaveProperty("receipt");

    release();

    await vi.waitFor(() => expect(correctivesOf(saleId)).toHaveLength(1));
    expect(await emailedTo(correctivesOf(saleId)[0]!.id)).toEqual([{ recipient: CHOSEN }]);
  });

  it("emails it to the address the box knows when the recovery job finishes the card refund", async () => {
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

    expect(await emailedTo(correctivesOf(saleId)[0]!.id)).toEqual([{ recipient: KNOWN }]);
  });

  it.each([
    ["emails it to the address chosen", toEmail(CHOSEN), [CHOSEN], 0],
    ["prints it on the receipt printer when Print is chosen", PRINT, [], 1],
  ])("of a full invoice, %s", async (_name, receipt, recipients, prints) => {
    const bill = await overpaidCashBill(true);

    ok(await refundExtra(bill, receipt));

    const [corrective] = correctivesOf(bill.saleId);
    expect(
      venue().db.get<{ customer: string | null }>(
        sql`select counterparty_tax_id as customer from sales where id = ${corrective!.id}`,
      )!.customer,
    ).not.toBeNull();
    expect((await emailedTo(corrective!.id)).map(({ recipient }) => recipient)).toEqual(recipients);
    expect(printersOf(corrective!.id)).toEqual(
      Array.from({ length: prints }, () => ({ printerId: v.printer1 })),
    );
  });
});
