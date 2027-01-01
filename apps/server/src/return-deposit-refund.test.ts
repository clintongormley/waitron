import { expect, it } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { chooseFullInvoice, markDelivered } from "./testing/full-invoice-give-back.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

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

const FOOD_AND_WINE = { ...FOOD, "21.00": 1000 };
it.each<
  [string, Table | (() => ReturnType<typeof afterSwitch>), string, string[], number[], object]
>([
  ["a dish was swapped here for one of the same price", swappedHere, "3.00", ["2.00"], [], FOOD],
  ["only the box before last had corrected it", swappedBefore, "3.00", ["2.00"], [], FOOD],
  [
    "all came off the deposit, leaving the bill's own receipt short",
    TABLE,
    "0.00",
    ["5.00"],
    [300],
    FOOD,
  ],
  ["a cent of the cash came off the deposit instead", TABLE, "2.99", ["2.01"], [1], FOOD],
  [
    "three refunds moved more than a cent of VAT",
    THREE,
    "1.85",
    ["1.05", "1.05", "1.05"],
    [],
    FOOD_AND_WINE,
  ],
])("closes at what it says, with no alert, when %s", async (_, from, cash, cards, own, byRate) => {
  const bill = await (typeof from === "function" ? from() : afterSwitch(from));
  const { now, billId, saleId, depositIds } = bill;
  const { onAdvance, ok } = on(now);
  if (cash !== "0.00") await giveCash(bill, cash);
  for (const [n, card] of cards.entries())
    ok(await onAdvance.refundAdvance(billId, depositIds[n]!, card));

  expect(isOpen(now, billId)).toBe(true);
  ok(await pressClose(now.venue, now.venue.cookie, billId));
  expect(isOpen(now, billId)).toBe(false);
  const changes = (id: string) => onAdvance.correctionsAgainst(id).map(({ change }) => change);
  expect(changes(saleId)).toEqual([-cents(bill.rest), ...own]);
  expect(depositIds.map(changes)).toEqual(
    depositIds.map((_id, n) => (cards[n] === undefined ? [] : [-cents(cards[n])])),
  );
  expect(onAdvance.filedByRate(billId)).toEqual(byRate);
  expect(await openAlerts(now)).toEqual([]);
});
