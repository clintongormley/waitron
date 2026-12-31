import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { invoiceSeries, outgoingMail, saveSettings } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { insertAttempting } from "@waitron/payments";
import { decimal, workingOrderId as brandWorkingOrderId } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, statusOf, strandedPending } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { printBill } from "./testing/split-after-print-fixture.js";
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

const leftOpen = (workingOrderId: string) => ({
  event: "close_of_day.left_open",
  fields: { workingOrderId, reason: "reopened" },
});

const filedFor = ({ venue }: AdvanceVenue, saleId: string) =>
  venue.db
    .all<{ total: number }>(
      sql`select total from sales where id = ${saleId} or corrects_sale_id = ${saleId}
        order by rowid`,
    )
    .map(({ total }) => total);

it.each([
  ["printed and all sent", "nothing", "before", printedThenReopened, [3000], "30.00"],
  ["printed and all sent", "a dish off", "before", printedThenReopened, [3000, -1000], "20.00"],
  ["printed and all sent", "a dish off", "after", printedThenReopened, [3000, -1000], "20.00"],
  ["paid with a dish on hold", "nothing", "before", paidOneHeldThenReopened, [3000], "30.00"],
  [
    "paid with a dish on hold",
    "a dish off",
    "before",
    paidOneHeldThenReopened,
    [3000, -1000],
    "20.00",
  ],
  [
    "paid with a dish on hold",
    "a dish off",
    "after",
    paidOneHeldThenReopened,
    [3000, -1000],
    "20.00",
  ],
] as const)(
  "leaves open a bill reopened on the box it took over from, %s, with %s after the last copy, its records back %s the close",
  async (_, taken, returned, setUp, filed, agencyHolds) => {
    const old = await provisionOldBox(main.db);
    const billId = await setUp(old);
    const saleId = await on(old).receipts.ownSale(billId);
    const { tabId: another } = await seatedWith(old.venue, "Octopus");
    const now = await takeOverOnCopy(old);
    if (taken !== "nothing") await takeOffCroquettes(old, billId);
    for (const id of [billId, another]) await answerNotPaid(now, id);
    if (returned === "before") await comesBack(old, now);
    const reports = await dailyReports(now);
    const job = await closeDay(now);

    expect(await job.pass()).toBeNull();
    expect(job.stuckBills.current).toEqual([]);
    expect(await reports()).toBe(1);
    expect(await statusOf(now.venue, another)).toBe("placed");
    if (returned === "after") await comesBack(old, now);
    expect(await job.nextMinute()).toBeNull();
    expect(job.logged.filter(({ event }) => event.endsWith("left_open"))).toEqual([
      leftOpen(billId),
    ]);
    expect(await statusOf(now.venue, billId)).toBe("open");
    expect(on(now).reopeningOf(billId).how).toBeNull();
    expect(filedFor(now, saleId)).toEqual(filed);
    const agency = standInAgency();
    await agency.file(now);
    // The other bill's 20.00 is this box's own.
    expect(agency.holds(now)).toBe((Number(agencyHolds) + 20).toFixed(2));
  },
);

/** A table's 30.00 bill printed and not paid, its Croquettes on hold when `held`. */
async function printedNotPaid(box: AdvanceVenue, held: boolean) {
  if (!held) return on(box).printedUnpaid("unserved");
  const party = await seatedWithOneHeld(box.venue, ["Octopus"], "Croquettes");
  expect((await printBill(box.venue, party, party.tabId, true)).status).toBe(200);
  return party;
}

it.each([
  ["with a dish on hold", "nothing", "before", true, [3000], "30.00"],
  ["with a dish on hold", "a dish off", "before", true, [3000, -1000], "20.00"],
  ["with a dish on hold", "a dish off", "after", true, [3000, -1000], "20.00"],
  ["all sent", "nothing", "before", false, [3000], "30.00"],
  ["all sent", "a dish off", "before", false, [3000, -1000], "20.00"],
  ["all sent", "a dish off", "after", false, [3000, -1000], "20.00"],
] as const)(
  "leaves an unpaid bill printed on the box it took over from, %s, with %s after the last copy, its records back %s the close",
  async (_, taken, returned, held, filed, agencyHolds) => {
    const old = await provisionOldBox(main.db);
    const { tabId: billId, partyId } = await printedNotPaid(old, held);
    const saleId = await on(old).receipts.ownSale(billId);
    const { tabId: another } = await seatedWith(old.venue, "Octopus");
    const now = await takeOverOnCopy(old);
    if (taken !== "nothing") {
      await on(old).reopen(billId);
      await takeOffCroquettes(old, billId);
    }
    for (const id of [billId, another]) await answerNotPaid(now, id);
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
        (select count(*) from unpaid_departures where working_order_id = ${billId}) as leftUnpaid
        from parties where id = ${partyId}`),
    ).toEqual({ state: "open", leftUnpaid: 0 });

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
  ["left exactly paid", (box: AdvanceVenue) => on(box).settled.owingTen(), ["Croquettes"]],
  ["emptied", (box: AdvanceVenue) => on(box).printedUnpaid("unserved"), ["Croquettes", "Octopus"]],
] as const)(
  "names under Alerts a bill from the box it took over from, %s by a change here, and files nothing",
  async (_, setUp, cancelled) => {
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
    expect(job.logged).toEqual([leftOpen(billId)]);
    expect(await statusOf(now.venue, billId)).toBe("open");
    expect(filedFor(now, saleId)).toEqual([3000]);
    const at = (await on(now).nextDayClose()).at;
    const alerts = await inTx(now.venue, (tx) =>
      overpaidBillAlertSource(job.stuckBills).read({ tx, now: at }),
    );
    expect(alerts.map(({ key }) => key)).toEqual([`bill.day_close_stuck:${billId}`]);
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

it("leaves open a new bill whose dish came off such a bill, files nothing, and names the new bill", async () => {
  const old = await provisionOldBox(main.db);
  const billId = await printedThenReopened(old);
  const saleId = await on(old).receipts.ownSale(billId);
  const now = await takeOverOnCopy(old);
  await answerNotPaid(now, billId);
  const second = await on(now).moveToNewBill(billId);
  const job = await closeDay(now);

  expect(await job.pass()).toBeNull();

  expect(job.stuckBills.current).toEqual([second]);
  expect(job.logged).toEqual([leftOpen(billId)]);
  expect(await statusOf(now.venue, second)).toBe("open");
  expect(filedFor(now, saleId)).toEqual([3000]);
});

it("leaves open a bill whose receipt's series was retired, as a restore or a change of producer does", async () => {
  const box = await provisionOldBox(main.db);
  const billId = await printedThenReopened(box);
  const saleId = await on(box).receipts.ownSale(billId);
  await main.db.update(invoiceSeries).set({ retiredAt: new Date() });
  const job = await closeDay(box);

  expect(await job.pass()).toBeNull();

  expect(job.stuckBills.current).toEqual([]);
  expect(job.logged).toEqual([leftOpen(billId)]);
  expect(await statusOf(box.venue, billId)).toBe("open");
  expect(filedFor(box, saleId)).toEqual([3000]);
});

it("logs a bill again in the same business day when it is left open for another reason, and once for each", async () => {
  const box = await provisionOldBox(main.db);
  const billId = await printedThenReopened(box);
  // The new bill, still to be issued, makes the day close look again each minute.
  await on(box).moveToNewBill(billId);
  const copied = (mark: number) =>
    main.db.run(sql`update working_orders set before_restore = ${mark} where id = ${billId}`);
  const job = await closeDay(box);

  copied(1);
  for (let look = 0; look < 2; look++) expect(await job.pass()).toBeNull();
  copied(0);
  await main.db.update(invoiceSeries).set({ retiredAt: new Date() });
  for (let look = 0; look < 2; look++) expect(await job.pass()).toBeNull();

  const first = { workingOrderId: billId, reason: "copied_bill_unanswered" };
  expect(job.logged).toEqual([
    { event: "close_of_day.left_open", fields: first },
    leftOpen(billId),
  ]);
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
