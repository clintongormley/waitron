import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { listOpenIncidents } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { raiseAdvancesElsewhere } from "./bill-refund-alerts.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { guestHistory } from "./guest-order-money.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { chooseFullInvoice, markDelivered } from "./testing/full-invoice-give-back.js";
import { serveLine } from "./testing/serve-line.js";
import { finishTable } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);
const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

interface Table {
  dishes: string[];
  deposits: string[];
  rest: string;
  full?: true;
}
const DISHES = ["Salad bowl", "Small plate"];
const TABLE: Table = { dishes: DISHES, deposits: ["22.00"], rest: "3.00" };

/** A table taking away, its card deposits each on a receipt of their own, its rest paid in cash. */
async function paidTable(box: AdvanceVenue, { dishes, deposits, rest, full }: Table) {
  const { advances, receipts, settled } = on(box);
  const billId = await advances.seatedTakeaway(...dishes);
  const depositIds: string[] = [];
  for (const deposit of deposits)
    depositIds.push(await advances.cardDeposit(billId, deposit, "reader"));
  if (full) await chooseFullInvoice(box.venue, billId);
  const cashId = await settled.pay(billId, "cash", rest);
  const saleId = await receipts.ownSale(billId);
  // A copy of a full invoice goes only once its original has.
  const email = { medium: "email", recipient: "guest@example.test" } as const;
  if (full) await markDelivered(box.venue, saleId, email);
  return { billId, saleId, depositIds, cashId, rest };
}

async function takeOffPlate(box: AdvanceVenue, billId: string) {
  await on(box).onAdvance.reopen(billId);
  await on(box).onAdvance.cancel(billId, "Small plate");
}

const daysOn = (days: number) => new Date(Date.now() + days * 86_400_000);
async function dayClose(box: AdvanceVenue, days: number) {
  const at = daysOn(days);
  expect(await newDayCloseJob(box.venue, { at }).pass()).toBeNull();
}

/** The box that took over a table whose dish was taken off before the last copy, once the old box's
 * day close had corrected the receipt and its records came back. */
async function afterSwitch(table: Table) {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, table);
  await takeOffPlate(old, bill.billId);
  const now = await takeOverOnCopy(old);
  await dayClose(old, 1);
  await comesBack(old, now, daysOn(1));
  await answerNotPaid(now, bill.billId);
  return { now, ...bill };
}

/** Staff give back `amount` of the cash, or all of it. */
async function giveCash(bill: Awaited<ReturnType<typeof afterSwitch>>, amount = bill.rest) {
  const { settled, ok } = on(bill.now);
  ok(await settled.refund(bill.billId, bill.cashId, amount, { overpaid: true }));
}

const cents = (amount: string) => Math.round(Number(amount) * 100);
const isOpen = (box: AdvanceVenue, billId: string) => on(box).reopeningOf(billId).how === null;

const openAlerts = async ({ venue }: AdvanceVenue) =>
  (await inTx(venue, listOpenIncidents)).map(({ code }) => code);

const WINE: Table = { ...TABLE, dishes: [...DISHES, "Wine"], deposits: ["32.00"] };
// Its VAT split is a cent off the split of 20.00 and of 1.05 together.
const UNEVEN: Table = { ...TABLE, deposits: ["21.05"], rest: "3.95" };
const THREE: Table = { ...WINE, deposits: ["7.52", "7.52", "7.52", "10.59"], rest: "1.85" };
const FULL: Table = { ...TABLE, full: true };
const FOOD = { "10.00": 2000 };

it.each([
  ["with the bill still open", "a receipt", TABLE, "2.00", FOOD],
  ["with the bill still open", "two VAT rates", WINE, "2.00", { ...FOOD, "21.00": 1000 }],
  ["with the bill still open", "a full invoice", FULL, "2.00", FOOD],
  ["with the bill still open", "a deposit whose VAT rounds", UNEVEN, "1.05", FOOD],
  ["after Print and Reopen bill", "a receipt", TABLE, "2.00", FOOD],
  ["before the cash, its alert raised", "a receipt", TABLE, "2.00", FOOD],
])(
  "files a deposit's money given back after an emergency switch, %s: %s",
  async (route, _, table, over, byRate) => {
    const bill = await afterSwitch(table);
    const { now, billId, saleId, depositIds } = bill;
    const [depositId] = depositIds as [string];
    const { onAdvance, ok } = on(now);
    const giveDeposit = async () => ok(await onAdvance.refundAdvance(billId, depositId, over));
    if (route.startsWith("after")) ok(await onAdvance.close(billId));
    if (route.startsWith("before")) {
      await giveDeposit();
      const { db, backend, clock, cfg } = now.venue;
      const deps = { db, backend, clock, cfg, admission: testTradingAdmission() };
      await sweepInvoiceCorrections(deps, daysOn(1));
      expect(await openAlerts(now)).toEqual(["invoice_correction.unfinished"]);
      await giveCash(bill);
    } else {
      await giveCash(bill);
      if (!isOpen(now, billId)) await onAdvance.reopen(billId);
      await giveDeposit();
    }

    expect(isOpen(now, billId)).toBe(true);
    ok(await pressClose(now.venue, now.venue.cookie, billId));
    const filed = () =>
      [saleId, depositId].map((id) => onAdvance.correctionsAgainst(id).map((row) => row.change));
    const expected = [[-cents(table.rest)], [-cents(over)]];
    expect(filed()).toEqual(expected);
    expect(onAdvance.filedByRate(billId)).toEqual(byRate);
    expect(isOpen(now, billId)).toBe(false);
    expect(await openAlerts(now)).toEqual([]);
    const agency = standInAgency();
    await agency.file(now);
    const held = Object.values(byRate).reduce((sum, rate) => sum + rate, 0);
    expect(agency.holds(now)).toBe((held / 100).toFixed(2));
    for (const days of [2, 3]) await dayClose(now, days);
    expect(filed()).toEqual(expected);
  },
);

/** Staff order an Octopus, 20.00 too, and take the Salad bowl off. */
async function swapADish(box: AdvanceVenue, billId: string) {
  const party = { partyId: on(box).partyOf(billId), tabId: billId };
  await addDish(box.venue, party, box.venue.offerFor("Octopus"), "fire");
  await on(box).onAdvance.cancel(billId, "Salad bowl");
}

/** A third box, holding a bill whose dish the first took off after its last copy and the second,
 * once the first's records were back, took off too and swapped another. */
async function swappedBefore() {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, TABLE);
  const second = await takeOverOnCopy(old);
  await takeOffPlate(old, bill.billId);
  await dayClose(old, 1);
  await comesBack(old, second, daysOn(1));
  await takeOffPlate(second, bill.billId);
  await swapADish(second, bill.billId);
  const now = await takeOverOnCopy(second, "M");
  await answerNotPaid(now, bill.billId);
  return { now, ...bill };
}

async function swappedHere() {
  const bill = await afterSwitch(TABLE);
  await swapADish(bill.now, bill.billId);
  return bill;
}

it.each([
  ["a dish was swapped here for one of the same price", swappedHere, "3.00", ["2.00"]],
  ["only the box before last had corrected it", swappedBefore, "3.00", ["2.00"]],
  ["all came off the deposit, leaving the bill's own receipt short", TABLE, "0.00", ["5.00"]],
  ["a cent of the cash came off the deposit instead", TABLE, "2.99", ["2.01"]],
  ["three refunds moved more than a cent of VAT", THREE, "1.85", ["1.05", "1.05", "1.05"]],
])("refuses to close, keeping its alerts, when %s", async (_, from, cash, cards) => {
  const bill = await (typeof from === "function" ? from() : afterSwitch(from));
  const { now, billId, saleId, depositIds } = bill;
  const { onAdvance, ok } = on(now);
  if (cash !== "0.00") await giveCash(bill, cash);
  for (const [n, card] of cards.entries())
    ok(await onAdvance.refundAdvance(billId, depositIds[n]!, card));

  expect(isOpen(now, billId)).toBe(true);
  expect(await pressClose(now.venue, now.venue.cookie, billId)).toMatchObject({
    status: 400,
    json: { code: "sale.correction_breakdown_invalid" },
  });
  expect(await onAdvance.close(billId)).toMatchObject({
    status: 400,
    json: { code: "sale.correction_breakdown_invalid" },
  });
  expect(onAdvance.correctionsAgainst(saleId)).toMatchObject([{ change: -cents(bill.rest) }]);
  for (const id of depositIds) expect(onAdvance.correctionsAgainst(id)).toEqual([]);
  expect(await openAlerts(now)).toEqual(cards.map(() => "invoice_correction.filing_refused"));
});

/** Mia's 15.00 table, her booking's 10.00, and another 15.00 table. */
async function miasTable() {
  const old = await provisionOldBox(main.db);
  const dishes = Array<string>(3).fill("Small plate");
  const party = { dishes, amount: "10.00", invoice: "ticket" } as const;
  const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", party);
  return { old, billId, mia: advanceSaleId, other: await on(old).advances.seated(...dishes) };
}
type Booked = Awaited<ReturnType<typeof miasTable>>;

async function takeOff({ venue }: AdvanceVenue, billId: string, advanceSaleId: string) {
  const path = `/api/working-orders/${billId}/booking-payments`;
  const body = { submissionId: randomUUID(), advanceSaleId };
  expect((await send(venue.app, venue.cookie, "POST", path, body)).status).toBe(200);
}

const inBookings =
  (outcome: "given_back" | "kept") =>
  async ({ old: { venue }, mia }: Booked) => {
    const { token } = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    const of = [() => venue, () => token] as const;
    await bookingPaymentCredit(...of).credit([mia], { outcome });
  };

/** Pays the rest of `billId`, 5.00, in cash. */
const payRest = ({ old }: Booked, billId: string) => on(old).settled.pay(billId, "cash", "5.00");

/** The old box closes `billId`, reopens it, takes every dish off, and gives the cash and then
 * `back` of the booking's payment back, the rest kept as a tip. */
async function emptied(at: Booked, billId: string, back: string, tip: string) {
  const { settled, onAdvance, reopen, ok } = on(at.old);
  const cashId = await payRest(at, billId);
  await reopen(billId);
  for (let dish = 0; dish < 3; dish++) await onAdvance.cancel(billId, "Small plate");
  ok(await settled.refund(billId, cashId, "5.00", { overpaid: true }));
  if (back !== "0.00") ok(await onAdvance.refundAdvance(billId, at.mia, back));
  if (tip !== "0.00") ok(await keepAsTip(at.old, billId, tip));
}
const keepAsTip = ({ venue: { app, cookie } }: AdvanceVenue, billId: string, overpaid: string) => {
  const path = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
  return send(app, cookie, "POST", path, { submissionId: randomUUID(), overpaid });
};
/** Staff press the button that closes the bill. */
const close = async (box: AdvanceVenue, billId: string) =>
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));
async function emptiedAndClosed(at: Booked, billId: string, back: string, tip: string) {
  await emptied(at, billId, back, tip);
  await close(at.old, billId);
}
const usedElsewhere = (back: string, tip: string) => (at: Booked) =>
  takeOff(at.old, at.other, at.mia).then(() => emptiedAndClosed(at, at.other, back, tip));
const stillUsed = (at: Booked) =>
  takeOff(at.old, at.other, at.mia).then(() => payRest(at, at.other));
/** The old box takes 4.00 off the other table, which used the payment, and gives it back. */
async function discounted(at: Booked) {
  await stillUsed(at);
  await on(at.old).reopen(at.other);
  await on(at.old).onAdvance.discount(at.other, "Small plate", "4.00");
  on(at.old).ok(await on(at.old).onAdvance.refundAdvance(at.other, at.mia, "4.00"));
  await close(at.old, at.other);
}

/** Mia's bill still open on the spare with her 10.00 on it, once the old box, which had done `act`
 * after the last copy, sent its records back. The payment went on her bill `before` that copy or after it. */
async function backWhileOpen(act: (at: Booked) => Promise<unknown>, before = false) {
  const at = await miasTable();
  const { old, billId, mia } = at;
  if (before) await takeOff(old, billId, mia);
  const now = await takeOverOnCopy(old);
  await act(at);
  await answerNotPaid(now, billId);
  if (!before) await takeOff(now, billId, mia);
  expect(await returnedTo(now, old)).not.toContain(false);
  return { now, billId, mia };
}

/** A minute before the switch, so after the last copy it was made on. */
async function justBefore(act: () => Promise<unknown>) {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 60_000 });
  await act().finally(() => vi.useRealTimers());
}

const givenBack = inBookings("given_back");
const OLD_BOX: [string, (at: Booked) => Promise<unknown>, asks: string, before?: true][] = [
  ["gave it back in Bookings", givenBack, "15.00"],
  ["gave it back before the switch", (at) => justBefore(() => givenBack(at)), "15.00"],
  ["used it, then gave it back", usedElsewhere("10.00", "0.00"), "15.00"],
  [
    "gave it back off this bill",
    (at) => emptiedAndClosed(at, at.billId, "10.00", "0.00"),
    "15.00",
    true,
  ],
  ["did nothing", async () => {}, "5.00"],
  ["kept it in Bookings", inBookings("kept"), "5.00"],
  ["used it, then kept it as a tip", usedElsewhere("0.00", "10.00"), "5.00"],
  ["used it, gave 4.00 back and kept a tip", usedElsewhere("4.00", "6.00"), "9.00"],
  ["used it and gave 4.00 back", discounted, "9.00"],
  ["used it", stillUsed, "5.00"],
];
it.each(OLD_BOX)(
  "asks, on an open bill, for what a booking's 10.00 no longer pays when the old box %s",
  async (how, act, asks, before) => {
    const { now, billId } = await backWhileOpen(act, before);
    const { onAdvance, settled, billOf } = on(now);
    const left = (15 - Number(asks)).toFixed(2);
    const elsewhere = act === discounted || act === stillUsed;
    expect(await onAdvance.balance(billId)).toMatchObject({
      outstanding: asks,
      overpaid: "0.00",
      payments: [{ left, givenBack: act === discounted ? "4.00" : "0.00" }],
    });
    expect(await inTx(now.venue, (tx) => readFindBill(tx, billId))).toMatchObject({
      stillOwed: asks,
    });
    await settled.pay(billId, "cash", asks);
    const kept = how.includes("kept");
    expect(billOf(billId).status).toBe(kept ? "open" : "settled");
    if (kept) await onAdvance.print(billId);
    const { db } = now.venue;
    for (const code of ["bill.advance_used_twice", "bill.advance_given_back"] as const)
      await raiseAdvancesElsewhere(db, new Date(), code);
    expect(await openAlerts(now)).toEqual(elsewhere ? ["bill.advance_used_twice"] : []);
    const agency = standInAgency();
    await agency.file(now);
    // Both boxes used the 6.00 left on an 11.00 table, or the 10.00 on a 15.00 one.
    expect(agency.holds(now)).toBe(elsewhere ? "20.00" : "15.00");
  },
);

describe.each(["paid, then printed", "printed, not paid"])("a bill %s and reopened", (first) => {
  it.each(OLD_BOX)("says the same in Bills as in Pay when the old box %s", async (...row) => {
    const [, act, asks, before] = row;
    const { now, billId } = await backWhileOpen(act, before);
    const { onAdvance, settled, reopen, billOf, ok } = on(now);
    const seen: { when: string; pay: string; bills: string }[] = [];
    const look = async (when: string) => {
      const { outstanding: pay } = await onAdvance.balance(billId);
      // Bills lists no settled bill.
      const listed = billOf(billId).status !== "settled";
      const bill = listed && (await inTx(now.venue, (tx) => readFindBill(tx, billId)));
      seen.push({ when, pay, bills: bill ? bill.stillOwed : pay });
    };
    await look("open");
    if (first !== "printed, not paid") await settled.pay(billId, "cash", asks);
    await look("before Print");
    if (billOf(billId).status === "open") await onAdvance.print(billId);
    await look("printed");
    await reopen(billId);
    await look("reopened");
    ok(await onAdvance.close(billId));
    await look("printed again");
    expect(seen).toEqual(seen.map((at) => ({ ...at, bills: at.pay })));
  });
});

/** The old box asks for `back` of a card deposit and hears no answer, which goes through. Both boxes
 * then learn of it, the old one keeps the rest as a tip and closes, and its records are back. */
async function unheardRefund(back: string, tip: string, before = false) {
  const old = await provisionOldBox(main.db);
  const billId = await on(old).advances.seated("Small plate", "Small plate", "Small plate");
  const mia = await on(old).advances.cardDeposit(billId, "10.00", "reader");
  const refund = async () => {
    old.venue.card.scriptNextRefund({ made: "completed", answer: "throw" });
    await emptied({ old, billId, mia, other: "" }, billId, back, "0.00");
  };
  if (before) await refund();
  const now = await takeOverOnCopy(old);
  if (!before) {
    await justBefore(refund);
    await answerNotPaid(now, billId);
  }
  await returnedTo(now, old);
  for (const { venue } of [now, old])
    await recoverTenderRefunds({
      ...venue,
      admission: testTradingAdmission(),
      refundProviderFor: async () => venue.card,
    });
  if (tip !== "0.00") on(old).ok(await keepAsTip(old, billId, tip));
  expect((await pressClose(old.venue, old.venue.cookie, billId)).status).toBe(200);
  await returnedTo(now, old);
  return on(now).onAdvance.balance(billId);
}

it.each([
  ["10.00", "0.00", "15.00"],
  ["4.00", "6.00", "9.00"],
])(
  "counts %s given back to a card just before the switch, which completed only here",
  async (back, tip, asks) => expect((await unheardRefund(back, tip)).outstanding).toBe(asks),
);

it("counts once a card refund the last copy held waiting, its correction here not filed", async () =>
  expect((await unheardRefund("10.00", "0.00", true)).payments).toMatchObject([
    { left: "0.00", givenBack: "0.00" },
    { applied: "5.00" },
  ]));

const SLOW = "the old box, before the last copy, with this box's clock a minute behind,";
it.each(["the old box, before the last copy,", SLOW, "this box"])(
  "still counts the 6.00 left of a payment once %s gave 4.00 of it back",
  async (by) => {
    const old = await provisionOldBox(main.db);
    const billId = await on(old).advances.seated("Small plate", "Small plate", "Small plate");
    await on(old).advances.advance(billId, "10.00");
    await on(old).settled.pay(billId, "cash", "5.00");
    // The 5.00 in cash first, then 4.00 of the payment.
    const giveBack = async (box: AdvanceVenue) =>
      on(box).advances.giveBack(await on(box).receipts.ownSale(billId), "9.00");
    if (by !== "this box") await giveBack(old);
    const copied = async () => void (now = await takeOverOnCopy(old));
    let now!: AdvanceVenue;
    await (by === SLOW ? justBefore(copied) : copied());
    const { db, cfg, adminId } = now.venue;
    if (by === "this box") await giveBack(now);
    const [was, is] = [old.venue.cfg.nodeId, cfg.nodeId];
    // An earlier planned switch there and back.
    for (const [rowid, from, to] of [[-2, was, is] as const, [-1, is, was] as const])
      db.run(sql`insert into handover_activations (rowid, operation_id, scenario, source_node_id,
        destination_node_id, evidence, person_id, activated_at) values (${rowid}, ${randomUUID()},
        'controlled', ${from}, ${to}, '{}', ${adminId}, ${`2026-01-0${rowid + 3}T10:00:00.000Z`})`);
    await on(now).reopen(billId);
    expect(await on(now).onAdvance.balance(billId)).toMatchObject({
      outstanding: "0.00",
      payments: [{ left: "6.00", givenBack: "0.00" }, { applied: "5.00" }],
    });
    expect(await inTx(now.venue, (tx) => readFindBill(tx, billId))).toMatchObject({
      stillOwed: "0.00",
    });
  },
);

/** Mia's served bill on the spare, whose 5.00 was paid before the old box's correction came back. */
async function closedTooSoon(act: (at: Booked) => Promise<unknown>) {
  const at = await miasTable();
  const { old, billId, mia } = at;
  const now = await takeOverOnCopy(old);
  await act(at);
  await answerNotPaid(now, billId);
  await takeOff(now, billId, mia);
  await on(now).settled.pay(billId, "cash", "5.00");
  expect(await returnedTo(now, old)).not.toContain(false);
  const { reopen, onAdvance, ok } = on(now);
  const party = { partyId: on(now).partyOf(billId), tabId: billId };
  const serve = async (...lines: number[]) => {
    for (const no of lines) await inTx(now.venue, (tx) => serveLine(tx, now.venue.cfg, billId, no));
  };
  const reopenAndPrint = () => reopen(billId).then(async () => ok(await onAdvance.close(billId)));
  const agency = standInAgency();
  const filed = () => agency.file(now).then(() => agency.holds(now));
  return { now, billId, party, serve, reopenAndPrint, filed };
}
const EARLY = OLD_BOX.filter(([how]) => /(gave|kept) it (back )?in Bookings/.test(how));

it.each(OLD_BOX.filter(([, , , before]) => !before))(
  "says the same in Bills as in Pay after Reopen bill when the 5.00 was paid before hearing the old box %s",
  async (...[, act]) => {
    const { now, billId } = await closedTooSoon(act);
    await on(now).reopen(billId);
    const { outstanding } = await on(now).onAdvance.balance(billId);
    const [one, list] = await inTx(now.venue, async (tx) => [
      await readFindBill(tx, billId),
      await readFindBills(tx, {
        q: "",
        page: 0,
        sort: { key: "openedAt", direction: "ascending" },
      }),
    ]);
    const listed = list.rows.find((row) => row.workingOrderId === billId);
    expect([one?.stillOwed, listed?.stillOwed]).toEqual([outstanding, outstanding]);
  },
);

/** What the box says of each payment of the bill it no longer counts there, to staff and to guests. */
async function notCounted(box: AdvanceVenue, billId: string) {
  return inTx(box.venue, async (tx) => {
    const balance = await readBillBalance(tx, billId, { now: null });
    const { history } = await guestHistory(tx, balance, {});
    const [staff, guests] = [balance.payments, history.payments].map((payments) =>
      payments.map((payment) => payment.notCounted),
    );
    expect(guests).toEqual(staff);
    return staff;
  });
}

it.each(OLD_BOX.filter(([, , , before]) => !before))(
  "names, only once reopened, what of the 10.00 no longer counts here when the old box %s",
  async (how, act) => {
    const { now, billId } = await closedTooSoon(act);
    const { reopen, onAdvance, settled } = on(now);
    expect(await notCounted(now, billId)).toEqual([undefined, undefined]);
    await reopen(billId);
    const away = /^(gave it back|did nothing|used it, then gave)/.test(how)
      ? undefined
      : how.includes("4.00")
        ? "6.00"
        : "10.00";
    expect(await notCounted(now, billId)).toEqual([away, undefined]);
    const { outstanding } = await onAdvance.balance(billId);
    if (!away) return;
    expect(outstanding).toBe("10.00");
    await settled.pay(billId, "cash", outstanding);
    expect(await notCounted(now, billId)).toEqual([away, undefined, undefined]);
  },
);

it("counts all that is left of a payment once this box's give-back took its receipt to nothing", async () => {
  const old = await provisionOldBox(main.db);
  const { advances, settled } = on(old);
  const billId = await advances.seated("Small plate", "Small plate", "Small plate");
  await advances.advance(billId, "10.00");
  await settled.pay(billId, "cash", "5.00");
  await advances.giveBack(await on(old).receipts.ownSale(billId), "9.00");
  expect(await notCounted(old, billId)).toEqual([undefined, undefined]);
  await on(old).reopen(billId);
  expect(await on(old).onAdvance.balance(billId)).toMatchObject({
    alreadyRefunded: "9.00",
    outstanding: "0.00",
  });
  expect(await notCounted(old, billId)).toEqual([undefined, undefined]);
});

it("counts a payment the old box kept on a bill printed and not paid, until it is reopened", async () => {
  const { now, billId } = await backWhileOpen(inBookings("kept"));
  const { onAdvance, reopen, ok } = on(now);
  await onAdvance.print(billId);
  expect(await onAdvance.balance(billId)).toMatchObject({ received: "10.00", outstanding: "5.00" });
  expect(await notCounted(now, billId)).toEqual([undefined]);
  await reopen(billId);
  expect(await onAdvance.balance(billId)).toMatchObject({ received: "0.00", outstanding: "15.00" });
  expect(await notCounted(now, billId)).toEqual(["10.00"]);
  ok(await onAdvance.close(billId));
});

it("says the same in Bills as in Pay after Reopen bill when the bill took less than was booked", async () => {
  const box = await provisionOldBox(main.db);
  const party = { dishes: ["Small plate"], amount: "10.00", invoice: "ticket" } as const;
  const { billId, advanceSaleId } = await bookedParty(box, "Set dinner", party);
  await takeOff(box, billId, advanceSaleId);
  on(box).ok(await keepAsTip(box, billId, "5.00"));
  await close(box, billId);
  await on(box).reopen(billId);
  expect((await on(box).onAdvance.balance(billId)).outstanding).toBe("0.00");
  const bill = await inTx(box.venue, (tx) => readFindBill(tx, billId));
  expect(bill).toMatchObject({ total: "5.00", paid: "5.00", stillOwed: "0.00" });
});

it("asks in Bills, as in Pay, for a saved dish sent after staff kept a booking payment's difference", async () => {
  const box = await provisionOldBox(main.db);
  const party = { dishes: Array<string>(3).fill("Small plate"), amount: "25.00" };
  const { billId, advanceSaleId } = await bookedParty(box, "Set dinner", party);
  const { draft, submit } = on(box).receipts;
  const partyId = on(box).partyOf(billId);
  const saved = await draft(partyId, billId, box.offerFor("Small plate"));
  await takeOff(box, billId, advanceSaleId);
  on(box).ok(await keepAsTip(box, billId, "10.00"));
  on(box).ok(await submit(partyId, billId, saved));
  expect((await on(box).onAdvance.balance(billId)).outstanding).toBe("5.00");
  const bill = await inTx(box.venue, (tx) => readFindBill(tx, billId));
  expect(bill).toMatchObject({ total: "20.00", paid: "15.00", stillOwed: "5.00" });
});

it.each(EARLY)("frees the table by Finish table first when the old box %s", async (...[, act]) => {
  const { now, party, serve, reopenAndPrint, filed } = await closedTooSoon(act);
  await serve(1, 2, 3);
  await finishTable(now.venue, party);
  await reopenAndPrint();
  expect(await filed()).toBe("15.00");
});

it.each(EARLY)("frees the table after Reopen and Print when the old box %s", async (...[, act]) => {
  const { now, billId, serve, reopenAndPrint, filed } = await closedTooSoon(act);
  const { app, cookie, db, adminId } = now.venue;
  const path = closeWithoutPayingPath(billId);
  const read = () => send(app, cookie, "GET", path);
  const nothing = { status: 409, json: { code: "bill.nothing_outstanding" } };
  const unserved = (count: number) => ({
    status: 409,
    json: {
      code: "bill.unserved_dishes",
      params: { canStop: false, dishes: Array(count).fill({ released: expect.any(Boolean) }) },
    },
  });
  expect(await read()).toMatchObject(nothing); // Closed, it owes nothing.
  await reopenAndPrint();
  expect(await read()).toMatchObject(unserved(3));
  await serve(1);
  expect(await read()).toMatchObject(unserved(2));
  await serve(2, 3);
  const records = fiscalRecordCount(now.venue);
  const { json: view } = await read();
  const money = { served: { total: "15.00" }, paid: "5.00", unpaid: "10.00", refusal: null };
  const payments = [{ method: "cash", amount: "5.00" }];
  expect(view).toMatchObject({ ...money, payments, needs: ["sale.void"] });
  const asked = { ...(await cancelBillRequest(db, billId, view.shown)), ending: "unpaid" };
  const press = (by = {}) => send(app, cookie, "POST", path, { ...asked, ...by });
  expect((await press()).json).toMatchObject({ params: { permission: "sale.void" } });
  expect((await press({ override: { personId: adminId, pin: "1234" } })).json).toMatchObject({
    state: "closed",
    departures: [{ amount: "10.00" }],
  });
  expect(fiscalRecordCount(now.venue)).toBe(records);
  expect(await read()).toMatchObject(nothing); // Left unpaid already.
  expect(await filed()).toBe("15.00");
});

/** This box has 5.00 of the 10.00 kept as a tip, or given back outside Waitron, on a 5.00 meal. */
const MORE_THAN_THE_MEAL = {
  kept: (now: AdvanceVenue, billId: string) => keepAsTip(now, billId, "5.00"),
  "given back": async (now: AdvanceVenue, billId: string) => {
    const { id } = (await on(now).onAdvance.balance(billId)).payments[0]!;
    return on(now).settled.refund(billId, id, "5.00", { overpaid: true, outside: true });
  },
};
it.each([
  ["kept", "closed"],
  ["kept", "open"],
  ["given back", "closed"],
  ["given back", "open"],
] as const)(
  "files the meal once when 5.00 of a payment was %s here and the old box gave it all back, the bill %s",
  async (rest, state) => {
    const old = await provisionOldBox(main.db);
    const party = { dishes: ["Small plate"], amount: "10.00", invoice: "ticket" } as const;
    const { billId, advanceSaleId: mia } = await bookedParty(old, "Set dinner", party);
    const now = await takeOverOnCopy(old);
    await answerNotPaid(now, billId);
    await takeOff(now, billId, mia);
    const { ok, onAdvance, settled, reopen, billOf } = on(now);
    ok(await MORE_THAN_THE_MEAL[rest](now, billId));
    if (state === "closed") await close(now, billId);
    await givenBack({ old, billId, mia, other: "" });
    expect(await returnedTo(now, old)).not.toContain(false);
    if (state === "closed") await reopen(billId);

    // The meal's 5.00, and the 5.00 of the payment that left twice.
    expect(await onAdvance.balance(billId)).toMatchObject({
      outstanding: "10.00",
      payments: [{ left: "-5.00" }],
    });
    const bill = await inTx(now.venue, (tx) => readFindBill(tx, billId));
    expect(bill).toMatchObject({ stillOwed: "10.00" });
    await settled.pay(billId, "cash", "10.00");
    expect(billOf(billId).status).toBe("settled");
    expect(await onAdvance.balance(billId)).toMatchObject({ outstanding: "0.00" });
    const records = fiscalRecordCount(now.venue);
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe("5.00");

    await reopen(billId);
    await close(now, billId);
    expect(fiscalRecordCount(now.venue)).toBe(records);
  },
);

const CLOSED = { deposit: "10.00", by: "cash", cash: "5.00" };
it.each([
  ["2.00 went back", CLOSED, "2.00", null, ["cash 3.00", "cash 10.00"], "13.00", "2.00"],
  ["5.00 went back", CLOSED, "5.00", null, ["cash 10.00"], "10.00", "5.00"],
  [
    "Give money back took the deposit's receipt to nothing",
    { deposit: "4.00", by: "cash", cash: "11.00" },
    "3.00",
    "10.00",
    ["cash 2.00"],
    "2.00",
    "3.00",
  ],
  [
    "4.00 of a 5.00 give-back went back, its correction not filed",
    { deposit: "4.00", by: "card", cash: "6.00" },
    "2.00",
    "5.00",
    ["cash 4.00", "card 4.00"],
    "8.00",
    "2.00",
  ],
])(
  "adds up what a closed bill's payments still count for once %s",
  async (_, { deposit, by, cash }, refunded, givenBack, rows, paid, unpaid) => {
    const box = await provisionOldBox(main.db);
    const { app, cookie, cfg } = box.venue;
    const { advances, settled, receipts, ok } = on(box);
    const plates = (cents(deposit) + cents(cash)) / 500;
    const billId = await advances.seated(...Array<string>(plates).fill("Small plate"));
    if (by === "card") await advances.cardDeposit(billId, deposit, "reader");
    else await advances.advance(billId, deposit);
    const cashId = await settled.pay(billId, "cash", cash);
    for (let no = 1; no <= plates; no++)
      await inTx(box.venue, (tx) => serveLine(tx, cfg, billId, no));
    ok(await settled.refund(billId, cashId, refunded));
    if (givenBack !== null) await advances.giveBack(await receipts.ownSale(billId), givenBack);
    const { json } = await send(app, cookie, "GET", closeWithoutPayingPath(billId));
    const payments = rows.map((row) => {
      const [method, amount] = row.split(" ");
      return { method, amount };
    });
    expect(json).toMatchObject({ payments, paid, unpaid });
  },
);
