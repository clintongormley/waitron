import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { invoiceSeries } from "@waitron/db";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const admission = testTradingAdmission();
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

/** Mia's booked table, and another beside it with the same 5.00 dishes. */
async function twoTables(plates = 3, paid = ["10.00"]) {
  const old = await provisionOldBox(main.db);
  const dishes = Array<string>(plates).fill("Small plate");
  const party = { dishes, amount: paid[0]!, invoice: "ticket" } as const;
  const { billId, tableId, bookingId, advanceSaleId } = await bookedParty(old, "Set dinner", party);
  const payments = [advanceSaleId];
  for (const amount of paid.slice(1)) {
    const booking = { bookingId, tableId, day: venueToday() };
    payments.push(await issueBookingPayment(old, booking, { amount, invoice: "ticket" }));
  }
  return { old, billId, other: await on(old).advances.seated(...dishes), payments, dishes };
}

/** Takes each of `payments` off the bill; `more` says what becomes of one worth more than the bill. */
async function take(box: AdvanceVenue, billId: string, payments: string[], more = {}) {
  const { venue } = box;
  for (const advanceSaleId of payments) {
    const path = `/api/working-orders/${billId}/booking-payments`;
    const body = { submissionId: randomUUID(), advanceSaleId, ...more };
    on(box).ok(await send(venue.app, venue.cookie, "POST", path, body));
  }
}

async function paidWith(box: AdvanceVenue, billId: string, payments: string[], rest = "5.00") {
  await take(box, billId, payments);
  await on(box).settled.pay(billId, "cash", rest);
}

/** The papers of what was filed so far come out of the printer. */
function papersGone({ venue: { db } }: AdvanceVenue) {
  db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
    where status = 'queued'`);
  db.run(sql`update invoice_deliveries set status = 'sent' where status = 'queued'`);
}

/** Mia's 10.00 taken off another bill by each box, 5.00 more paid on each. */
async function usedTwice() {
  const at = await twoTables();
  const now = await takeOverOnCopy(at.old);
  await paidWith(at.old, at.other, at.payments);
  await answerNotPaid(now, at.billId);
  await paidWith(now, at.billId, at.payments);
  papersGone(at.old);
  papersGone(now);
  return { ...at, now };
}

/** The open alerts once the box has checked its payments twice. */
async function alertsOn({ venue }: AdvanceVenue) {
  const deps = { ...venue, admission, refundProviderFor: async () => venue.card };
  for (let pass = 0; pass < 2; pass++) await recoverTenderRefunds(deps);
  return inTx(venue, listOpenIncidents);
}
const said = async (box: AdvanceVenue) =>
  (await alertsOn(box)).map(({ code, params: { amount, invoice, other } }) =>
    [code, amount, invoice, other].join(" "),
  );
const usedTwiceSaid = async (box: AdvanceVenue) =>
  (await said(box)).filter((alert) => alert.startsWith("bill.advance_used_twice"));
const ALERT = "bill.advance_used_twice 10.00 NS/1 A/2";

async function agencyHolds(box: AdvanceVenue, agency = standInAgency()) {
  await agency.file(box);
  return agency.holds(box);
}

/** This box can make full invoices, numbered NX. */
const withFullInvoices = ({ venue: { cfg, db } }: AdvanceVenue) =>
  db.insert(invoiceSeries).values({ nodeId: cfg.nodeId, code: "NX", purpose: "full" });

it("names this box's bill, once, until Reopen bill has filed the money", async () => {
  const { old, now, billId } = await usedTwice();
  expect(await said(now)).toEqual([]);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([ALERT]);
  expect(await alertsOn(now)).toMatchObject([{ severity: "error", params: { orderId: billId } }]);
  const agency = standInAgency();
  expect(await agencyHolds(now, agency)).toBe("20.00");

  await on(now).reopen(billId);
  expect(await said(now)).toEqual([ALERT]);
  await on(now).settled.pay(billId, "cash", "10.00");
  expect(await said(now)).toEqual([]);
  expect(await agencyHolds(now, agency)).toBe("30.00");

  papersGone(now);
  await on(now).reopen(billId);
  on(now).ok(await on(now).onAdvance.close(billId));
  expect(await said(now)).toEqual([]);
});

it("does not come back once a person marked it handled", async () => {
  const { old, now } = await usedTwice();
  await returnedTo(now, old);
  expect(await said(now)).toEqual([ALERT]);
  const [alert] = await alertsOn(now);
  const handled = { id: alert!.id, personId: now.venue.adminId, handledAt: new Date() };
  expect(await inTx(now.venue, (tx) => markIncidentHandled(tx, handled))).toBe(true);
  expect(await said(now)).toEqual([]);
});

it.each(["", ", then made a full invoice"])(
  "says nothing when only this box used the booking payment%s",
  async (then) => {
    const { old, billId, payments } = await twoTables();
    const now = await takeOverOnCopy(old);
    await answerNotPaid(now, billId);
    await withFullInvoices(now);
    await paidWith(now, billId, payments);
    if (then) await madeFullInvoiceOf(now.venue, billId);
    await returnedTo(now, old);
    expect(await said(now)).toEqual([]);
  },
);

it("says nothing when only the old box used the booking payment", async () => {
  const { old, other, payments } = await twoTables();
  const now = await takeOverOnCopy(old);
  await paidWith(old, other, payments);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([]);
});

it("leaves two receipts for the same bill to the alert that names them", async () => {
  const { old, billId, payments } = await twoTables();
  const now = await takeOverOnCopy(old);
  await paidWith(old, billId, payments);
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments);
  await returnedTo(now, old);
  expect((await alertsOn(now)).map(({ code }) => code)).toEqual(["bill.corrected_twice"]);
});

it("says nothing when the old box took every dish off its bill and gave the money back", async () => {
  const { old, now, other } = await usedTwice();
  await on(old).reopen(other);
  for (let dish = 0; dish < 3; dish++) await on(old).onAdvance.cancel(other, "Small plate");
  const { payments } = await on(old).onAdvance.balance(other);
  expect(payments.map(({ applied }) => applied)).toEqual(["10.00", "5.00"]);
  for (const { id, applied } of payments)
    on(old).ok(await on(old).settled.refund(other, id, applied, { overpaid: true }));
  await returnedTo(now, old);
  expect(await said(now)).toEqual([]);
});

it("still speaks when the old box took one dish off its bill", async () => {
  const { old, now, other } = await usedTwice();
  await on(old).reopen(other);
  await on(old).onAdvance.cancel(other, "Small plate");
  const { payments } = await on(old).onAdvance.balance(other);
  const cash = payments.find(({ method }) => method === "cash")!;
  on(old).ok(await on(old).settled.refund(other, cash.id, "5.00", { overpaid: true }));
  await returnedTo(now, old);
  expect(await said(now)).toEqual([ALERT]);
});

it("names the full invoices when both bills got one", async () => {
  const { old, now, billId, other } = await usedTwice();
  await withFullInvoices(now);
  await madeFullInvoiceOf(old.venue, other);
  await madeFullInvoiceOf(now.venue, billId);
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_used_twice 10.00 NX/1 F/1"]);
});

it.each([
  ["adds up two booking payments used twice", 2, "6.00", "9.00"],
  ["leaves out the second booking payment, used once", 1, "10.00", "5.00"],
])("%s", async (_, usedByOld, rest, amount) => {
  const { old, billId, other, payments } = await twoTables(3, ["5.00", "4.00"]);
  const now = await takeOverOnCopy(old);
  await paidWith(old, other, payments.slice(0, usedByOld), rest);
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments, "6.00");
  await returnedTo(now, old);
  expect(await said(now)).toEqual([`bill.advance_used_twice ${amount} NS/1 A/3`]);
});

it.each([{ keepDifference: true }, { refundDifference: "outside_waitron" }])(
  "names only the part a smaller meal used: %o",
  async (difference) => {
    const { old, billId, other, payments } = await twoTables(1);
    const now = await takeOverOnCopy(old);
    await answerNotPaid(now, billId);
    for (const [box, bill] of [
      [old, other],
      [now, billId],
    ] as const) {
      const override = { personId: box.venue.adminId, pin: "1234" };
      await take(box, bill, payments, { ...difference, expectedKept: "5.00", override });
    }
    await returnedTo(now, old);
    expect(await usedTwiceSaid(now)).toEqual(["bill.advance_used_twice 5.00 NS/1 A/2"]);
    papersGone(now);
    await on(now).reopen(billId);
    await on(now).settled.pay(billId, "cash", "5.00");
    expect(await usedTwiceSaid(now)).toEqual([]);
  },
);

it("names the receipt of a table opened on the old box after the last copy", async () => {
  const { old, billId, payments, dishes } = await twoTables();
  const now = await takeOverOnCopy(old);
  await paidWith(old, await on(old).advances.seated(...dishes), payments);
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments);
  papersGone(now);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([ALERT]);
  await on(now).reopen(billId);
  await on(now).settled.pay(billId, "cash", "10.00");
  expect(await said(now)).toEqual([]);
  expect(await agencyHolds(now)).toBe("30.00");
});

it("waits for this box's bill to close when the old box's records come back first", async () => {
  const { old, billId, other, payments } = await twoTables();
  const now = await takeOverOnCopy(old);
  await paidWith(old, other, payments);
  await returnedTo(now, old);
  await answerNotPaid(now, billId);
  await take(now, billId, payments);
  expect(await said(now)).toEqual([]);
  await on(now).settled.pay(billId, "cash", "5.00");
  expect(await said(now)).toEqual([ALERT]);
});
