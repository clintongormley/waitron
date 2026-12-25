import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DAY_CLOSE_REASON, listAdjustmentReasons } from "@waitron/adjustments";
import {
  collectionSchedule,
  readVenueClock,
  ticketItems,
  withTransaction,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { outstandingBills } from "./overpaid-bills.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, takeCashContribution } from "./testing/bill-venue.js";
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
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { payInCash, printBill } from "./testing/split-after-print-fixture.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import { listStationQueue } from "./working-order-station-queue.js";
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

/** A table with an Octopus (20.00) sent and Croquettes (10.00) on hold. */
async function heldCroquettes() {
  const party = await seatedWith(venue(), "Octopus");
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
      "a sent Counter order",
      () => sentCounterOrder(venue(), counterZone, [TORTE]),
      [1800],
      1800,
      "18.00",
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

it.each<[string, () => Promise<string>]>([
  ["never sent", () => heldCounterOrder(venue(), counterZone, [TORTE])],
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

it("takes a dish the kitchen started off its screens and leaves it on the bill", async () => {
  const { tabId } = await seatedWith(venue(), "Octopus");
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
      "staff cancelled, its money still to give back",
      async (tabId) => {
        ok(await cancelBillOnTill(venue(), tabId, { override: settled.ADMIN_PIN() }));
      },
    ],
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
