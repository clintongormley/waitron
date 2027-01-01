import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { invoiceSeries, outgoingMail, saveSettings } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { insertAttempting } from "@waitron/payments";
import { decimal, workingOrderId as brandWorkingOrderId } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, statusOf, strandedPending } from "./testing/bill-venue.js";
import { print, reopen, steps } from "./testing/bill-steps.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { payInCash, printBill } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);

/** A table's 30.00 bill, all of it at the kitchen, its receipt printed, then reopened. */
async function printedThenReopened(box: AdvanceVenue) {
  const party = await on(box).printedUnpaid("unserved");
  await on(box).reopen(party.tabId);
  return party.tabId;
}

/** A table's 30.00 bill paid in cash with its Croquettes still on hold, then reopened. */
async function paidOneHeldThenReopened(box: AdvanceVenue) {
  const party = await seatedWith(box.venue, "Octopus");
  await addDish(box.venue, party, box.venue.offerFor("Croquettes"), "hold");
  await on(box).settled.pay(party.tabId, "cash", "30.00");
  await on(box).reopen(party.tabId);
  return party.tabId;
}

/** Staff take the Croquettes off the reopened bill and close it: a correction of -10.00. */
async function takeOffCroquettes(box: AdvanceVenue, billId: string) {
  await on(box).onAdvance.cancel(billId, "Croquettes");
  expect((await on(box).onAdvance.close(billId)).status).toBe(200);
}

/** Turns the daily report email on; how many are queued. */
async function dailyReports({ venue }: AdvanceVenue) {
  const { id } = venue.db.get<{ id: string }>(
    sql`select id from persons where email = 'owner@example.test'`,
  )!;
  const doc = { enabled: true, recipientIds: [id] };
  await inTx(venue, (tx) =>
    saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, { doc, expectedRevision: 0, personId: null }),
  );
  return () => venue.db.$count(outgoingMail, eq(outgoingMail.kind, "daily_report"));
}

/** A day close within the hour that a bill it failed on would hold back the report for. */
async function closeDay(box: AdvanceVenue) {
  serveSent(box.venue);
  const stuckBills: { current: readonly string[] } = { current: [] };
  const at = new Date((await on(box).nextDayClose()).at.getTime() - 1_800_000);
  const job = newDayCloseJob(box.venue, { at, stuckBills });
  return { ...job, stuckBills, nextMinute: () => job.pass(new Date(at.getTime() + 60_000)) };
}

const filedFor = ({ venue }: AdvanceVenue, saleId: string) =>
  venue.db
    .all<{ total: number }>(
      sql`select total from sales where id = ${saleId} or corrects_sale_id = ${saleId}
        order by rowid`,
    )
    .map(({ total }) => total);

/** How many receipts the alert for two boxes' corrections or receipts names. */
async function saidTwice({ venue: { db } }: AdvanceVenue) {
  await raiseCorrectedTwice(db, new Date());
  return db.all(sql`select id from incidents where code = 'bill.corrected_twice'`).length;
}

const REOPENED = {
  "printed, all sent": printedThenReopened,
  "paid, a dish on hold": paidOneHeldThenReopened,
};

it.each([
  ["answered", "printed, all sent", "nothing", "before", [3000], "30.00", 0],
  ["answered", "printed, all sent", "a dish off", "before", [3000, -1000], "20.00", 0],
  ["answered", "printed, all sent", "a dish off", "after", [3000, -1000], "20.00", 0],
  ["answered", "paid, a dish on hold", "nothing", "before", [3000, -1000], "20.00", 0],
  ["answered", "paid, a dish on hold", "a dish off", "before", [3000, -1000], "20.00", 0],
  ["answered", "paid, a dish on hold", "a dish off", "after", [3000, -1000, -1000], "10.00", 1],
  ["not answered", "printed, all sent", "nothing", "before", [3000], "30.00", 0],
  ["not answered", "printed, all sent", "a dish off", "before", [3000, -1000], "20.00", 0],
  ["not answered", "printed, all sent", "a dish off", "after", [3000, -1000], "20.00", 0],
  // Its dish on hold stays, as the old box may have served and charged it.
  ["not answered", "paid, a dish on hold", "nothing", "before", [3000], "30.00", 0],
  ["not answered", "paid, a dish on hold", "a dish off", "before", [3000, -1000], "20.00", 0],
  ["not answered", "paid, a dish on hold", "a dish off", "after", [3000, -1000], "20.00", 0],
] as const)(
  "closes a bill reopened on the box it took over from, %s, %s, with %s after the last copy, its records back %s the close",
  async (answered, state, taken, returned, filed, agencyHolds, alerts) => {
    const old = await provisionOldBox(main.db);
    const billId = await REOPENED[state](old);
    const saleId = await on(old).receipts.ownSale(billId);
    const { tabId: another } = await seatedWith(old.venue, "Octopus");
    const now = await takeOverOnCopy(old);
    if (taken !== "nothing") await takeOffCroquettes(old, billId);
    await answerNotPaid(now, another);
    if (answered === "answered") await answerNotPaid(now, billId);
    if (returned === "before") await comesBack(old, now);
    const reports = await dailyReports(now);
    const job = await closeDay(now);

    expect(await job.pass()).toBeNull();
    expect(job.stuckBills.current).toEqual([]);
    expect(await reports()).toBe(1);
    expect(await statusOf(now.venue, another)).toBe("placed");
    if (returned === "after") await comesBack(old, now);
    expect(await job.nextMinute()).toBeNull();
    expect(job.logged.filter(({ event }) => event.endsWith("left_open"))).toEqual([]);
    expect(await statusOf(now.venue, billId)).toBe(state.startsWith("paid") ? "settled" : "placed");
    expect(on(now).reopeningOf(billId).how).toBe("day_close");
    expect(on(now).closedByBox(billId)).not.toEqual([]);
    expect(filedFor(now, saleId)).toEqual(filed);
    expect(await saidTwice(now)).toBe(alerts);
    const agency = standInAgency();
    await agency.file(now);
    // The other bill's 20.00 is this box's own.
    expect(agency.holds(now)).toBe((Number(agencyHolds) + 20).toFixed(2));
  },
);

it.each([
  ["paid", "the same dish", "Croquettes", "before", [3000, -1000], "20.00", 0],
  ["paid", "the other dish", "Octopus", "before", [3000, -1000, -1000], "10.00", 1],
  ["paid", "the same dish", "Croquettes", "after", [3000, -1000, -1000], "10.00", 1],
  ["never paid", "the same dish", "Croquettes", "before", [3000, -1000], "20.00", 0],
  ["never paid", "the same dish", "Croquettes", "after", [3000, -1000, -1000], "10.00", 1],
] as const)(
  "closes a bill %s, the Croquettes off on the old box and %s off here, filing what Print files: %s, records back %s the close",
  async (state, _, dish, returned, filed, agencyHolds, alerts) => {
    const old = await provisionOldBox(main.db);
    const { tabId: billId } = await on(old).printedUnpaid("unserved");
    if (state === "paid") await payInCash(old.venue, billId, "30.00");
    await reopen(old, billId);
    const saleId = await on(old).receipts.ownSale(billId);
    const now = await takeOverOnCopy(old);
    await takeOffCroquettes(old, billId);
    await answerNotPaid(now, billId);
    await on(now).onAdvance.cancel(billId, dish);
    if (returned === "before") await comesBack(old, now);
    const job = await closeDay(now);

    expect(await job.pass()).toBeNull();
    if (returned === "after") await comesBack(old, now);

    expect(job.stuckBills.current).toEqual([]);
    expect(on(now).closedByBox(billId)).toHaveLength(1);
    expect(filedFor(now, saleId)).toEqual(filed);
    expect(await saidTwice(now)).toBe(alerts);
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe(agencyHolds);

    if (returned === "before") return;
    await steps(reopen, print)(now, billId);
    await agency.file(now);
    expect(filedFor(now, saleId)).toEqual([...filed, 1000]);
    expect(agency.holds(now)).toBe("20.00");
  },
);

it("takes a dish on hold added after the receipt off a reopened bill nobody answered for, filing nothing", async () => {
  const old = await provisionOldBox(main.db);
  const billId = await printedThenReopened(old);
  const party = { partyId: on(old).partyOf(billId), tabId: billId };
  await addDish(old.venue, party, old.venue.offerFor("Croquettes"), "hold");
  const now = await takeOverOnCopy(old);

  expect(await (await closeDay(now)).pass()).toBeNull();

  expect(filedHereFor(now, billId)).toEqual([3000]);
  expect(on(now).closedByBox(billId)).toEqual([["Croquettes"]]);
});

it("settles a printed bill nobody answered for, whose payment covers what is left on it", async () => {
  const old = await provisionOldBox(main.db);
  const { tabId: billId } = await on(old).printedUnpaid("unserved");
  await payInCash(old.venue, billId, "20.00");
  await reopen(old, billId);
  const now = await takeOverOnCopy(old);
  await on(now).onAdvance.cancel(billId, "Croquettes");

  expect(await (await closeDay(now)).pass()).toBeNull();

  expect(filedHereFor(now, billId)).toEqual([3000, -1000]);
  expect(await statusOf(now.venue, billId)).toBe("settled");
});

it("leaves open a bill with no receipt that nobody answered for, its receipt then back from the old box", async () => {
  const old = await provisionOldBox(main.db);
  const party = await seatedWith(old.venue, "Octopus", "Croquettes");
  const { tabId: billId } = party;
  const now = await takeOverOnCopy(old);
  await on(old).settled.pay(billId, "cash", "30.00");
  const job = await closeDay(now);

  expect(await job.pass()).toBeNull();

  expect(job.stuckBills.current).toEqual([]);
  expect(await statusOf(now.venue, billId)).toBe("open");
  await comesBack(old, now);
  expect(filedHereFor(now, billId)).toEqual([]);
  expect(await agencyHolds(now)).toBe("30.00");
});

/** A table's 30.00 bill printed and not paid, its Croquettes on hold when `held`. */
async function printedNotPaid(box: AdvanceVenue, held: boolean) {
  if (!held) return on(box).printedUnpaid("unserved");
  const party = await seatedWithOneHeld(box.venue, ["Octopus"], "Croquettes");
  expect((await printBill(box.venue, party, party.tabId, true)).status).toBe(200);
  return party;
}

it.each([
  ["with a dish on hold", "nothing", "before", "answered", [3000, -1000], 2000, "20.00"],
  ["with a dish on hold", "a dish off", "before", "answered", [3000, -1000], 2000, "20.00"],
  ["with a dish on hold", "a dish off", "after", "answered", [3000, -1000, -1000], 2000, "10.00"],
  ["all sent", "nothing", "before", "answered", [3000], 3000, "30.00"],
  ["all sent", "a dish off", "before", "answered", [3000, -1000], 2000, "20.00"],
  ["all sent", "a dish off", "after", "answered", [3000, -1000], 3000, "20.00"],
  ["with a dish on hold", "nothing", "before", "not answered", [3000], 3000, "30.00"],
  ["with a dish on hold", "a dish off", "before", "not answered", [3000, -1000], 2000, "20.00"],
  ["with a dish on hold", "a dish off", "after", "not answered", [3000, -1000], 3000, "20.00"],
  ["all sent", "nothing", "before", "not answered", [3000], 3000, "30.00"],
] as const)(
  "leaves unpaid a bill printed on the box it took over from, %s, with %s after the last copy, its records back %s the close, %s",
  async (dishes, taken, returned, answered, filed, owing, agencyHolds) => {
    const held = dishes !== "all sent";
    const old = await provisionOldBox(main.db);
    const { tabId: billId, partyId } = await printedNotPaid(old, held);
    const saleId = await on(old).receipts.ownSale(billId);
    const { tabId: another } = await seatedWith(old.venue, "Octopus");
    const now = await takeOverOnCopy(old);
    if (taken !== "nothing") {
      await on(old).reopen(billId);
      await takeOffCroquettes(old, billId);
    }
    await answerNotPaid(now, another);
    if (answered === "answered") await answerNotPaid(now, billId);
    if (returned === "before") await comesBack(old, now);
    const reports = await dailyReports(now);
    const job = await closeDay(now);

    expect(await job.pass()).toBeNull();
    expect(job.stuckBills.current).toEqual([]);
    expect(await reports()).toBe(1);
    expect(await statusOf(now.venue, another)).toBe("placed");
    if (returned === "after") await comesBack(old, now);
    expect(await job.nextMinute()).toBeNull();
    expect(await statusOf(now.venue, billId)).toBe("placed");
    expect(
      now.venue.db.get(sql`select state,
        (select amount from unpaid_departures where working_order_id = ${billId}) as leftUnpaid
        from parties where id = ${partyId}`),
      // The table waits for staff to answer.
    ).toEqual({ state: answered === "answered" ? "closed" : "open", leftUnpaid: owing });
    expect(on(now).closedByBox(billId)).toHaveLength(1);
    expect(filedFor(now, saleId)).toEqual(filed);
    const agency = standInAgency();
    await agency.file(now);
    // The other bill's 20.00 is this box's own.
    expect(agency.holds(now)).toBe((Number(agencyHolds) + 20).toFixed(2));
  },
);

/** A table's bill with a card payment whose answer never came. */
async function cardUnderWay({ venue }: AdvanceVenue) {
  const { tabId } = await seatedWith(venue, "Octopus");
  const id = await strandedPending(venue, tabId, 1000);
  const card = { provider: "sumup", paymentRef: id, billPaymentId: id, amount: decimal("10.00") };
  const workingOrderId = brandWorkingOrderId(tabId);
  await inTx(venue, (tx) => insertAttempting(tx, { ...venue.cfg, ...card, workingOrderId }));
}

it.each([
  ["left exactly paid", (box: AdvanceVenue) => on(box).settled.owingTen(), ["Croquettes"], -1000],
  [
    "emptied",
    (box: AdvanceVenue) => on(box).printedUnpaid("unserved"),
    ["Croquettes", "Octopus"],
    -3000,
  ],
] as const)(
  "closes a bill from the box it took over from, %s by a change here, and names it under no alert",
  async (_, setUp, cancelled, filed) => {
    const old = await provisionOldBox(main.db);
    const { tabId: billId } = await setUp(old);
    const saleId = await on(old).receipts.ownSale(billId);
    await on(old).reopen(billId);
    await cardUnderWay(old);
    const now = await takeOverOnCopy(old);
    await answerNotPaid(now, billId);
    for (const dish of cancelled) await on(now).onAdvance.cancel(billId, dish);
    const reports = await dailyReports(now);
    const job = await closeDay(now);

    expect(await job.pass()).toBeNull();
    // Looks only at the card.
    expect(await job.nextMinute()).toBeNull();

    expect(await reports()).toBe(1);
    expect(on(now).reopeningOf(billId).how).toBe("day_close");
    expect(await statusOf(now.venue, billId)).toBe("settled");
    expect(filedFor(now, saleId)).toEqual([3000, filed]);
    expect(job.stuckBills.current).toEqual([]);
  },
);

it("still closes an unpaid bill this box printed after taking over", async () => {
  const old = await provisionOldBox(main.db);
  const now = await takeOverOnCopy(old);
  const { tabId: billId, partyId } = await printedNotPaid(now, true);
  const saleId = await on(now).receipts.ownSale(billId);
  const job = await closeDay(now);

  expect(await job.pass()).toBeNull();

  expect(filedFor(now, saleId)).toEqual([3000, -1000]);
  expect(
    now.venue.db.get(sql`select state,
      (select amount from unpaid_departures where working_order_id = ${billId}) as leftUnpaid
      from parties where id = ${partyId}`),
  ).toEqual({ state: "closed", leftUnpaid: 2000 });
});

it("corrects such a bill, then issues the new bill its dish went to, stopping at neither", async () => {
  const old = await provisionOldBox(main.db);
  const billId = await printedThenReopened(old);
  const saleId = await on(old).receipts.ownSale(billId);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  const second = await on(now).moveToNewBill(billId);
  const job = await closeDay(now);

  expect(await job.pass()).toBeNull();

  expect(job.stuckBills.current).toEqual([]);
  for (const id of [billId, second]) expect(await statusOf(now.venue, id)).toBe("placed");
  expect(filedFor(now, saleId)).toEqual([3000, -1000]);
  expect(filedHereFor(now, second)).toEqual([1000]);
  expect(await agencyHolds(now)).toBe("30.00");
});

it("closes a reopened bill whose receipt's series was retired, as a restore or a change of producer does", async () => {
  const box = await provisionOldBox(main.db);
  const billId = await printedThenReopened(box);
  const saleId = await on(box).receipts.ownSale(billId);
  await main.db.update(invoiceSeries).set({ retiredAt: new Date() });
  const job = await closeDay(box);

  expect(await job.pass()).toBeNull();

  expect(job.stuckBills.current).toEqual([]);
  expect(on(box).reopeningOf(billId).how).toBe("day_close");
  expect(on(box).closedByBox(billId)).toHaveLength(1);
  expect(filedFor(box, saleId)).toEqual([3000]);
});

it("still closes a bill reopened on the box that issued its receipt after taking over", async () => {
  const old = await provisionOldBox(main.db);
  const now = await takeOverOnCopy(old);
  const { tabId: billId } = await on(now).printedUnpaid("unserved");
  const saleId = await on(now).receipts.ownSale(billId);
  await on(now).reopen(billId);
  await on(now).onAdvance.cancel(billId, "Croquettes");
  const job = await closeDay(now);

  expect(await job.pass()).toBeNull();

  expect(on(now).reopeningOf(billId).how).toBe("day_close");
  expect(filedFor(now, saleId)).toEqual([3000, -1000]);
  const agency = standInAgency();
  await agency.file(now);
  expect(agency.holds(now)).toBe("20.00");
});

/** The totals this box issued on the bill itself, and the corrections of them. */
const filedHereFor = ({ venue }: AdvanceVenue, billId: string) =>
  venue.db
    .all<{ total: number }>(
      sql`select s.total from sales s left join sales o on o.id = s.corrects_sale_id
        where coalesce(o.working_order_id, s.working_order_id) = ${billId} order by s.rowid`,
    )
    .map(({ total }) => total);

/** A table's 30.00 bill with no receipt at the last copy, its Croquettes on hold when `held`; the box
 * it was copied from then prints it, takes its 30.00 in cash, or does nothing. Staff on the box that
 * took over answer that nobody paid. */
async function noReceiptAtTheSwitch(held: boolean, after: "printed" | "paid" | "nothing") {
  const old = await provisionOldBox(main.db);
  const party = held
    ? await seatedWithOneHeld(old.venue, ["Octopus"], "Croquettes")
    : await seatedWith(old.venue, "Octopus", "Croquettes");
  const now = await takeOverOnCopy(old);
  if (after === "printed")
    expect((await printBill(old.venue, party, party.tabId, true)).status).toBe(200);
  if (after === "paid") await on(old).settled.pay(party.tabId, "cash", "30.00");
  await answerNotPaid(now, party.tabId);
  return { old, now, billId: party.tabId };
}

/** What the tax agency holds for both boxes. */
async function agencyHolds(now: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(now);
  return agency.holds(now);
}

it.each([
  ["printed", "all sent", false],
  ["printed", "a dish on hold", true],
  ["paid", "all sent", false],
  ["paid", "a dish on hold", true],
] as const)(
  "leaves open a bill the old box %s after the last copy, %s, once its receipt is back",
  async (after, _, held) => {
    const { old, now, billId } = await noReceiptAtTheSwitch(held, after);
    await comesBack(old, now);
    const reports = await dailyReports(now);
    const job = await closeDay(now);

    expect(await job.pass()).toBeNull();
    expect(await job.nextMinute()).toBeNull();

    expect(job.stuckBills.current).toEqual([]);
    expect(await reports()).toBe(1);
    expect(await statusOf(now.venue, billId)).toBe("open");
    expect(filedHereFor(now, billId)).toEqual([]);
    expect(await agencyHolds(now)).toBe("30.00");
  },
);

it.each([
  // Nothing on this box can tell at the close that the old box issued a receipt.
  ["printed", "after", "all sent", false, 3000, "60.00"],
  ["printed", "after", "a dish on hold", true, 2000, "50.00"],
  ["paid", "after", "all sent", false, 3000, "60.00"],
  ["paid", "after", "a dish on hold", true, 2000, "50.00"],
  ["nothing", "before", "all sent", false, 3000, "30.00"],
  ["nothing", "before", "a dish on hold", true, 2000, "20.00"],
] as const)(
  "issues its own receipt for a bill the old box left %s after the last copy, its records back %s the close: %s",
  async (after, returned, _, held, filed, holds) => {
    const { old, now, billId } = await noReceiptAtTheSwitch(held, after);
    if (returned === "before") await comesBack(old, now);

    expect(await (await closeDay(now)).pass()).toBeNull();
    if (returned === "after") await comesBack(old, now);

    expect(filedHereFor(now, billId)).toEqual([filed]);
    expect(await agencyHolds(now)).toBe(holds);
  },
);
