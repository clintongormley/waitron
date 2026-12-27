import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enqueuePrintJob } from "@waitron/printing";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

interface Table {
  dishes: string[];
  deposit: string;
  rest: string;
  off: string;
  full?: true;
}
const TABLE: Table = {
  dishes: ["Salad bowl", "Small plate"],
  deposit: "22.00",
  rest: "3.00",
  off: "Small plate",
};

/** A table with a card deposit that has its own receipt, its rest paid in cash. */
async function paidTable(box: AdvanceVenue, { dishes, deposit, rest, full }: Table) {
  const { advances, receipts } = on(box);
  const billId = await advances.seated(...dishes);
  const depositId = await advances.cardDeposit(billId, deposit, "reader");
  if (full) await chooseFullInvoice(box.venue, billId);
  await advances.payRest(billId, rest);
  const saleId = await receipts.ownSale(billId);
  if (full) {
    // A copy of a full invoice prints only once its original has.
    const { db } = box.venue;
    const [printer] = db.all<{ id: string }>(sql`select id from printers`);
    const original = { saleId, receiptCopy: false };
    await inTx(box.venue, (tx) =>
      enqueuePrintJob(tx, printer!.id, new Uint8Array([1]), null, original),
    );
    db.run(sql`update print_jobs set status = 'done' where sale_id = ${saleId}`);
  }
  return { billId, saleId, depositId };
}

async function reopenAndTakeOff(box: AdvanceVenue, billId: string, dish: string) {
  await on(box).onAdvance.reopen(billId);
  await on(box).onAdvance.cancel(billId, dish);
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
  await reopenAndTakeOff(old, bill.billId, table.off);
  const now = await takeOverOnCopy(old);
  await dayClose(old, 1);
  await comesBack(old, now, daysOn(1));
  await answerNotPaid(now, bill.billId);
  return { now, ...bill };
}

/** Staff give `amount` back of the bill's payment number `nth`, the deposit being the first. */
async function giveBack(box: AdvanceVenue, billId: string, nth: number, amount: string) {
  const payments = box.venue.db.all<{ id: string }>(
    sql`select id from bill_payments where working_order_id = ${billId} order by rowid`,
  );
  const { ok, settled } = on(box);
  ok(await settled.refund(billId, payments[nth]!.id, amount, { overpaid: true }));
}

const isOpen = (box: AdvanceVenue, billId: string) => on(box).reopeningOf(billId).how === null;

const openAlerts = async ({ venue }: AdvanceVenue) =>
  (await inTx(venue, listOpenIncidents)).map(({ code }) => code);

const WINE: Table = {
  dishes: ["Salad", "Bottle of wine"],
  deposit: "20.00",
  rest: "13.00",
  off: "Bottle of wine",
};
// Its VAT split is a cent off the split of 20.00 and of 1.05 together.
const UNEVEN: Table = { ...TABLE, deposit: "21.05", rest: "3.95" };
const FULL: Table = { ...TABLE, full: true };

it.each([
  ["with the bill still open", "a receipt", TABLE, "2.00", "20.00"],
  ["with the bill still open", "two VAT rates", WINE, "9.00", "11.00"],
  ["with the bill still open", "a full invoice", FULL, "2.00", "20.00"],
  ["with the bill still open", "a deposit whose VAT rounds", UNEVEN, "1.05", "20.00"],
  ["after Print and Reopen bill", "a receipt", TABLE, "2.00", "20.00"],
  ["after Print and Reopen bill", "a full invoice", FULL, "2.00", "20.00"],
  ["before the cash, its alert raised", "a receipt", TABLE, "2.00", "20.00"],
])(
  "files a deposit's money given back after an emergency switch, %s: %s",
  async (route, _, table, over, agencyHolds) => {
    const { now, billId, saleId, depositId } = await afterSwitch(table);
    const { onAdvance, ok } = on(now);
    if (route.startsWith("after")) ok(await onAdvance.close(billId));
    if (route.startsWith("before")) {
      await giveBack(now, billId, 0, over);
      const { db, backend, clock, cfg } = now.venue;
      const deps = { db, backend, clock, cfg, admission: testTradingAdmission() };
      await sweepInvoiceCorrections(deps, daysOn(1));
      expect(await openAlerts(now)).toEqual(["invoice_correction.unfinished"]);
      await giveBack(now, billId, 1, table.rest);
    } else {
      await giveBack(now, billId, 1, table.rest);
      if (!isOpen(now, billId)) await onAdvance.reopen(billId);
      await giveBack(now, billId, 0, over);
    }

    const filed = () =>
      [saleId, depositId].map((id) => onAdvance.correctionsAgainst(id).map((row) => row.change));
    const cents = (amount: string) => -Math.round(Number(amount) * 100);
    const expected = [[cents(table.rest)], [cents(over)]];
    expect(filed()).toEqual(expected);
    expect(isOpen(now, billId)).toBe(false);
    expect(await openAlerts(now)).toEqual([]);
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe(agencyHolds);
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
async function swappedOnTheSecondBox() {
  const old = await provisionOldBox(main.db);
  const bill = await paidTable(old, TABLE);
  const second = await takeOverOnCopy(old);
  await reopenAndTakeOff(old, bill.billId, TABLE.off);
  await dayClose(old, 1);
  await comesBack(old, second, daysOn(1));
  await reopenAndTakeOff(second, bill.billId, TABLE.off);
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
  ["a dish was swapped here for one of the same price", swappedHere, "2.00"],
  ["a box before the last closed it, and the last swapped a dish", swappedOnTheSecondBox, "2.00"],
  ["all of it came off the deposit, leaving the bill's own receipt short", null, "5.00"],
])("refuses to close, filing nothing and keeping its alert, when %s", async (_, setUp, card) => {
  const { now, billId, saleId, depositId } = await (setUp?.() ?? afterSwitch(TABLE));
  if (setUp) await giveBack(now, billId, 1, "3.00");
  await giveBack(now, billId, 0, card);

  const { onAdvance } = on(now);
  expect(isOpen(now, billId)).toBe(true);
  expect(await onAdvance.close(billId)).toMatchObject({
    status: 400,
    json: { code: "sale.correction_breakdown_invalid" },
  });
  expect(onAdvance.correctionsAgainst(saleId).map((row) => row.change)).toEqual([-300]);
  expect(onAdvance.correctionsAgainst(depositId)).toEqual([]);
  expect(await openAlerts(now)).toEqual(["invoice_correction.filing_refused"]);
});
