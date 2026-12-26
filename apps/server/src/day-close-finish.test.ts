import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { DAY_CLOSE_REASON, listAdjustmentReasons } from "@waitron/adjustments";
import {
  billPayments,
  collectionSchedule,
  readVenueClock,
  ticketItems,
  withTransaction,
  workingOrderLines,
} from "@waitron/db";
import { seedNode, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, businessDayAt } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { closeOfDayConfig } from "./close-of-day.js";
import { freeTableAtClose } from "./day-close-finish.js";
import { createRotatingFileSink } from "./log-file.js";
import { createLogger } from "./logger.js";
import { outstandingBills } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  refundCashAsManager,
  seatedHeldWith,
  seatedWith,
  strandedPending,
  takeCashContribution,
  takeContribution,
} from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import {
  collectedAt,
  heldCounterOrder,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { recordDates } from "./testing/later-sale-date-fixture.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { payInCash, printBill, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;
let counterZone: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
    counterZone = (
      await inTx(advanceVenue.venue, (tx) =>
        offerProducts(tx, { zone: "counter", orderStart: "counter" }),
      )
    ).zoneId;
  },
});

const venue = () => advanceVenue.venue;
const steps = dayCloseReopenedSteps(() => advanceVenue);
const { settled, receipts, ok, nextDayClose, reopen, reopeningOf, moveToNewBill } = steps;

// The day close passes over a bill a restore marked, so no test's bill reaches the next test's pass.
afterEach(() => inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

const job = async (emailing = false) =>
  newDayCloseJob(venue(), { at: (await nextDayClose()).at, emailing });

async function closeDay(emailing = false) {
  expect(await (await job(emailing)).pass()).toBeNull();
}

/** A table with an Octopus (20.00) sent, and served unless told, and Croquettes (10.00) on
 * hold. */
async function heldCroquettes(served = true) {
  const party = await seatedWith(venue(), "Octopus");
  if (served) serveSent(venue(), party.tabId);
  await addDish(venue(), party, venue().offerFor("Croquettes"), "hold");
  return party;
}

/** The same table with its 30.00 bill printed, `cash` taken on it. */
async function printedHeld(cash?: string): Promise<string> {
  const party = await heldCroquettes();
  ok(await printBill(venue(), party, party.tabId, true));
  if (cash !== undefined) await storeCash(venue(), party.tabId, cash);
  return party.tabId;
}

/** A Counter order of one 18.00 Torte, sent, its receipt issued. */
async function printedCounterOrder(): Promise<string> {
  const id = await sentCounterOrder(venue(), counterZone, [TORTE]);
  const { db, backend, clock, cfg, operatorId } = venue();
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  await issueOrderInvoice(deps, cfg, id, operatorId);
  return id;
}

/** Every sale and correction the bill has, in cents, oldest first. */
const filed = (billId: string) =>
  venue()
    .db.all<{ total: number }>(
      sql`select total from sales where working_order_id = ${billId} or corrects_sale_id in
        (select id from sales where working_order_id = ${billId}) order by rowid`,
    )
    .map(({ total }) => total);

const leftUnpaid = (billId: string) =>
  venue().db.all(sql`select amount, reason, recorded_by as recordedBy, authorized_by as approvedBy,
      source, device_id as device from unpaid_departures where working_order_id = ${billId}`);

const LEFT = (amount: number) => [
  {
    amount,
    reason: DAY_CLOSE_REASON.names.es,
    recordedBy: null,
    approvedBy: null,
    source: "business_day_close",
    device: null,
  },
];

async function standing(billId: string) {
  const { at } = await nextDayClose();
  const over = await inTx(venue(), async (tx) =>
    outstandingBills(tx, await readVenueClock(tx), at),
  );
  return {
    status: steps.billOf(billId).status,
    filed: filed(billId),
    left: leftUnpaid(billId),
    overpaid: over.find(({ bill }) => bill === billId)?.cents ?? 0,
  };
}

/** What a second look, or a later pass, could add. */
const everything = () =>
  Object.fromEntries(
    [
      "working_orders",
      "working_order_lines",
      "bill_payments",
      "bill_reopenings",
      "unpaid_departures",
      "sales",
      "verifactu_records",
      "print_jobs",
      "invoice_deliveries",
      "ticket_items",
    ].map((table) => [table, venue().db.all(sql.raw(`select * from ${table} order by rowid`))]),
  );

describe("the day close on a bill still owing", () => {
  it.each<[string, () => Promise<string>, number[], number, string]>([
    [
      "a table with a dish on hold",
      async () => (await heldCroquettes()).tabId,
      [2000],
      2000,
      "20.00",
    ],
    [
      "a table that paid 5.00",
      async () => {
        const { tabId } = await seatedWith(venue(), "Octopus", "Croquettes");
        await storeCash(venue(), tabId, "5.00");
        return tabId;
      },
      [3000],
      2500,
      "25.00",
    ],
    [
      "a sent Counter order that paid 5.00",
      async () => {
        const id = await sentCounterOrder(venue(), counterZone, [TORTE]);
        await storeCash(venue(), id, "5.00");
        return id;
      },
      [1800],
      1300,
      "13.00",
    ],
    ["a printed 30.00 with a dish on hold", () => printedHeld(), [3000, -1000], 2000, "20.00"],
    ["the same with 5.00 paid", () => printedHeld("5.00"), [3000, -1000], 1500, "15.00"],
    [
      "a printed 30.00, every dish sent",
      async () => (await steps.printedUnpaid()).tabId,
      [3000],
      3000,
      "30.00",
    ],
  ])(
    "leaves it unpaid, and paying the next day files nothing more: %s",
    async (_, setUp, sales, owed, pays) => {
      const billId = await setUp();

      await closeDay();

      expect(await standing(billId)).toEqual({
        status: "placed",
        filed: sales,
        left: LEFT(owed),
        overpaid: 0,
      });
      const after = everything();
      await closeDay();
      expect(everything()).toEqual(after);

      await payInCash(venue(), billId, pays);
      expect(await standing(billId)).toEqual({
        status: "settled",
        filed: sales,
        left: LEFT(owed),
        overpaid: 0,
      });
    },
  );
});

it.each([
  ["20.00", 0],
  ["25.00", 500],
])(
  "settles a printed 30.00 with %s paid once its held dish is off, listing what is over",
  async (cash, overpaid) => {
    const billId = await printedHeld(cash);

    await closeDay();

    const closed = { status: "settled", filed: [3000, -1000], left: [], overpaid };
    expect(await standing(billId)).toEqual(closed);
    expect(reopeningOf(billId)).toMatchObject({ how: "day_close", closedBy: null });
    const after = everything();
    await closeDay();
    expect(everything()).toEqual(after);
  },
);

it.each([
  ["nothing", undefined, "placed", 1900, 0],
  ["19.00", "19.00", "settled", 0, 0],
  ["21.00", "21.00", "settled", 0, 200],
])(
  "keeps the whole of a printed bill's 4.00 off when a dish never sent comes off, %s paid",
  async (_, cash, status, owed, overpaid) => {
    const party = await seatedWith(venue(), "Octopus", "Small beer");
    await addDish(venue(), party, venue().offerFor("Croquettes"), "hold");
    await settled.billDiscount(party.tabId, "4.00");
    ok(await printBill(venue(), party, party.tabId, true));
    if (cash !== undefined) await storeCash(venue(), party.tabId, cash);

    await closeDay();

    expect(await standing(party.tabId)).toEqual({
      status,
      filed: [2900, -1000],
      left: owed === 0 ? [] : LEFT(owed),
      overpaid,
    });
    const vat = venue().db.all<{ vat: string }>(sql`select vat_breakdown as vat from sales
      where working_order_id = ${party.tabId} or corrects_sale_id in
        (select id from sales where working_order_id = ${party.tabId}) order by rowid`);
    expect(vat.map(({ vat }) => JSON.parse(vat) as unknown)).toMatchObject([
      [{ rate: "10.00", base: "26.36", tax: "2.64" }],
      [{ rate: "10.00", base: "-9.09", tax: "-0.91" }],
    ]);
  },
);

it("leaves unpaid what a paid bill owes for a dish added while it was reopened", async () => {
  const { partyId, tabId } = await settled.settledCardBill();
  await reopen(tabId);
  await addDish(venue(), { partyId, tabId }, venue().offerFor("Croquettes"), "fire");

  await closeDay();

  expect(await standing(tabId)).toEqual({
    status: "settled",
    filed: [3000, 1000],
    left: LEFT(1000),
    overpaid: 0,
  });
});

it("leaves both unpaid when closing one reopened bill closes the other first", async () => {
  const { tabId: from } = await seatedWith(venue(), "Octopus", "Croquettes", "Croquettes");
  const to = await moveToNewBill(from, 3);
  for (const id of [from, to])
    ok(await printBill(venue(), { partyId: steps.partyOf(id) }, id, true));
  await reopen(to);
  await reopen(from);
  await steps.moveDish(from, to, 2);

  await closeDay();

  expect(await standing(from)).toMatchObject({ filed: [3000, -1000], left: LEFT(2000) });
  expect(await standing(to)).toMatchObject({ filed: [1000, 1000], left: LEFT(2000) });
});

it("names the held dish and what is owed in one alert on a source bill it closes first", async () => {
  const { tabId: from, partyId } = await seatedWith(venue(), "Octopus", "Croquettes", "Croquettes");
  const to = await moveToNewBill(from, 3);
  for (const id of [from, to])
    ok(await printBill(venue(), { partyId: steps.partyOf(id) }, id, true));
  await reopen(to);
  await reopen(from);
  await steps.moveDish(from, to, 2);
  await addDish(venue(), { partyId, tabId: from }, venue().offerFor(TORTE), "hold");

  await closeDay();

  expect(await standing(from)).toMatchObject({ filed: [3000, -1000], left: LEFT(2000) });
  const alerts = venue().db.all(sql`select json_extract(params, '$.takenOff') as takenOff,
    json_extract(params, '$.owed') as owed from incidents where code = 'bill.closed_at_day_end'
    and json_extract(params, '$.orderId') = ${from} order by rowid`);
  expect(alerts).toEqual([{ takenOff: TORTE, owed: "20.00" }]);
});

it("leaves unpaid a paid source bill that owes for a dish added since, in a finished table", async () => {
  const { tabId: from, partyId } = await seatedWith(venue(), "Octopus", "Croquettes", "Croquettes");
  const to = await moveToNewBill(from, 3);
  const partyOf = { partyId: steps.partyOf(from) };
  ok(await printBill(venue(), partyOf, from, true));
  await payInCash(venue(), from, "30.00");
  ok(await printBill(venue(), { partyId: steps.partyOf(to) }, to, true));
  await reopen(to);
  await reopen(from);
  await steps.moveDish(from, to, 2);
  await addDish(venue(), { partyId, tabId: from }, venue().offerFor("Octopus"), "fire");
  venue().db.run(sql`update parties set state = 'closed', closed_at = opened_at
    where id = ${partyId}`);

  await closeDay();

  expect(await standing(from)).toMatchObject({ status: "settled", left: LEFT(1000) });
});

it("does not leave unpaid a source bill opened and reopened today, whose dish an older bill holds", async () => {
  const { rule, at } = await nextDayClose();
  const party = await seatedWith(venue(), "Octopus", "Croquettes");
  ok(await printBill(venue(), party, party.tabId, true));
  const { clock, appAt } = venue();
  const app = appAt({ ...clock, now: () => ({ ...clock.now(), instant: at }) });
  ok(await reopenInPlace(venue(), party.tabId, { app, approver: settled.ADMIN_PIN() }));
  const older = await moveToNewBill(party.tabId);
  serveSent(venue(), older);
  venue().db
    .run(sql`update working_orders set trusted_opened_at = ${rule.dayStartedAt.toISOString()}
    where id = ${party.tabId}`);

  await closeDay();

  expect(await standing(party.tabId)).toMatchObject({
    status: "placed",
    filed: [3000, -1000],
    left: [],
  });
  expect(await standing(older)).toMatchObject({ filed: [1000], left: LEFT(1000) });
});

it.each<[string, () => Promise<string>]>([
  ["never sent", () => heldCounterOrder(venue(), counterZone, [TORTE])],
  ["sent", () => sentCounterOrder(venue(), counterZone, [TORTE])],
  [
    "left with no dish",
    async () => {
      const id = await heldCounterOrder(venue(), counterZone, [TORTE]);
      venue().db.run(sql`delete from working_order_lines where working_order_id = ${id}`);
      return id;
    },
  ],
])("ends an unpaid Counter order %s, filing nothing", async (_, setUp) => {
  const id = await setUp();

  await closeDay();

  expect(await standing(id)).toEqual({ status: "abandoned", filed: [], left: [], overpaid: 0 });
});

it.each<[string, () => Promise<unknown>]>([
  [
    "three closes at once",
    async () => {
      const jobs = [await job(), await job(), await job()];
      expect(await Promise.all(jobs.map((one) => one.pass()))).toEqual([null, null, null]);
    },
  ],
  ...[1, 2, 3, 4].map((after): [string, () => Promise<unknown>] => [
    `a close stopped after ${after} of them, then a new start`,
    async () => {
      const { at } = await nextDayClose();
      let done = 0;
      const log = () => void done++;
      const stopped = newDayCloseJob(venue(), { at, holding: () => done >= after, log });
      expect([await stopped.pass(), done]).toEqual([null, after]);
      await closeDay();
    },
  ]),
])("files each kind of bill once, at the right VAT: %s", async (_, close) => {
  const { tabId: owing } = await heldCroquettes();
  await storeCash(venue(), owing, "5.00");
  const { tabId: overpaid } = await heldCroquettes();
  await storeCash(venue(), overpaid, "30.00");
  const printed = await printedHeld("25.00");
  const counter = await sentCounterOrder(venue(), counterZone, [TORTE]);
  await storeCash(venue(), counter, "5.00");
  const { tabId: changed } = await settled.settledCardBill();
  await settled.reopenedWithDiscount(changed);

  await close();

  const bills = [owing, overpaid, printed, counter, changed];
  expect(bills.map(filed)).toEqual([[2000], [2000], [3000, -1000], [1800], [3000, -950]]);
  expect(leftUnpaid(owing)).toEqual(LEFT(1500));
  const { vat } = venue().db.get<{ vat: string }>(
    sql`select vat_breakdown as vat from sales where working_order_id = ${owing}`,
  )!;
  expect(JSON.parse(vat)).toMatchObject([{ rate: "10.00", base: "18.18", tax: "1.82" }]);
});

it("closes a bill though the box's log file cannot be written", async () => {
  const { at } = await nextDayClose();
  const failed = vi.fn();
  const file = createRotatingFileSink({ dir: "/dev/null/log", maxBytes: 1, maxFiles: 1 }, failed);
  const log = createLogger(file, () => at);
  const { tabId } = await heldCroquettes();

  expect(await newDayCloseJob(venue(), { at, log }).pass()).toBeNull();

  expect(failed).toHaveBeenCalledOnce();
  expect(await standing(tabId)).toMatchObject({ filed: [2000], left: LEFT(2000) });
});

it("takes a dish the kitchen started off its screens and leaves it on the bill", async () => {
  const { tabId, partyId } = await seatedWith(venue(), "Octopus");
  ok(await printBill(venue(), { partyId }, tabId, true));
  const [item] = await venue()
    .db.select({ id: ticketItems.id, stationId: ticketItems.stationId })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(eq(workingOrderLines.workingOrderId, tabId));
  await venue()
    .db.update(ticketItems)
    .set({ state: "preparing" })
    .where(eq(ticketItems.id, item!.id));
  const onScreen = async () =>
    (await inTx(venue(), (tx) => listStationQueue(tx, item!.stationId!))).some(
      ({ orderId }) => orderId === tabId,
    );
  expect(await onScreen()).toBe(true);

  await closeDay();

  expect(await onScreen()).toBe(false);
  expect(collectedAt(venue(), tabId)).not.toBeNull();
  expect(await standing(tabId)).toMatchObject({ filed: [2000], left: LEFT(2000) });
});

it("files no correction for a printed bill whose dish only waits at the pass", async () => {
  const { station } = venue().db.get<{ station: string }>(
    sql`select id as station from kitchen_stations where is_default = 1`,
  )!;
  const pass = (on: boolean) => inTx(venue(), (tx) => setStationsWaitForPass(tx, on, [station]));
  await pass(true);
  const party = await seatedWith(venue(), "Octopus").finally(() => pass(false));
  ok(await printBill(venue(), party, party.tabId, true));

  await closeDay();

  expect(reopeningOf(party.tabId)).toBeUndefined();
  expect(await standing(party.tabId)).toMatchObject({ filed: [2000], left: LEFT(2000) });
});

it("writes nothing on a printed bill while the box's time is not confirmed", async () => {
  const { tabId } = await steps.printedUnpaid();
  const before = everything();
  const refuse = vi
    .spyOn(venue().backend, "refuseUntilRecordable")
    .mockRejectedValue(new AppError("clock.unconfirmed", {}));
  try {
    await (await job()).pass();
    expect(refuse).toHaveBeenCalled();
  } finally {
    refuse.mockRestore();
  }

  expect(everything()).toEqual(before);
  await closeDay();
  expect(leftUnpaid(tabId)).toEqual(LEFT(3000));
});

it("waits for an advance being given back on a printed bill, writing nothing", async () => {
  const party = await seatedWith(venue(), "Octopus");
  await takeCashContribution(venue(), party.tabId, "5.00", true);
  ok(await printBill(venue(), party, party.tabId, true));
  const { saleId } = venue().db.get<{ saleId: string }>(
    sql`select advance_sale_id as saleId from bill_advances where working_order_id = ${party.tabId}`,
  )!;
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  await openedCorrection(
    venue(),
    saleId,
    {
      submissionId: randomUUID(),
      gross: "5.00",
      reasonId: reason!.id,
      note: "Given back",
      expectedSplit: await previewedSplit(venue(), saleId, { gross: "5.00" }),
      override: settled.ADMIN_PIN(),
    },
    venue().cookie,
  );
  const before = everything();

  await closeDay();

  expect(everything()).toEqual(before);
});

describe("the correction of a printed bill the day close corrected, naming nobody", () => {
  const correction = async (billId: string) => (await steps.correctionsOf(billId))[0]!.id;
  const sent = (saleId: string) =>
    venue().db.all(sql`select medium, recipient, person_id as by from invoice_deliveries
      where sale_id = ${saleId}`);

  it("goes to the address its receipt went to, though nobody reopened the bill", async () => {
    const billId = await printedHeld();
    const own = await receipts.ownSale(billId);
    // Emailed, never printed: a bill also printed has its correction printed.
    venue().db.run(sql`delete from invoice_deliveries where sale_id = ${own}`);
    venue().db.run(sql`delete from print_jobs where sale_id = ${own}`);
    await receipts.email(own, "guest@example.test");

    await closeDay(true);

    expect(reopeningOf(billId)).toMatchObject({ how: "day_close" });
    expect(await sent(await correction(billId))).toEqual([
      { medium: "email", recipient: "guest@example.test", by: venue().operatorId },
    ]);
  });

  it("prints on the department's printer when no email is known", async () => {
    const { printsOn } = await useDepartmentPrinters(venue());
    const billId = await printedHeld();

    await closeDay(true);

    expect(receipts.printersOf(await correction(billId))).toEqual([{ printerId: printsOn }]);
  });
});

it("settles a printed bill whose every dish was held, though it also holds a card tip", async () => {
  await setTipsForTest(venue().db, true);
  onTestFinished(() => setTipsForTest(venue().db, false));
  const party = await seatedHeldWith(venue(), "Octopus");
  ok(await printBill(venue(), party, party.tabId, true));
  await takeContribution(venue(), party.tabId, "5.00", { method: "card", tip: "1.00" });

  await closeDay();

  expect(await standing(party.tabId)).toEqual({
    status: "settled",
    filed: [2000, -2000],
    left: [],
    overpaid: 500,
  });
});

it("takes a printed Counter order it settles off the waiting list", async () => {
  const id = await printedCounterOrder();
  await storeCash(venue(), id, "20.00");

  await closeDay();

  expect(await standing(id)).toEqual({
    status: "settled",
    filed: [1800],
    left: [],
    overpaid: 200,
  });
  const waiting = await listCounterWaiting({ db: venue().db });
  expect(waiting.map((order) => order.id)).not.toContain(id);
});

describe("a printed bill the day close settles counts in the business day it was opened in", () => {
  /** How many bills the reports of the day that ended, and of the next, count as closed. */
  async function closedCounts(): Promise<number[]> {
    const { rule, at } = await nextDayClose();
    const days = [new Date(rule.dayStartedAt.getTime() - 1), at];
    return inTx(venue(), async (tx) => {
      const counts: number[] = [];
      for (const day of days) {
        const businessDay = businessDayAt(rule.venueClock, day);
        const report = await computeDailyClose(tx, { ...rule.venueClock, businessDay });
        counts.push(report.departmentTakings.reduce((sum, row) => sum + row.billsClosed.count, 0));
      }
      return counts;
    });
  }

  /** The dates of the bill's receipt and corrections, as stored and as filed. */
  const datesOf = (billId: string) =>
    venue()
      .db.all<{ id: string; issued: string; supplied: string | null }>(
        sql`select id, issued_at as issued, supply_day as supplied from sales
          where working_order_id = ${billId} or corrects_sale_id in
            (select id from sales where working_order_id = ${billId}) order by rowid`,
      )
      .map(({ id, ...stored }) => ({ ...stored, ...recordDates(venue(), id) }));

  it.each<[string, () => Promise<string>, number]>([
    [
      "a Counter order paid too much",
      async () => {
        const id = await printedCounterOrder();
        await storeCash(venue(), id, "20.00");
        return id;
      },
      0,
    ],
    ["a table's, its dish never sent taken off", () => printedHeld("25.00"), 1],
    [
      "one cancelled holding money",
      async () => {
        const party = await seatedWith(venue(), "Octopus");
        ok(await printBill(venue(), party, party.tabId, true));
        await takeContribution(venue(), party.tabId, "5.00");
        ok(await cancelBillOnTill(venue(), party.tabId, { override: settled.ADMIN_PIN() }));
        return party.tabId;
      },
      0,
    ],
  ])("%s", async (_, setUp, corrections) => {
    const billId = await setUp();
    const { rule, at } = await nextDayClose();
    const [before, dates] = [await closedCounts(), datesOf(billId)];

    await closeDay();

    expect(steps.billOf(billId)).toEqual({
      status: "settled",
      settledAt: new Date(rule.dayStartedAt.getTime() - 1).toISOString(),
    });
    expect(await closedCounts()).toEqual([before[0]! + 1, before[1]!]);
    const after = datesOf(billId);
    expect(after.slice(0, dates.length)).toEqual(dates);
    const soldOn = dates[0]!.operationDate ?? dates[0]!.issueDate;
    expect(after.slice(dates.length)).toEqual(
      Array.from({ length: corrections }, () => ({
        issued: at.toISOString(),
        supplied: soldOn,
        issueDate: at.toISOString().slice(0, 10),
        operationDate: soldOn,
      })),
    );
  });
});

describe("a printed, unpaid bill the day close leaves alone", () => {
  it("is one opened today", async () => {
    const { tabId } = await steps.printedUnpaid();
    const before = everything();

    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();

    expect(everything()).toEqual(before);
    expect(leftUnpaid(tabId)).toEqual([]);
  });

  it.each<[string, (tabId: string) => Promise<unknown> | unknown]>([
    [
      "waiting for staff to say whether it was paid on the old box",
      (tabId) =>
        venue().db.run(sql`update working_orders set before_restore = 1 where id = ${tabId}`),
    ],
  ])("is one %s", async (_, mark) => {
    const party = await seatedWith(venue(), "Octopus");
    const { tabId } = party;
    ok(await printBill(venue(), party, tabId, true));
    await payInCash(venue(), tabId, "5.00");
    await mark(tabId);
    expect(steps.billOf(tabId).status).toBe("placed");
    const before = everything();

    await closeDay();

    expect(everything()).toEqual(before);
  });

  it("is an online order wanted on a later day, until that day has passed", async () => {
    const { tabId } = await steps.printedUnpaid();
    const { at } = await nextDayClose();
    const wanted = new Date(at.getTime() + 2 * 86_400_000).toISOString();
    await withTransaction(venue().db, (tx) =>
      tx.insert(collectionSchedule).values({
        orderId: tabId,
        wantedAt: wanted,
        countedAt: wanted,
        prepareAt: wanted,
        name: "Guest",
        email: "guest@example.test",
        language: "en",
      }),
    );
    const before = everything();

    await closeDay();
    expect(everything()).toEqual(before);

    expect(
      await newDayCloseJob(venue(), { at: new Date(at.getTime() + 3 * 86_400_000) }).pass(),
    ).toBeNull();
    expect(leftUnpaid(tabId)).toEqual(LEFT(3000));
  });
});

describe("the table of a bill the day close is done with", () => {
  const partyRow = (partyId: string) =>
    venue().db.get(sql`select state, closed_at is not null as closed, closed_by as closedBy,
      closed_at_day_close as atDayClose,
      (select count(*) from party_tables where party_id = parties.id) as tables
      from parties where id = ${partyId}`);

  const FREED = { state: "closed", closed: 1, closedBy: null, atDayClose: 1, tables: 0 };
  const TAKEN = { state: "open", closed: 0, closedBy: null, atDayClose: 0, tables: 1 };

  /** Another bill of the table, with nothing on it, opened at `openedAt`. */
  const emptyBill = (partyId: string, openedAt: Date) =>
    inTx(venue(), (tx) =>
      seedWorkingOrder(tx, {
        partyId,
        billNumber: 2,
        status: "open",
        nodeId: venue().cfg.nodeId,
        openedAt: openedAt.toISOString(),
        trustedOpenedAt: openedAt.toISOString(),
      }),
    );

  const openedAt = (billId: string, at: Date) =>
    venue().db.run(
      sql`update working_orders set trusted_opened_at = ${at.toISOString()} where id = ${billId}`,
    );

  /** A table whose 20.00 bill is paid, its receipt left for the day close to issue. */
  async function paidNotIssued() {
    const party = await seatedWith(venue(), "Octopus");
    await storeCash(venue(), party.tabId, "20.00");
    return party;
  }

  it.each<[string, () => Promise<{ partyId: string; tabId: string }>, string, unknown[]]>([
    ["is paid", () => settled.settledCardBill(), "settled", []],
    ["has nothing ordered", () => seatedWith(venue()), "abandoned", []],
    [
      "has only an unsent basket",
      async () => {
        const party = await seatedWith(venue());
        await receipts.draft(party.partyId, party.tabId, advanceVenue.offerFor("Small plate"));
        return party;
      },
      "abandoned",
      [],
    ],
    ["the close left unpaid", () => heldCroquettes(), "placed", LEFT(2000)],
    ["was printed and left unpaid", () => steps.printedUnpaid(), "placed", LEFT(3000)],
    ["lost its every dish", () => seatedHeldWith(venue(), "Octopus"), "abandoned", []],
    [
      "its advance covers",
      async () => {
        const party = await heldCroquettes();
        await takeCashContribution(venue(), party.tabId, "25.00", true);
        return party;
      },
      "settled",
      [],
    ],
    [
      "was paid, then a refund left it owing",
      async () => {
        const bill = await settled.settledCardBill();
        expect((await settled.refund(bill.tabId, bill.cardId, "10.00")).status).toBe(200);
        return bill;
      },
      "settled",
      LEFT(1000),
    ],
  ])("is freed, naming nobody, when the bill %s", async (_, setUp, status, left) => {
    const { partyId, tabId } = await setUp();
    expect(partyRow(partyId)).toEqual(TAKEN);

    await closeDay();

    expect(partyRow(partyId)).toEqual(FREED);
    expect(steps.billOf(tabId).status).toBe(status);
    expect(leftUnpaid(tabId)).toEqual(left);
    expect(
      venue().db.all(sql`select 1 from order_drafts where bill_id = ${tabId} and state = 'open'`),
    ).toEqual([]);
  });

  it("follows the party when it joined another: both tables are freed", async () => {
    const paid = await settled.settledCardBill();
    const into = await seatedWith(venue(), "Octopus");
    await inTx(venue(), (tx) =>
      combineParties(tx, venue().cfg, {
        from: paid.partyId,
        into: into.partyId,
        tables: "join",
        operatorId: venue().operatorId,
      }),
    );
    expect(partyRow(into.partyId)).toEqual({ ...TAKEN, tables: 2 });
    serveSent(venue(), into.tabId);

    await closeDay();

    expect(partyRow(into.partyId)).toEqual(FREED);
    expect(leftUnpaid(into.tabId)).toEqual(LEFT(2000));
  });

  it("stays taken for the bill opened today, though its empty one from before ends", async () => {
    const { rule } = await nextDayClose();
    const { partyId, tabId } = await seatedWith(venue(), "Octopus");
    openedAt(tabId, rule.dayStartedAt);
    const { id: empty } = await emptyBill(partyId, new Date(rule.dayStartedAt.getTime() - 1));

    await closeDay();

    expect(steps.billOf(empty).status).toBe("abandoned");
    expect(steps.billOf(tabId).status).toBe("open");
    expect(partyRow(partyId)).toEqual(TAKEN);
  });

  it.each(["its own", "a joined party's"])(
    "stays taken while %s bill was opened since the day began, and is freed the next day",
    async (whose) => {
      const { at, rule } = await nextDayClose();
      const paid = await paidNotIssued();
      let { partyId } = paid;
      if (whose === "its own") await emptyBill(partyId, rule.dayStartedAt);
      else {
        openedAt(paid.tabId, rule.dayStartedAt);
        const into = await seatedWith(venue());
        partyId = into.partyId;
        await inTx(venue(), (tx) =>
          combineParties(tx, venue().cfg, {
            from: paid.partyId,
            into: partyId,
            tables: "leave",
            operatorId: venue().operatorId,
          }),
        );
      }

      await closeDay();
      expect(partyRow(partyId)).toEqual(TAKEN);

      const nextDay = new Date(at.getTime() + 86_400_000);
      expect(await newDayCloseJob(venue(), { at: nextDay }).pass()).toBeNull();
      expect(partyRow(partyId)).toEqual(FREED);
    },
  );

  it("is left alone when its turn comes if it is no longer due, though another table is", async () => {
    const { rule } = await nextDayClose();
    await seatedWith(venue());
    const { partyId, tabId } = await seatedWith(venue());
    openedAt(tabId, rule.dayStartedAt);
    const { db, backend, clock, cfg } = venue();
    const deps = { admission: testTradingAdmission(), db, backend, clock };

    expect(
      await inTx(venue(), (tx) => freeTableAtClose(tx, deps, closeOfDayConfig(cfg), partyId, rule)),
    ).toEqual({ kind: "not_due" });
    expect(partyRow(partyId)).toEqual(TAKEN);
  });

  it("stays taken with no bill to say when it was opened, its only one moved to another", async () => {
    const [{ partyId, tabId }, into] = [await seatedWith(venue()), await seatedWith(venue())];
    venue().db.run(sql`update working_orders set party_id = ${into.partyId}, bill_number = 2
      where id = ${tabId}`);

    await closeDay();

    expect(partyRow(partyId)).toEqual(TAKEN);
    expect(partyRow(into.partyId)).toEqual(FREED);
  });

  it("is judged by its bill's trusted time, not by when the table says it was seated", async () => {
    const { rule } = await nextDayClose();
    const today = await seatedWith(venue());
    openedAt(today.tabId, rule.dayStartedAt);
    const noTime = await seatedWith(venue());
    const other = await seatedWith(venue());
    venue().db.run(sql`update parties set opened_at = '2026-01-01T12:00:00.000Z'
      where id in (${today.partyId}, ${noTime.partyId})`);
    venue().db.run(sql`update parties set opened_at = '2099-01-01T12:00:00.000Z'
      where id = ${other.partyId}`);
    // Another box's bill: this one never gives it a trusted time.
    const elsewhere = await seedNode(venue().db);
    venue().db.run(sql`update working_orders set trusted_opened_at = null, node_id = ${elsewhere}
      where id = ${noTime.tabId}`);

    await closeDay();

    expect(partyRow(today.partyId)).toEqual(TAKEN);
    expect(partyRow(noTime.partyId)).toEqual(TAKEN);
    expect(partyRow(other.partyId)).toEqual(FREED);
  });

  it.each(["its only bill", "a bill beside a paid one"])(
    "stays taken while staff have not said whether %s was paid on the old box",
    async (which) => {
      const only = which === "its only bill";
      const { partyId, tabId } = await (only ? seatedWith(venue()) : paidNotIssued());
      const marked = only ? tabId : (await emptyBill(partyId, new Date())).id;
      const mark = (on: number) =>
        venue().db.run(sql`update working_orders set before_restore = ${on} where id = ${marked}`);
      mark(1);

      await closeDay();
      expect(partyRow(partyId)).toEqual(TAKEN);
      expect(steps.billOf(marked).status).toBe("open");

      mark(0);
      await closeDay();
      expect(partyRow(partyId)).toEqual(FREED);
    },
  );

  it("is freed when a bill with nothing on it holds only a tip a refund left", async () => {
    const { partyId, tabId } = await seatedWith(venue());
    const now = new Date().toISOString();
    const [payment] = await venue()
      .db.insert(billPayments)
      .values({
        workingOrderId: tabId,
        submissionId: randomUUID(),
        fingerprint: "tipped",
        kind: "contribution",
        method: "cash",
        applied: 500,
        tendered: 700,
        tip: 200,
        state: "received",
        receivedAt: now,
        requestedBy: venue().operatorId,
        source: "device",
        deviceId: venue().deviceId,
      })
      .returning({ id: billPayments.id });
    await refundCashAsManager(venue(), tabId, payment!.id, "5.00");

    await closeDay();

    expect(partyRow(partyId)).toEqual(FREED);
    expect(steps.billOf(tabId).status).toBe("settled");
  });

  it("is freed when a bill with nothing on it only ever held a 5.00 card tip", async () => {
    const { partyId, tabId } = await seatedWith(venue());
    const payment = await strandedPending(venue(), tabId, 0, 500);
    venue().db.run(sql`update bill_payments set state = 'received',
      received_at = ${new Date().toISOString()} where id = ${payment}`);

    await closeDay();

    expect(partyRow(partyId)).toEqual(FREED);
    expect(steps.billOf(tabId).status).toBe("settled");
    expect(filed(tabId)).toEqual([]);
  });

  it.each<[string, (tabId: string) => Promise<string>]>([
    ["for a card on it whose answer never came", (tabId) => strandedPending(venue(), tabId, 500)],
    [
      "for a card paying its dishes from another bill",
      async (tabId) => {
        const other = await heldCounterOrder(venue(), counterZone, [TORTE]);
        venue().db.run(
          sql`update working_orders set items_paid_from = ${tabId} where id = ${other}`,
        );
        return strandedPending(venue(), other, 1800);
      },
    ],
  ])("waits %s, writing nothing, and is freed at the look after it fails", async (_, card) => {
    const { partyId, tabId } = await seatedWith(venue());
    await receipts.draft(partyId, tabId, advanceVenue.offerFor("Small plate"));
    const payment = await card(tabId);
    const { at } = await nextDayClose();
    const looks = newDayCloseJob(venue(), { at });
    const baskets = () => venue().db.all(sql`select * from order_drafts order by rowid`);
    const before = [everything(), baskets()];

    expect(await looks.pass()).toBeNull();
    expect(partyRow(partyId)).toEqual(TAKEN);
    expect([everything(), baskets()]).toEqual(before);

    venue().db.run(sql`update bill_payments set state = 'failed', failed_at = ${at.toISOString()}
      where id = ${payment}`);
    expect(await looks.pass(new Date(at.getTime() + 60_000))).toBeNull();
    expect(partyRow(partyId)).toEqual(FREED);
  });

  it("names the table, not a bill, in the log of one it could not free", async () => {
    const { partyId } = await seatedWith(venue());
    venue().db.run(sql`create trigger refuse_free before update of state on parties
      begin select raise(abort, 'no'); end`);
    const looks = await job();
    try {
      await expect(looks.pass()).rejects.toThrow();
    } finally {
      venue().db.run(sql`drop trigger refuse_free`);
    }

    expect(looks.logged).toContainEqual({
      event: "close_of_day.issue_failed",
      fields: { partyId, errorCode: expect.any(String) },
    });
    await closeDay();
    expect(partyRow(partyId)).toEqual(FREED);
  });
});

describe("a bill staff cancelled while it held the guest's money", () => {
  /** Cancelled holding 5.00: what the set-up filed, its payment and its table. */
  interface Cancelled {
    billId: string;
    paymentId: string;
    partyId: string | null;
  }

  const cancel = async (billId: string) =>
    ok(await cancelBillOnTill(venue(), billId, { override: settled.ADMIN_PIN() }));

  async function cancelledTable({
    printed = true,
    held = false,
    method = "cash" as "cash" | "card",
    tip = "0.00",
  } = {}): Promise<Cancelled> {
    const party = held ? await heldCroquettes(false) : await seatedWith(venue(), "Octopus");
    if (printed) ok(await printBill(venue(), party, party.tabId, true));
    const paymentId = await takeContribution(venue(), party.tabId, "5.00", { method, tip });
    await cancel(party.tabId);
    return { billId: party.tabId, paymentId, partyId: party.partyId };
  }

  async function cancelledCounterOrder(): Promise<Cancelled> {
    const billId = await printedCounterOrder();
    const paymentId = await storeCash(venue(), billId, "5.00");
    await cancel(billId);
    return { billId, paymentId, partyId: null };
  }

  const tableOf = (partyId: string) =>
    venue().db.get(sql`select state, closed_by as closedBy from parties where id = ${partyId}`);
  const giveBack = ({ billId, paymentId }: Cancelled) =>
    settled.refund(billId, paymentId, "5.00", { overpaid: true });

  it.each<[string, () => Promise<Cancelled>, number[]]>([
    ["with a receipt", () => cancelledTable(), [2000, -2000]],
    ["with a receipt, paid by card", () => cancelledTable({ method: "card" }), [2000, -2000]],
    ["with a receipt and a dish on hold", () => cancelledTable({ held: true }), [3000, -3000]],
    ["with no receipt", () => cancelledTable({ printed: false }), []],
    ["at the Counter", cancelledCounterOrder, [1800, -1800]],
  ])(
    "is closed and its money listed, which goes back once and files nothing: %s",
    async (_, setUp, sales) => {
      const cancelled = await setUp();
      const { billId, partyId } = cancelled;
      expect(["open", "placed"]).toContain(steps.billOf(billId).status);
      const mails = await steps.dailyReportEmails();

      await closeDay();

      const closed = { status: "settled", filed: sales, left: [], overpaid: 500 };
      expect(await standing(billId)).toEqual(closed);
      if (partyId !== null) expect(tableOf(partyId)).toEqual({ state: "closed", closedBy: null });
      const waiting = await listCounterWaiting({ db: venue().db });
      expect(waiting.map(({ id }) => id)).not.toContain(billId);
      expect(await mails()).toBe(1);

      const after = everything();
      await closeDay();
      expect(everything()).toEqual(after);

      ok(await giveBack(cancelled));
      expect(await standing(billId)).toEqual({ ...closed, overpaid: 0 });
      expect((await giveBack(cancelled)).status).toBe(409);
      await closeDay();
      expect(await standing(billId)).toEqual({ ...closed, overpaid: 0 });
    },
  );

  it("is closed though it also holds a card tip, which one refund gives back with the rest", async () => {
    await setTipsForTest(venue().db, true);
    onTestFinished(() => setTipsForTest(venue().db, false));
    const { billId, paymentId } = await cancelledTable({ method: "card", tip: "1.00" });

    await closeDay();

    const closed = { status: "settled", filed: [2000, -2000], left: [] };
    expect(await standing(billId)).toEqual({ ...closed, overpaid: 500 });
    ok(await settled.refund(billId, paymentId, "5.00", { tip: "1.00", overpaid: true }));
    expect(await standing(billId)).toEqual({ ...closed, overpaid: 0 });
    expect(
      venue().db.all(sql`select sum(applied_amount) as applied, sum(tip_amount) as tip from refunds
        where bill_payment_id = ${paymentId} and state = 'completed'`),
    ).toEqual([{ applied: 500, tip: 100 }]);
  });

  it("is never issued a receipt, should a dish be on it", async () => {
    const { billId } = await cancelledTable({ printed: false });
    const other = await seatedWith(venue(), "Octopus");
    venue().db.run(sql`update working_order_lines set working_order_id = ${billId}
      where working_order_id = ${other.tabId}`);

    await closeDay();

    expect(await standing(billId)).toMatchObject({ status: "open", filed: [] });
  });

  describe.each([true, false])("that waits (receipt printed: %s)", (printed) => {
    async function waitsUntil(cancelled: Cancelled, looks: ReturnType<typeof newDayCloseJob>) {
      const before = everything();
      await looks.pass();
      expect(everything()).toEqual(before);
      return cancelled;
    }

    it("for a card on it whose answer never came", async () => {
      const cancelled = await cancelledTable({ printed });
      const card = await strandedPending(venue(), cancelled.billId, 500);
      const looks = await job();
      await waitsUntil(cancelled, looks);

      venue().db
        .run(sql`update bill_payments set state = 'failed', failed_at = ${new Date().toISOString()}
        where id = ${card}`);
      expect(await looks.pass()).toBeNull();
      expect(await standing(cancelled.billId)).toMatchObject({ status: "settled", overpaid: 500 });
    });

    it("for the box's time to be confirmed", async () => {
      const cancelled = await cancelledTable({ printed });
      let holding = true;
      const { at } = await nextDayClose();
      const looks = newDayCloseJob(venue(), { at, holding: () => holding });
      await waitsUntil(cancelled, looks);

      holding = false;
      expect(await looks.pass()).toBeNull();
      expect(await standing(cancelled.billId)).toMatchObject({ status: "settled", overpaid: 500 });
    });

    it("for staff to say whether it was paid on the old box", async () => {
      const cancelled = await cancelledTable({ printed });
      venue().db.run(
        sql`update working_orders set before_restore = 1 where id = ${cancelled.billId}`,
      );
      await waitsUntil(cancelled, await job());
    });

    it("for the day to end, when it was opened today", async () => {
      const cancelled = await cancelledTable({ printed });
      await waitsUntil(cancelled, newDayCloseJob(venue(), { at: new Date() }));
    });
  });
});
