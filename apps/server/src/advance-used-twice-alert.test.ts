import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { invoiceSeries, refunds, type SQL, type Transaction } from "@waitron/db";
import { listOpenIncidents, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, jobOrigin, saleId } from "@waitron/shared";
import { raiseAdvancesElsewhere } from "./bill-refund-alerts.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { advancesGivenBack } from "./taken-over-correction.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);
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

/** Staff press the button that closes the bill. */
const close = async (box: AdvanceVenue, billId: string) =>
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));

/** Takes each of `payments` off the bill. */
async function take(box: AdvanceVenue, billId: string, payments: string[]) {
  const { venue } = box;
  for (const advanceSaleId of payments) {
    const path = `/api/working-orders/${billId}/booking-payments`;
    const body = { submissionId: randomUUID(), advanceSaleId };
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
    [code, amount, invoice, other].filter(Boolean).join(" "),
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

/** The old box reopens its bill and takes `dishes` off it. */
async function dishesOff(old: AdvanceVenue, billId: string, dishes: number) {
  await on(old).reopen(billId);
  for (let dish = 0; dish < dishes; dish++) await on(old).onAdvance.cancel(billId, "Small plate");
}
const keepTip = async ({ venue }: AdvanceVenue, billId: string, overpaid: string) =>
  send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId: randomUUID(),
    overpaid,
  });

it("tells that the old box took every dish off its bill and gave the money back, until Reopen bill has filed it", async () => {
  const { old, now, billId, other } = await usedTwice();
  await dishesOff(old, other, 3);
  const { payments } = await on(old).onAdvance.balance(other);
  expect(payments.map(({ applied }) => applied)).toEqual(["10.00", "5.00"]);
  for (const { id, applied } of payments)
    on(old).ok(await on(old).settled.refund(other, id, applied, { overpaid: true }));
  await close(old, other);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([GIVEN_BACK]);
  const agency = standInAgency();
  expect(await agencyHolds(now, agency)).toBe("5.00");

  await on(now).reopen(billId);
  await on(now).settled.pay(billId, "cash", "10.00");
  expect(await said(now)).toEqual([]);
  expect(await agencyHolds(now, agency)).toBe("15.00");
});

it("says nothing when the old box took every dish off its bill and kept the money as a tip", async () => {
  const { old, now, other } = await usedTwice();
  await dishesOff(old, other, 3);
  const cash = (await on(old).onAdvance.balance(other)).payments[1]!;
  on(old).ok(await on(old).settled.refund(other, cash.id, "5.00", { overpaid: true }));
  on(old).ok(await keepTip(old, other, "10.00"));
  await close(old, other);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([]);
});

/** Takes the 10.00 off a bill of one 5.00 dish; staff keep the 5.00 too much as a tip, or give it back
 * outside Waitron, then close the bill. */
async function takeTooMuch(
  box: AdvanceVenue,
  billId: string,
  [payment]: string[],
  difference: "kept" | "given back",
) {
  await take(box, billId, [payment!]);
  if (difference === "kept") on(box).ok(await keepTip(box, billId, "5.00"));
  else {
    const { id } = (await on(box).onAdvance.balance(billId)).payments[0]!;
    const outside = { overpaid: true, outside: true } as const;
    on(box).ok(await on(box).settled.refund(billId, id, "5.00", outside));
  }
  await close(box, billId);
}

/** Each box takes the 10.00 off its bill of two dishes, with no other payment. */
async function usedTwiceAlone(before?: typeof refundFailed) {
  const at = await twoTables(2);
  await before?.(at.old, at.payments[0]!);
  const now = await takeOverOnCopy(at.old);
  await take(at.old, at.other, at.payments);
  await close(at.old, at.other);
  await answerNotPaid(now, at.billId);
  await take(now, at.billId, at.payments);
  await close(now, at.billId);
  papersGone(at.old);
  papersGone(now);
  return { ...at, now };
}
const refundAdvance = async (box: AdvanceVenue, billId: string, payment: string, sum: string) =>
  on(box).ok(await on(box).onAdvance.refundAdvance(billId, payment, sum));

it.each(["before", "after"])(
  "names only what was given back when another correction kept a tip %s it",
  async (kept) => {
    const { old, now, other, payments } = await usedTwiceAlone();
    const keep = async () => on(old).ok(await keepTip(old, other, "5.00"));
    const giveBack = () => refundAdvance(old, other, payments[0]!, "5.00");
    await dishesOff(old, other, 1);
    await (kept === "before" ? keep : giveBack)();
    await close(old, other);
    papersGone(old);
    await dishesOff(old, other, 1);
    await (kept === "before" ? giveBack : keep)();
    await close(old, other);
    expect(on(old).onAdvance.correctionsAgainst(payments[0]!).length).toBe(2);
    await returnedTo(now, old);
    expect(await said(now)).toEqual(["bill.advance_given_back 5.00 NS/1"]);
  },
);

it("says nothing when the old box only kept tips, and gave one of them back", async () => {
  const { old, now, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 1);
  on(old).ok(await keepTip(old, other, "5.00"));
  await close(old, other);
  const { id } = (await on(old).onAdvance.balance(other)).payments[0]!;
  const tip = { tip: "5.00", keptTip: true, outside: true } as const;
  on(old).ok(await on(old).settled.refund(other, id, "0.00", tip));
  papersGone(old);
  await dishesOff(old, other, 1);
  on(old).ok(await keepTip(old, other, "5.00"));
  await close(old, other);
  expect(on(old).onAdvance.correctionsAgainst(payments[0]!).length).toBe(2);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([]);
});

it("names only what was given back when the same correction kept the rest as a tip", async () => {
  const { old, now, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 2);
  await refundAdvance(old, other, payments[0]!, "4.00");
  on(old).ok(await keepTip(old, other, "6.00"));
  await close(old, other);
  expect(on(old).onAdvance.correctionsAgainst(payments[0]!).length).toBe(1);
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 4.00 NS/1"]);
});

/** Before the emergency switch, a planned one from the old box to this one and back again. */
function switchedThereAndBack(old: AdvanceVenue, { venue: { db, cfg, adminId } }: AdvanceVenue) {
  const [was, is] = [old.venue.cfg.nodeId, cfg.nodeId];
  for (const [rowid, from, to] of [
    [-2, was, is],
    [-1, is, was],
  ] as const)
    db.run(sql`insert into handover_activations (rowid, operation_id, scenario, source_node_id,
      destination_node_id, evidence, person_id, activated_at) values (${rowid}, ${randomUUID()},
      'controlled', ${from}, ${to}, '{}', ${adminId}, ${`2026-01-0${rowid + 3}T10:00:00.000Z`})`);
}

it("counts a refund once after an earlier planned switch there and back", async () => {
  const { old, now, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 2);
  await refundAdvance(old, other, payments[0]!, "4.00");
  on(old).ok(await keepTip(old, other, "6.00"));
  await close(old, other);
  await returnedTo(now, old);
  switchedThereAndBack(old, now);
  expect(await said(now)).toEqual(["bill.advance_given_back 4.00 NS/1"]);
});

it("does not name this box's own refund after an earlier planned switch there and back", async () => {
  const { old, billId, payments } = await twoTables(1);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  await takeTooMuch(now, billId, payments, "given back");
  await creditOnOldBox(old, payments, "kept");
  await returnedTo(now, old);
  switchedThereAndBack(old, now);
  expect(await said(now)).toEqual(["bill.corrected_twice A/1"]);
});

it("speaks once when the old box gave part of the payment back and still uses the rest", async () => {
  const { old, now, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 1);
  await refundAdvance(old, other, payments[0]!, "5.00");
  await close(old, other);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([ALERT]);
});

it("ends once this box's bill takes off no more than the part not given back", async () => {
  const { old, now, billId, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 2);
  await refundAdvance(old, other, payments[0]!, "4.00");
  const { venue } = old;
  const { at } = await on(old).nextDayClose();
  vi.useFakeTimers({ toFake: ["Date"], now: at });
  onTestFinished(() => void vi.useRealTimers());
  expect(await newDayCloseJob(venue, { at }).pass()).toBeNull();
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 4.00 NS/1"]);
  const approver = on(now).settled.ADMIN_PIN();
  on(now).ok(await reopenInPlace(now.venue, billId, { approver }));
  await on(now).settled.pay(billId, "cash", "4.00");
  expect(await said(now)).toEqual([]);
});

it("does not name money this box gave back when the old box kept the payment", async () => {
  const { old, billId, payments } = await twoTables(1);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  await takeTooMuch(now, billId, payments, "given back");
  await creditOnOldBox(old, payments, "kept");
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.corrected_twice A/1"]);
  const third = await takeOverOnCopy(now, "M");
  expect(await said(third)).toEqual(["bill.corrected_twice A/1"]);
});

it("names the receipt both boxes corrected when the old box gave the whole payment back, and Reopen bill puts it right", async () => {
  const { old, billId, payments } = await twoTables(1);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  await takeTooMuch(now, billId, payments, "kept");
  await creditOnOldBox(old, payments, "given_back");
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.corrected_twice A/1"]);
  expect((await on(now).onAdvance.balance(billId)).payments[0]!.left).toBe("-5.00");

  const { reopen, onAdvance, settled, billOf } = on(now);
  await reopen(billId);
  expect(await onAdvance.balance(billId)).toMatchObject({ outstanding: "10.00" });
  await settled.pay(billId, "cash", "10.00");
  expect(billOf(billId).status).toBe("settled");
  expect(await agencyHolds(now)).toBe("5.00");
  expect(await said(now)).toEqual(["bill.corrected_twice A/1"]);
});

it("says nothing of a part payment that is no booking's", async () => {
  const old = await provisionOldBox(main.db);
  const billId = await on(old).advances.seated("Small plate", "Small plate");
  const paid = await on(old).advances.advance(billId, "5.00");
  const now = await takeOverOnCopy(old);
  await correctInCash(old, paid);
  await answerNotPaid(now, billId);
  await on(now).settled.pay(billId, "cash", "5.00");
  await returnedTo(now, old);
  expect(await said(now)).toEqual([]);
});

it("says nothing of a bill whose dishes came off and whose money went back before any switch", async () => {
  const { old, other, payments } = await twoTables(2);
  await take(old, other, payments);
  await close(old, other);
  papersGone(old);
  await dishesOff(old, other, 1);
  await refundAdvance(old, other, payments[0]!, "5.00");
  await close(old, other);
  expect(await said(old)).toEqual([]);
  const now = await takeOverOnCopy(old);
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
  await close(old, other);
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

it.each(["kept", "given back"] as const)(
  "names only the part a smaller meal used, the rest %s",
  async (difference) => {
    const { old, billId, other, payments } = await twoTables(1);
    const now = await takeOverOnCopy(old);
    await answerNotPaid(now, billId);
    for (const [box, bill] of [
      [old, other],
      [now, billId],
    ] as const)
      await takeTooMuch(box, bill, payments, difference);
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

it("says nothing of a table the old box split, its new bill paid with the booking payment", async () => {
  const { old, billId, payments } = await twoTables();
  const now = await takeOverOnCopy(old);
  const half = await on(old).moveToNewBill(billId, 3);
  await on(old).moveDish(billId, half, 2);
  await take(old, half, payments);
  await close(old, half);
  await on(old).settled.pay(billId, "cash", "5.00");
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments);
  await returnedTo(now, old);
  expect(await usedTwiceSaid(now)).toEqual([]);
});

/** The old box moves a second dish of this box's bill to one split off it before the last copy, uses
 * the payment there, and closes both. */
async function ownBillClosedThere() {
  const { old, billId, payments } = await twoTables(4);
  const half = await on(old).moveToNewBill(billId, 4);
  const now = await takeOverOnCopy(old);
  await on(old).moveDish(billId, half, 3);
  await take(old, half, payments);
  await close(old, half);
  await on(old).settled.pay(billId, "cash", "10.00");
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments);
  papersGone(now);
  return { old, now, billId, half };
}

it("says nothing, as Reopen bill asks for nothing, once the old box's receipt of the bill is back", async () => {
  const { old, now, billId } = await ownBillClosedThere();
  await returnedTo(now, old);
  expect(await usedTwiceSaid(now)).toEqual([]);
  await on(now).reopen(billId);
  expect((await on(now).onAdvance.balance(billId)).outstanding).toBe("0.00");
  expect(await usedTwiceSaid(now)).toEqual([]);
});

it("tells of money given back, as Reopen bill asks for it, with the old box's receipt of the bill back", async () => {
  const { old, now, billId, half } = await ownBillClosedThere();
  papersGone(old);
  await dishesOff(old, half, 2);
  const { id } = (await on(old).onAdvance.balance(half)).payments[0]!;
  on(old).ok(await on(old).settled.refund(half, id, "10.00", { overpaid: true }));
  await close(old, half);
  await returnedTo(now, old);
  expect(await said(now)).toContain(GIVEN_BACK);
  await on(now).reopen(billId);
  expect((await on(now).onAdvance.balance(billId)).outstanding).toBe("10.00");
});

async function creditOnOldBox(
  { venue }: AdvanceVenue,
  payments: string[],
  outcome: "given_back" | "kept",
) {
  const administrator = { method: "password", personId: venue.adminId } as const;
  const { token } = await inTx(venue, (tx) => startManagementSession(tx, administrator));
  const { credit } = bookingPaymentCredit(
    () => venue,
    () => token,
  );
  await credit(payments, { outcome });
}

/** Correct invoice on a part payment's own receipt, its 5.00 back in cash. */
async function correctInCash({ venue }: AdvanceVenue, saleId: string) {
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const override = { personId: venue.adminId, pin: "1234" };
  const ask = {
    submissionId: randomUUID(),
    gross: "5.00",
    reasonId: reason!.id,
    note: "Paid too much",
    expectedSplit: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
    override,
  };
  const correctionId = await openedCorrection(venue, saleId, ask, venue.cookie);
  const path = `/api/invoice-corrections/${correctionId}/cash`;
  const back = { submissionId: randomUUID(), amount: "5.00", override };
  expect((await send(venue.app, venue.cookie, "POST", path, back)).status).toBe(200);
}

/** The old box gives back or keeps `settled` of the booking's payments, on its Dashboard, and the
 * spare closes its bill with all of them, `rest` in cash. */
async function settledOnOldBox(
  outcome: "given_back" | "kept",
  {
    paid = ["10.00"],
    settled = paid.length,
    rest = "5.00",
  }: { paid?: string[]; settled?: number; rest?: string } = {},
) {
  const { old, billId, other, payments } = await twoTables(3, paid);
  const now = await takeOverOnCopy(old);
  await creditOnOldBox(old, payments.slice(0, settled), outcome);
  await answerNotPaid(now, billId);
  await paidWith(now, billId, payments, rest);
  papersGone(now);
  return { old, now, billId, other, payments };
}
const GIVEN_BACK = "bill.advance_given_back 10.00 NS/1";

it("tells once that the old box gave the payment back, until Reopen bill has filed the money", async () => {
  const { old, now, billId } = await settledOnOldBox("given_back");
  expect(await said(now)).toEqual([]);
  await returnedTo(now, old);
  expect(await said(now)).toEqual([GIVEN_BACK]);
  expect(await alertsOn(now)).toMatchObject([{ severity: "error", params: { orderId: billId } }]);
  const agency = standInAgency();
  expect(await agencyHolds(now, agency)).toBe("5.00");

  await on(now).reopen(billId);
  expect(await said(now)).toEqual([GIVEN_BACK]);
  await on(now).settled.pay(billId, "cash", "10.00");
  expect(await said(now)).toEqual([]);
  expect(await agencyHolds(now, agency)).toBe("15.00");
});

it("says nothing of money given back when the old box kept the payment", async () => {
  const { old, now } = await settledOnOldBox("kept");
  await returnedTo(now, old);
  expect(await said(now)).toEqual([]);
  expect(await agencyHolds(now)).toBe("5.00");
});

it("adds up two booking payments the old box gave back", async () => {
  const options = { paid: ["5.00", "4.00"], rest: "6.00" };
  const { old, now } = await settledOnOldBox("given_back", options);
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 9.00 NS/1"]);
});

it("raises the alert again each time the old box's records bring more money given back", async () => {
  const options = { paid: ["5.00", "4.00", "3.00"], settled: 1, rest: "3.00" };
  const { old, now, payments } = await settledOnOldBox("given_back", options);
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 5.00 NS/1"]);
  await creditOnOldBox(old, payments.slice(1, 2), "given_back");
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 9.00 NS/1"]);
  await creditOnOldBox(old, payments.slice(2), "given_back");
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 12.00 NS/1"]);
  const [raised] = await alertsOn(now);
  expect(await alertsOn(now)).toEqual([raised]);
});

it("speaks again after a person marked it handled only when more money was given back", async () => {
  const options = { paid: ["5.00", "4.00"], settled: 1, rest: "6.00" };
  const { old, now, payments } = await settledOnOldBox("given_back", options);
  await returnedTo(now, old);
  const [alert] = await alertsOn(now);
  const handled = { id: alert!.id, personId: now.venue.adminId, handledAt: new Date() };
  expect(await inTx(now.venue, (tx) => markIncidentHandled(tx, handled))).toBe(true);
  expect(await said(now)).toEqual([]);
  await creditOnOldBox(old, payments.slice(1), "given_back");
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 9.00 NS/1"]);
});

it.each([
  ["tells of a smaller amount given back once a larger one was put right", false],
  ["says nothing of a smaller amount than one a person marked handled, though put right", true],
])("%s", async (_, byPerson) => {
  const options = { paid: ["5.00", "4.00"], settled: 1, rest: "6.00" };
  const { old, now, billId, payments } = await settledOnOldBox("given_back", options);
  await returnedTo(now, old);
  expect(await said(now)).toEqual(["bill.advance_given_back 5.00 NS/1"]);
  if (byPerson) {
    const [alert] = await alertsOn(now);
    const handled = { id: alert!.id, personId: now.venue.adminId, handledAt: new Date() };
    expect(await inTx(now.venue, (tx) => markIncidentHandled(tx, handled))).toBe(true);
  }
  await on(now).reopen(billId);
  await on(now).settled.pay(billId, "cash", "5.00");
  expect(await said(now)).toEqual([]);
  await creditOnOldBox(old, payments.slice(1), "given_back");
  await returnedTo(now, old);
  expect(advancesGivenBack(now.venue.db)).toMatchObject([{ amount: 400 }]);
  expect(await said(now)).toEqual(byPerson ? [] : ["bill.advance_given_back 4.00 NS/1"]);
});

it("raises one alert, however often it checks, for an amount a float cannot hold exactly", async () => {
  const { old, now } = await settledOnOldBox("given_back", { paid: ["4.35"], rest: "10.65" });
  await returnedTo(now, old);
  for (let check = 0; check < 3; check++)
    expect(await said(now)).toEqual(["bill.advance_given_back 4.35 NS/1"]);
  expect(
    now.venue.db.all(sql`select count(*) as raised from incidents
      where code = 'bill.advance_given_back'`),
  ).toEqual([{ raised: 1 }]);
});

it("looks up only the corrections of the payment itself", () => {
  const steps: string[] = [];
  const explain = (rule: SQL) => {
    const plan = main.db.all<{ detail: string }>(sql`explain query plan ${rule}`);
    steps.push(...plan.map(({ detail }) => detail));
    return [];
  };
  advancesGivenBack({ all: explain } as unknown as Transaction);
  expect(steps).toContain("SEARCH st USING INDEX sales_corrects_idx (corrects_sale_id=?)");
  expect(steps.filter((step) => step.startsWith("SCAN st"))).toEqual([]);
});

it("tells of money given back for a payment on the bill since before the switch", async () => {
  const { old, billId, payments } = await twoTables();
  await take(old, billId, payments);
  const now = await takeOverOnCopy(old);
  await on(old).settled.pay(billId, "cash", "5.00");
  papersGone(old);
  await dishesOff(old, billId, 3);
  for (const { id, applied } of (await on(old).onAdvance.balance(billId)).payments)
    on(old).ok(await on(old).settled.refund(billId, id, applied, { overpaid: true }));
  await close(old, billId);
  await answerNotPaid(now, billId);
  await on(now).settled.pay(billId, "cash", "5.00");
  papersGone(now);
  await returnedTo(now, old);
  expect(await said(now)).toContain(GIVEN_BACK);
  await on(now).reopen(billId);
  expect((await on(now).onAdvance.balance(billId)).outstanding).toBe("10.00");
});

it("tells of both when the old box gave one booking payment back and used the other", async () => {
  const options = { paid: ["5.00", "4.00"], settled: 1, rest: "6.00" };
  const { old, now, other, payments } = await settledOnOldBox("given_back", options);
  await paidWith(old, other, payments.slice(1), "11.00");
  await returnedTo(now, old);
  expect((await said(now)).sort()).toEqual([
    "bill.advance_given_back 5.00 NS/1",
    "bill.advance_used_twice 4.00 NS/1 A/3",
  ]);
});

/** The old box tried to refund the whole of `payment` on a card, and could not. */
async function refundFailed({ venue: { db, cfg, adminId } }: AdvanceVenue, payment: string) {
  const [tender] = db.all<{ id: string }>(sql`select id from tenders where sale_id = ${payment}`);
  await db.insert(refunds).values({
    saleId: payment,
    tenderId: tender!.id,
    nodeId: cfg.nodeId,
    submissionId: randomUUID(),
    fingerprint: "card refund",
    appliedAmount: 1000,
    reason: "Dishes sent back",
    authorizedBy: adminId,
    requestedBy: adminId,
    source: "operator_script",
    method: "card",
    provider: "stub",
    providerPaymentRef: "declined",
    state: "failed",
    failedAt: new Date().toISOString(),
  });
}

it("says nothing when the old box's refund failed and it then kept the payment as a tip", async () => {
  const { old, now, other } = await usedTwiceAlone(refundFailed);
  await dishesOff(old, other, 2);
  on(old).ok(await keepTip(old, other, "10.00"));
  await close(old, other);
  await returnedTo(now, old);
  expect(await now.venue.db.$count(refunds)).toBe(1);
  expect(await said(now)).toEqual([]);
});

it("still tells of money given back after a later planned switch to the old box", async () => {
  const { old, now } = await settledOnOldBox("given_back");
  await returnedTo(now, old);
  expect(await said(now)).toEqual([GIVEN_BACK]);
  const { db, cfg, adminId } = now.venue;
  db.run(sql`insert into handover_activations (operation_id, scenario, source_node_id,
    destination_node_id, evidence, person_id, activated_at) values (${randomUUID()}, 'controlled',
    ${cfg.nodeId}, ${old.venue.cfg.nodeId}, '{}', ${adminId}, ${new Date().toISOString()})`);
  expect(await said(now)).toEqual([GIVEN_BACK]);
});

it("leaves a payment refunded for more than it was to the alerts that say so", async () => {
  const { old, billId, payments } = await twoTables(1);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  await takeTooMuch(now, billId, payments, "given back");
  await creditOnOldBox(old, payments, "given_back");
  await returnedTo(now, old);
  expect(on(now).onAdvance.correctionsAgainst(payments[0]!)).toMatchObject([
    { change: -500 },
    { change: -1000 },
  ]);
  expect((await said(now)).sort()).toEqual([
    "bill.corrected_twice A/1",
    "bill.excess_refund 5.00 A/1",
  ]);
});

it("waits for all the records of a box that gave part back and may still use the rest", async () => {
  const { old, now, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 1);
  await refundAdvance(old, other, payments[0]!, "5.00");
  await close(old, other);
  await returnedTo(now, old);
  const { db } = now.venue;
  db.run(sql`update handover_return_batches set batch_count = 2`);
  expect(await said(now)).toEqual([]);
  db.run(sql`insert into handover_return_batches
    select operation_id, inventory, 1, 2, batch_digest from handover_return_batches`);
  expect(await said(now)).toEqual([ALERT]);
});

it("raises the alert again when it ended only while some of the old box's records were missing", async () => {
  const { old, now } = await settledOnOldBox("given_back");
  await returnedTo(now, old);
  expect(await said(now)).toEqual([GIVEN_BACK]);
  const { db } = now.venue;
  db.run(sql`update handover_return_batches set batch_count = 2`);
  expect(await said(now)).toEqual([]);
  db.run(sql`insert into handover_return_batches
    select operation_id, inventory, 1, 2, batch_digest from handover_return_batches`);
  expect(await said(now)).toEqual([GIVEN_BACK]);
});

it("does not wait for the records of a second box whose refund of the payment failed", async () => {
  const { old, now, payments } = await settledOnOldBox("given_back");
  await returnedTo(now, old);
  await refundFailed(now, payments[0]!);
  const third = await takeOverOnCopy(now, "M");
  await returnedTo(third, now);
  const { db } = third.venue;
  db.run(sql`update handover_return_batches set batch_count = batch_count + 1
    where operation_id in (select operation_id from handover_activations
      where source_node_id = ${now.venue.cfg.nodeId})`);
  expect(
    db.all(sql`select 1 from handover_return_batches
    where batch_count = 2`),
  ).toHaveLength(1);
  expect(await said(third)).toEqual([GIVEN_BACK]);
});

it("waits for all the records after the latest switch of a box replaced twice", async () => {
  const { old, now, other, payments } = await usedTwiceAlone();
  await dishesOff(old, other, 1);
  await refundAdvance(old, other, payments[0]!, "5.00");
  await close(old, other);
  await returnedTo(now, old);
  const { db } = now.venue;
  const again = randomUUID();
  db.run(sql`insert into handover_activations select ${again}, scenario, source_node_id,
    destination_node_id, evidence, person_id, activated_at from handover_activations`);
  const batch = (index: number) =>
    db.run(sql`insert into handover_return_batches
      select ${again}, 'again', ${index}, 2, batch_digest from handover_return_batches limit 1`);
  batch(0);
  expect(await said(now)).toEqual([]);
  batch(1);
  expect(await said(now)).toEqual([ALERT]);
});

/** One bill with a payment the old box gave back and one it used too. */
async function bothFaults() {
  const options = { paid: ["5.00", "4.00"], settled: 1, rest: "6.00" };
  const { old, now, other, payments } = await settledOnOldBox("given_back", options);
  await paidWith(old, other, payments.slice(1), "11.00");
  await returnedTo(now, old);
  return now;
}

it.each([
  ["bill.advance_used_twice", "bill.advance_given_back 5.00 NS/1"],
  ["bill.advance_given_back", "bill.advance_used_twice 4.00 NS/1 A/3"],
])("still raises the other alert when %s cannot be saved", async (refused, raised) => {
  const now = await bothFaults();
  now.venue.db.run(
    sql.raw(`create trigger refuse_alert before insert on incidents
    when new.code = '${refused}' begin select raise(abort, 'refused'); end`),
  );
  await expect(alertsOn(now)).rejects.toThrow("Card refund recovery failed");
  now.venue.db.run(sql`drop trigger refuse_alert`);
  const open = await inTx(now.venue, listOpenIncidents);
  expect(
    open.map(({ code, params }) =>
      [code, params.amount, params.invoice, params.other].filter(Boolean).join(" "),
    ),
  ).toEqual([raised]);
});

const CODES = ["bill.advance_used_twice", "bill.advance_given_back"] as const;

it("takes no write lock while there is nothing to raise or end", async () => {
  const now = await bothFaults();
  const { db } = now.venue;
  const locks = vi.spyOn(db, "withWriteLock");
  onTestFinished(() => locks.mockRestore());
  const taken = async () => {
    locks.mockClear();
    for (const code of CODES) await raiseAdvancesElsewhere(db, new Date(), code);
    return locks.mock.calls.length;
  };
  expect(await taken()).toBe(2);
  expect(await taken()).toBe(0);
  for (const { id } of await inTx(now.venue, listOpenIncidents)) {
    const handled = { id, personId: now.venue.adminId, handledAt: new Date() };
    await inTx(now.venue, (tx) => markIncidentHandled(tx, handled));
  }
  expect(await taken()).toBe(0);
  const [bill] = advancesGivenBack(db);
  await on(now).reopen(bill!.orderId);
  await on(now).settled.pay(bill!.orderId, "cash", "9.00");
  expect(advancesGivenBack(db)).toEqual([]);
  expect(await taken()).toBe(0);
});

it("does not raise again what was raised and handled while it waited to write", async () => {
  const { old, now } = await settledOnOldBox("given_back");
  await returnedTo(now, old);
  const { venue } = now;
  const [bill] = advancesGivenBack(venue.db);
  const params = { orderId: bill!.orderId, amount: "10.00", invoice: "NS/1" };
  let go = () => {};
  const waited = new Promise<void>((resolve) => (go = resolve));
  const other = inTx(venue, async (tx) => {
    await waited;
    await recordIncidentOnce(tx, {
      origin: jobOrigin("payment_check"),
      saleId: saleId(bill!.filed),
      error: new AppError("bill.advance_given_back", params),
      severity: "error",
      detectedAt: new Date(),
    });
    const [raised] = await listOpenIncidents(tx);
    const handled = { id: raised!.id, personId: venue.adminId, handledAt: new Date() };
    await markIncidentHandled(tx, handled);
  });
  const check = raiseAdvancesElsewhere(venue.db, new Date(), "bill.advance_given_back");
  go();
  await Promise.all([other, check]);
  expect(await inTx(venue, listOpenIncidents)).toEqual([]);
});

it("keeps the alerts of two bills apart, and the name of the person who marked one handled", async () => {
  const at = await twoTables();
  const { old } = at;
  const party = { dishes: at.dishes, amount: "10.00", invoice: "ticket" } as const;
  const second = await bookedParty(old, "Set dinner", party);
  const paid = [second.advanceSaleId];
  const elsewhere = await on(old).advances.seated(...at.dishes);
  const now = await takeOverOnCopy(old);
  await paidWith(old, at.other, at.payments);
  await paidWith(old, elsewhere, paid);
  await returnedTo(now, old);
  await answerNotPaid(now, at.billId);
  await paidWith(now, at.billId, at.payments);
  expect(await said(now)).toEqual(["bill.advance_used_twice 10.00 NS/1 A/3"]);
  await answerNotPaid(now, second.billId);
  await paidWith(now, second.billId, paid);
  papersGone(now);
  expect((await said(now)).sort()).toEqual([
    "bill.advance_used_twice 10.00 NS/1 A/3",
    "bill.advance_used_twice 10.00 NS/2 A/4",
  ]);

  await on(now).reopen(at.billId);
  await on(now).settled.pay(at.billId, "cash", "10.00");
  expect(await said(now)).toEqual(["bill.advance_used_twice 10.00 NS/2 A/4"]);

  const [alert] = await alertsOn(now);
  const { adminId, db } = now.venue;
  const handled = { id: alert!.id, personId: adminId, handledAt: new Date() };
  expect(await inTx(now.venue, (tx) => markIncidentHandled(tx, handled))).toBe(true);
  await on(now).reopen(second.billId);
  await on(now).settled.pay(second.billId, "cash", "10.00");
  expect(await said(now)).toEqual([]);
  expect(
    db.all(sql`select acknowledged_by as person from incidents where id = ${alert!.id}`),
  ).toEqual([{ person: adminId }]);
});
