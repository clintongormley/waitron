import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectionSchedule,
  kitchenStations,
  readVenueClock,
  taxpayer,
  type Database,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertAttempting } from "@waitron/payments";
import {
  businessDayAt,
  businessDayBounds,
  decimal,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { outstandingBills } from "./overpaid-bills.js";
import { attachPrinterToStation } from "./station-printers.js";
import { addDish } from "./testing/added-dish.js";
import { REASONS } from "./testing/adjustment-venue.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { holdDiscount, holdTenPercent } from "./testing/bill-discounts.js";
import {
  inTx,
  placedCounterBillMovedTo,
  refundCashAsManager,
  seatedHeldWith,
  seatedWith,
  send,
  strandedPending,
} from "./testing/bill-venue.js";
import { cancelItemForTest, reasonIdOf } from "./testing/cancel-line.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { heldCounterOrder, sentCounterOrder, storeCash } from "./testing/exactly-paid-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { seatWithNoAllergies } from "./testing/party-venue.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import {
  addSpecLunch,
  sendSpecDishes,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specGrouping,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { dishesOf, printBill, reopenInPlace, serve } from "./testing/split-after-print-fixture.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { receiptPrinter } from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import "./errors.js";

const migrations = migrationOptionsFor(manifestSets(), null);

/** An hour into the business day after today's. */
async function nextDayAt(db: Database): Promise<Date> {
  const clock = await withTransaction(db, readVenueClock);
  const { endAt } = businessDayBounds(clock, businessDayAt(clock, new Date()));
  return new Date(Date.parse(endAt) + 3_600_000);
}

const filedFor = (db: Database, billId: string) =>
  db
    .all<{ total: number; vat: string }>(
      sql`select total, vat_breakdown as vat from sales
        where source = 'business_day_close' and (working_order_id = ${billId} or corrects_sale_id in
          (select id from sales where working_order_id = ${billId})) order by rowid`,
    )
    .map(({ total, vat }) => ({
      total,
      vat: (JSON.parse(vat) as { base: string; tax: string }[]).map(
        ({ base, tax }) => `${base} + ${tax}`,
      ),
    }));

describe("the day close on a bill with a dish never sent to the kitchen", () => {
  let advanceVenue: AdvanceVenue;
  let counterZone: string;

  useVenueDb({
    resetPerTest: false,
    migrations,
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
  const { settled, advances, onAdvance, ok, reopen, partyOf, moveToNewBill } = steps;

  // The day close passes over a bill a restore marked, so no test's bill reaches the next test's pass.
  afterEach(() => inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

  const job = async () => newDayCloseJob(venue(), { at: await nextDayAt(venue().db) });

  const offerFor = (name: string) =>
    ["Croquettes", "Octopus", TORTE].includes(name)
      ? venue().offerFor(name)
      : advanceVenue.offerFor(name);

  /** Adds `name` to the table's bill, on hold unless told. */
  async function add(billId: string, name: string, release: "hold" | "fire" = "hold") {
    await addDish(venue(), { partyId: partyOf(billId), tabId: billId }, offerFor(name), release);
  }

  /** A table with an Octopus (20.00) served and Croquettes (10.00) on hold, `cash` taken on it. */
  async function heldCroquettes(cash?: string): Promise<string> {
    const party = await seatedWith(venue(), "Octopus");
    const { tabId } = party;
    ok(await serve(venue(), party, tabId));
    await add(tabId, "Croquettes");
    if (cash !== undefined) await storeCash(venue(), tabId, cash);
    return tabId;
  }

  /** The same dishes printed at 30.00, only those in `sent` sent. */
  async function printed(...sent: string[]): Promise<string> {
    const held = ["Octopus", "Croquettes"].filter((name) => !sent.includes(name));
    const { partyId, tabId } = await (sent.length > 0
      ? seatedWith(venue(), ...sent)
      : seatedHeldWith(venue(), ...held));
    if (sent.length > 0) for (const name of held) await add(tabId, name);
    ok(await printBill(venue(), { partyId }, tabId, true));
    return tabId;
  }

  async function printedThenReopened(...sent: string[]): Promise<string> {
    const tabId = await printed(...sent);
    await reopen(tabId);
    return tabId;
  }

  async function onlyHeld(cash?: string): Promise<string> {
    const { tabId } = await seatedHeldWith(venue(), "Octopus");
    if (cash !== undefined) await storeCash(venue(), tabId, cash);
    return tabId;
  }

  /** A sent Counter order of a Torte (18.00) with Croquettes (10.00) saved to it and not sent. */
  async function counterWithAddition(cash: string): Promise<string> {
    const id = await sentCounterOrder(venue(), counterZone, [TORTE]);
    await inTx(venue(), (tx) =>
      saveCounterAddition(tx, venue(), venue().operatorId, id, venue().offerFor("Croquettes")),
    );
    await storeCash(venue(), id, cash);
    return id;
  }

  async function orderedAtThePass<T>(order: () => Promise<T>): Promise<T> {
    const { station } = venue().db.get<{ station: string }>(
      sql`select id as station from kitchen_stations where is_default = 1`,
    )!;
    await inTx(venue(), (tx) => setStationsWaitForPass(tx, true, [station]));
    try {
      return await order();
    } finally {
      await inTx(venue(), (tx) => setStationsWaitForPass(tx, false, [station]));
    }
  }

  async function wantedAt(billId: string, at: Date) {
    const wanted = at.toISOString();
    await venue().db.insert(collectionSchedule).values({
      orderId: billId,
      wantedAt: wanted,
      countedAt: wanted,
      prepareAt: wanted,
      name: "Guest",
      email: "guest@example.test",
      language: "en",
    });
  }

  const dishesOn = (billId: string) =>
    venue()
      .db.all<{ dish: string }>(
        sql`select name || ' ' || line_total as dish from working_order_lines
          where working_order_id = ${billId} order by line_no`,
      )
      .map(({ dish }) => dish);

  async function standing(billId: string) {
    const { db } = venue();
    const { status, party } = db.get<{ status: string; party: string | null }>(
      sql`select w.status, p.state as party from working_orders w
        left join parties p on p.id = w.party_id where w.id = ${billId}`,
    )!;
    const at = await nextDayAt(db);
    const over = await inTx(venue(), async (tx) =>
      outstandingBills(tx, await readVenueClock(tx), at),
    );
    return {
      status,
      party,
      dishes: dishesOn(billId),
      filed: filedFor(db, billId),
      overpaid: over.find(({ bill }) => bill === billId)?.cents ?? 0,
    };
  }

  /** Everything the day close could write about a bill. */
  const everything = () => {
    const { db } = venue();
    return Object.fromEntries(
      [
        "working_orders",
        "working_order_lines",
        "order_groups",
        "order_events",
        "order_amendments",
        "order_drafts",
        "ticket_items",
        "line_service_cancellations",
        "bill_payments",
        "bill_reopenings",
        "sales",
        "verifactu_records",
        "print_jobs",
        "invoice_deliveries",
        "incidents",
      ].map((table) => [table, db.all(sql.raw(`select * from ${table} order by rowid`))]),
    );
  };

  interface Expected {
    status: string;
    party: string | null;
    dishes: string[];
    filed: { total: number; vat: string[] }[];
    overpaid: number;
  }

  const OCTOPUS = { total: 2000, vat: ["18.18 + 1.82"] };
  const TARTA = { total: 1800, vat: ["16.36 + 1.64"] };
  const NOTHING = { dishes: [], filed: [] };

  it.each<[string, () => Promise<string>, Expected]>([
    [
      "a table that paid nothing",
      () => heldCroquettes(),
      {
        status: "placed",
        party: "closed",
        dishes: ["Octopus 2000"],
        filed: [OCTOPUS],
        overpaid: 0,
      },
    ],
    [
      "a table that paid for the sent dish alone",
      () => heldCroquettes("20.00"),
      {
        status: "settled",
        party: "closed",
        dishes: ["Octopus 2000"],
        filed: [OCTOPUS],
        overpaid: 0,
      },
    ],
    [
      "a table paid in full",
      () => heldCroquettes("30.00"),
      {
        status: "settled",
        party: "closed",
        dishes: ["Octopus 2000"],
        filed: [OCTOPUS],
        overpaid: 1000,
      },
    ],
    [
      "an overpaid table",
      () => heldCroquettes("32.00"),
      {
        status: "settled",
        party: "closed",
        dishes: ["Octopus 2000"],
        filed: [OCTOPUS],
        overpaid: 1200,
      },
    ],
    [
      "a table whose every dish was held, nothing paid",
      () => onlyHeld(),
      { status: "abandoned", party: "closed", ...NOTHING, overpaid: 0 },
    ],
    [
      "a table whose every dish was held, 5.00 paid",
      () => onlyHeld("5.00"),
      { status: "settled", party: "closed", ...NOTHING, overpaid: 500 },
    ],
    [
      "a table whose every dish was held, paid in full",
      () => onlyHeld("20.00"),
      { status: "settled", party: "closed", ...NOTHING, overpaid: 2000 },
    ],
    [
      "finding 4's bill: beer 3.00, a held salad and an advance of 20.00",
      async () => {
        const { tabId } = await seatedWith(venue(), "Small beer");
        await add(tabId, "Salad bowl");
        await advances.advance(tabId, "20.00");
        return tabId;
      },
      {
        status: "settled",
        party: "closed",
        dishes: ["Small beer 300"],
        filed: [{ total: 0, vat: ["0.00 + 0.00"] }],
        overpaid: 1700,
      },
    ],
    [
      "a table whose every dish was held, below its advance of 15.00",
      async () => {
        const id = await onlyHeld();
        await advances.advance(id, "15.00");
        return id;
      },
      { status: "settled", party: "closed", ...NOTHING, overpaid: 1500 },
    ],
    [
      "a table with 10% off its bill",
      async () => {
        const id = await heldCroquettes();
        const complaint = await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house));
        await holdTenPercent(venue(), complaint, id);
        return id;
      },
      {
        status: "placed",
        party: "closed",
        dishes: ["Octopus 1800"],
        filed: [TARTA],
        overpaid: 0,
      },
    ],
    [
      "a table whose held dish is no longer on sale",
      async () => {
        const id = await heldCroquettes("30.00");
        venue().db.run(sql`update products set active = 0 where name = 'Croquettes'`);
        return id;
      },
      {
        status: "settled",
        party: "closed",
        dishes: ["Octopus 2000"],
        filed: [OCTOPUS],
        overpaid: 1000,
      },
    ],
    [
      "a Counter order paid in full and never sent",
      async () => {
        const id = await heldCounterOrder(venue(), counterZone, [TORTE]);
        await storeCash(venue(), id, "18.00");
        return id;
      },
      { status: "settled", party: null, ...NOTHING, overpaid: 1800 },
    ],
    [
      "a sent Counter order paid in full with a dish added and not sent",
      () => counterWithAddition("28.00"),
      { status: "settled", party: null, dishes: ["Torte 1800"], filed: [TARTA], overpaid: 1000 },
    ],
  ])("takes it off %s", async (_, setUp, expected) => {
    const billId = await setUp();
    const closing = await job();
    try {
      expect(await closing.pass()).toBeNull();
    } finally {
      venue().db.run(sql`update products set active = 1 where name = 'Croquettes'`);
    }

    expect(await standing(billId)).toEqual(expected);
    const after = everything();
    expect(await closing.pass()).toBeNull();
    expect(await (await job()).pass()).toBeNull();
    expect(everything()).toEqual(after);
  });

  /** A table's Torte (18.00) and Octopus (20.00) sent, `served` served, and Croquettes (10.00) on
   * hold, after `then`. */
  async function bill(served: string[], then?: (tabId: string, partyId: string) => unknown) {
    const { partyId, tabId } = await seatedWith(venue(), TORTE, "Octopus");
    await add(tabId, "Croquettes");
    if (served.length > 0) ok(await serve(venue(), { partyId }, tabId, ...served));
    await then?.(tabId, partyId);
    return tabId;
  }

  const paid = (tabId: string) => storeCash(venue(), tabId, "5.00");
  const givenBack = async (tabId: string) =>
    refundCashAsManager(venue(), tabId, await paid(tabId), "5.00");
  const printIt = async (tabId: string, partyId: string) =>
    ok(await printBill(venue(), { partyId }, tabId, true));
  const keepCharge = (tabId: string) =>
    inTx(venue(), (tx) =>
      cancelItemForTest(tx, venue().cfg, tabId, 1, undefined, venue().operatorId, undefined, {
        outcome: "keep_charge",
        preparationStarted: true,
      }),
    );
  const halfServed = (tabId: string) =>
    venue().db.run(sql`update working_order_lines set served_quantity = 500
      where working_order_id = ${tabId} and name = 'Torte'`);

  async function twoRates() {
    const tabId = await advances.seatedTakeaway("Burger", "Bottle of wine", "Snack");
    ok(await serve(venue(), { partyId: partyOf(tabId) }, tabId, "Burger", "Bottle of wine"));
    return tabId;
  }

  /** A Counter order of both dishes, sent, then moved to a table; `served` served there. */
  async function moved(...served: string[]) {
    const [party, names] = [await seatedWith(venue()), [TORTE, "Octopus"]];
    const id = await placedCounterBillMovedTo(venue(), counterZone, party, false, undefined, names);
    if (served.length > 0) ok(await serve(venue(), party, id, ...served));
    return id;
  }

  const CANCELLED = { status: "abandoned", party: "closed", ...NOTHING, owing: null };
  const TORTE_OWED = { status: "placed", dishes: ["Torte 1800"], filed: [TARTA], owing: 1800 };
  const SENT = ["Torte 1800", "Octopus 2000"];
  const ALL_SENT = { dishes: SENT, filed: [{ total: 3800, vat: ["34.54 + 3.46"] }] };
  const LESS_ADVANCE = { dishes: SENT, filed: [{ total: 3300, vat: ["29.99 + 3.01"] }] };
  const TWO_RATES = { filed: [{ total: 3850, vat: ["15.00 + 1.50", "18.18 + 3.82"] }] };
  const advance = (tabId: string) => advances.advance(tabId, "5.00");
  const counter = () => sentCounterOrder(venue(), counterZone, [TORTE]);

  it.each<[string, () => Promise<string>, object]>([
    ["one dish served", () => bill([TORTE]), TORTE_OWED],
    ["nothing served", () => bill([]), CANCELLED],
    ["5.00 paid", () => bill([], paid), { ...ALL_SENT, owing: 3300 }],
    ["an advance of 5.00", () => bill([], advance), { ...LESS_ADVANCE, owing: 3300 }],
    ["its receipt printed", () => bill([], printIt), { filed: [{ total: -1000 }], owing: 3800 }],
    ["5.00 paid and given back, nothing served", () => bill([], givenBack), CANCELLED],
    ["5.00 paid and given back, one served", () => bill([TORTE], givenBack), TORTE_OWED],
    ["one dish cancelled, its charge kept", () => bill([], keepCharge), TORTE_OWED],
    ["half of one dish served", () => bill([], halfServed), TORTE_OWED],
    ["two VAT rates served", twoRates, { ...TWO_RATES, owing: 3850 }],
    ["a sent Counter order", counter, { ...CANCELLED, party: null }],
    [
      "a Counter order moved to a table, nothing served",
      () => moved(),
      { ...CANCELLED, dishes: SENT },
    ],
    [
      "a Counter order moved to a table, one served",
      () => moved(TORTE),
      { ...ALL_SENT, owing: 3800 },
    ],
  ])("charges what it should of a bill with %s", async (_, setUp, expected) => {
    const billId = await setUp();
    const closing = await job();

    expect(await closing.pass()).toBeNull();

    const { owing } = venue().db.get<{ owing: number | null }>(sql`select (select amount
        from unpaid_departures where working_order_id = ${billId}) as owing`)!;
    expect({ ...(await standing(billId)), owing }).toMatchObject(expected);
    const after = everything();
    expect(await closing.pass()).toBeNull();
    expect(await (await job()).pass()).toBeNull();
    expect(everything()).toEqual(after);
  });

  it("logs each dish it takes off, sent or held, naming nobody", async () => {
    const billId = await bill([]);
    const lines = (await dishesOf(venue(), billId)).map(({ id }) => ({ line: id, actor: null }));

    expect(await (await job()).pass()).toBeNull();

    expect(lines).toHaveLength(3);
    expect(
      venue().db.all(sql`select line_id as line, actor_id as actor from order_events
        where kind = 'dish.cancelled' and from_order_id = ${billId} order by rowid`),
    ).toEqual(lines);
  });

  it("ends a bill left with no dish though a discount of a fixed amount was held on it", async () => {
    const billId = await onlyHeld();
    const reasonId = await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house));
    await inTx(venue(), (tx) =>
      holdDiscount(
        tx,
        { reasonId: { complaint: reasonId }, staffId: venue().operatorId },
        { workingOrderId: billId, action: "discount_amount", percentBp: null, amount: 500 },
      ),
    );

    expect(await (await job()).pass()).toBeNull();

    expect(await standing(billId)).toEqual({
      status: "abandoned",
      party: "closed",
      ...NOTHING,
      overpaid: 0,
    });
  });

  it("leaves a dish waiting at the pass on the bill, off sale since, and takes the held one off", async () => {
    const { tabId } = await orderedAtThePass(() => seatedWith(venue(), TORTE));
    await add(tabId, "Croquettes");
    await storeCash(venue(), tabId, "5.00");
    expect(
      venue().db.all(sql`select l.name, t.fired_at as fired, t.requested_at is not null as asked
        from working_order_lines l left join ticket_items t on t.working_order_line_id = l.id
        where l.working_order_id = ${tabId} order by l.line_no`),
    ).toEqual([
      { name: TORTE, fired: null, asked: 1 },
      { name: "Croquettes", fired: null, asked: 0 },
    ]);
    const sell = (active: number) =>
      venue().db.run(sql`update products set active = ${active} where name = 'Torte'`);

    sell(0);
    try {
      expect(await (await job()).pass()).toBeNull();
    } finally {
      sell(1);
    }

    expect(await standing(tabId)).toEqual({
      status: "placed",
      party: "closed",
      dishes: ["Torte 1800"],
      filed: [TARTA],
      overpaid: 0,
    });
    // Its sentence is about a paid order.
    expect(
      venue().db.all(sql`select id from incidents where code = 'route.dish_not_sent'
        and json_extract(params, '$.workingOrderId') = ${tabId}`),
    ).toEqual([]);
  });

  it("names nobody, and tells the kitchen nothing", async () => {
    const billId = await printedThenReopened("Octopus");
    const jobs = () => venue().db.all(sql`select id from print_jobs where sale_id is null`);
    const before = jobs();
    const [lineId] = venue().db.all<{ id: string }>(
      sql`select id from working_order_lines where working_order_id = ${billId}
        and name = 'Croquettes'`,
    );

    expect(await (await job()).pass()).toBeNull();

    expect(jobs()).toEqual(before);
    expect(
      venue().db.all(sql`select quantity, was_started as started, actor_id as actor,
        by_close as byClose from line_service_cancellations where line_id = ${lineId!.id}`),
    ).toEqual([{ quantity: 1000, started: 0, actor: null, byClose: 1 }]);
  });

  it.each<[string, () => Promise<string>]>([
    ["hold ticket", () => onlyHeld()],
    ["ticket", async () => (await seatedWith(venue(), "Octopus")).tabId],
  ])("prints no cancellation for one whose %s the kitchen has", async (_, setUp) => {
    const { db } = venue();
    const { id: stationId } = db.get<{ id: string }>(
      sql`select id from kitchen_stations where is_default = 1`,
    )!;
    const { id: printerId } = await receiptPrinter(venue());
    await inTx(venue(), async (tx) => {
      await attachPrinterToStation(tx, { stationId, printerId });
      await setStationPrinting(tx, { printHeldWork: true }, [stationId]);
    });
    const kitchenPaper = () =>
      db.all(sql`select id from print_jobs where printer_id = ${printerId}`);
    try {
      const billId = await setUp();
      expect(kitchenPaper()).toHaveLength(1);

      expect(await (await job()).pass()).toBeNull();

      expect(await standing(billId)).toMatchObject({ status: "abandoned", dishes: [] });
      expect(kitchenPaper()).toHaveLength(1);
    } finally {
      await inTx(venue(), async (tx) => {
        await tx
          .update(kitchenStations)
          .set({ printHeldWork: false, printerIds: [] })
          .where(eq(kitchenStations.id, stationId));
      });
    }
  });

  it("drops the unsent basket of a bill it leaves with no dish", async () => {
    const billId = await onlyHeld("5.00");
    await steps.receipts.draft(partyOf(billId), billId, offerFor("Small plate"));

    expect(await (await job()).pass()).toBeNull();

    expect(venue().db.all(sql`select state from order_drafts where bill_id = ${billId}`)).toEqual([
      { state: "discarded" },
    ]);
  });

  it("frees a table that ordered nothing and had its money given back, filing nothing", async () => {
    const { tabId } = await seatedWith(venue());
    await refundCashAsManager(venue(), tabId, await storeCash(venue(), tabId, "5.00"), "5.00");

    expect(await (await job()).pass()).toBeNull();

    expect(await standing(tabId)).toEqual({
      status: "abandoned",
      party: "closed",
      ...NOTHING,
      overpaid: 0,
    });
  });

  it("removes the emptied group, saying the day close did it", async () => {
    const billId = await heldCroquettes();
    const partyId = partyOf(billId);

    expect(await (await job()).pass()).toBeNull();

    expect(
      venue().db
        .all(sql`select actor_id as actor, actor_device_id as device, detail from order_events
        where kind = 'group.removed' and party_id = ${partyId}`),
    ).toEqual([{ actor: null, device: null, detail: '{"source":"business_day_close"}' }]);
  });

  it("takes it off a reopened bill, filing nothing when its receipt never had it", async () => {
    const { tabId } = await settled.settledCardBill();
    await reopen(tabId);
    await add(tabId, "Small plate");

    expect(await (await job()).pass()).toBeNull();

    expect(await standing(tabId)).toMatchObject({
      status: "settled",
      dishes: ["Octopus 2000", "Croquettes 1000"],
      filed: [],
      overpaid: 0,
    });
    expect(steps.reopeningOf(tabId)).toMatchObject({ how: "day_close", closedBy: null });
  });

  it.each<[string, () => Promise<string>, Partial<Expected>]>([
    [
      "correcting its 30.00 receipt by 10.00",
      () => printedThenReopened("Octopus"),
      { status: "placed", filed: [{ total: -1000, vat: ["-9.09 + -0.91"] }] },
    ],
    [
      "correcting it to nothing when every dish was held",
      () => printedThenReopened(),
      { status: "settled", filed: [{ total: -3000, vat: ["-27.27 + -2.73"] }] },
    ],
  ])("takes it off a reopened bill, %s", async (_, setUp, expected) => {
    const billId = await setUp();

    expect(await (await job()).pass()).toBeNull();

    expect(await standing(billId)).toMatchObject(expected);
    const after = everything();
    expect(await (await job()).pass()).toBeNull();
    expect(everything()).toEqual(after);
  });

  it("leaves a paid online order for a later day whole, and takes it off once its day has passed", async () => {
    const id = await heldCounterOrder(venue(), counterZone, [TORTE]);
    await storeCash(venue(), id, "18.00");
    const later = new Date((await nextDayAt(venue().db)).getTime() + 2 * 86_400_000);
    await wantedAt(id, later);
    const before = everything();

    expect(await (await job()).pass()).toBeNull();
    expect(everything()).toEqual(before);

    const past = new Date(Date.now() - 86_400_000).toISOString();
    venue().db.run(sql`update collection_schedule set wanted_at = ${past} where order_id = ${id}`);
    expect(await (await job()).pass()).toBeNull();
    expect(await standing(id)).toMatchObject({ status: "settled", ...NOTHING, overpaid: 1800 });
  });

  /** A card part payment of 5.00 waiting on another bill, for dishes of `billId`. */
  async function payingItsDishes(billId: string) {
    const { tabId: items } = await seatedWith(venue(), "Small beer");
    venue().db.run(sql`update working_orders set items_paid_from = ${billId} where id = ${items}`);
    const paymentId = await strandedPending(venue(), items, 100);
    return () => failed(paymentId);
  }

  const failed = (paymentId: string) =>
    venue().db.run(sql`update bill_payments set state = 'failed', failed_at = created_at
      where id = ${paymentId}`);

  async function cardWaiting(billId: string) {
    const paymentId = await strandedPending(venue(), billId, 500);
    return () => failed(paymentId);
  }

  async function cardUnanswered(billId: string) {
    const paymentRef = randomUUID();
    await inTx(venue(), (tx) =>
      insertAttempting(tx, {
        origin: venue().cfg.origin,
        nodeId: venue().cfg.nodeId,
        workingOrderId: brandWorkingOrderId(billId),
        provider: "fake",
        paymentRef,
        amount: decimal("5.00"),
      }),
    );
    return () =>
      venue().db.run(sql`update payments set state = 'failed' where payment_ref = ${paymentRef}`);
  }

  async function refundWaiting(billId: string) {
    const paymentId = await storeCash(venue(), billId, "5.00");
    const { db, deviceId, cfg, operatorId, adminId } = venue();
    const id = randomUUID();
    db.run(sql`insert into refunds (id, bill_payment_id, submission_id, fingerprint, applied_amount,
        tip_amount, method, reason, state, source, device_id, node_id, created_at, requested_by,
        authorized_by, provider, provider_payment_ref)
      values (${id}, ${paymentId}, ${randomUUID()}, 'pending', 500, 0, 'card', 'x', 'pending',
        'device', ${deviceId}, ${cfg.nodeId}, ${new Date().toISOString()}, ${operatorId},
        ${adminId}, 'fake', ${randomUUID()})`);
    return () =>
      db.run(sql`update refunds set state = 'failed', failed_at = created_at where id = ${id}`);
  }

  const WAITS: [string, (billId: string) => Promise<() => unknown>][] = [
    ["a card payment is under way", cardWaiting],
    ["a card's answer never came", cardUnanswered],
    ["a refund is under way", refundWaiting],
    ["a card pays for its dishes from another bill", payingItsDishes],
  ];

  describe.each<[string, () => Promise<string>, number]>([
    ["an ordinary bill", () => heldCroquettes(), 2000],
    ["a reopened bill", () => printedThenReopened("Octopus"), -1000],
    ["a printed bill", () => printed("Octopus"), -1000],
  ])("on %s", (_, setUp, total) => {
    it.each(WAITS)("every wait writes nothing: %s", async (_wait, start) => {
      const billId = await setUp();
      const end = await start(billId);
      const closing = await job();
      const before = everything();

      expect(await closing.pass()).toBeNull();
      expect(everything()).toEqual(before);

      end();
      expect(await closing.pass()).toBeNull();
      expect(await standing(billId)).toMatchObject({ filed: [{ total }] });
      expect(dishesOn(billId)).not.toContain("Croquettes 1000");
    });
  });

  it.each(WAITS)("a printed bill with every dish sent waits too: %s", async (_wait, start) => {
    const billId = await printed("Octopus", "Croquettes");
    const end = await start(billId);
    const closing = await job();
    const leftUnpaid = () =>
      venue().db.all(sql`select id from unpaid_departures where working_order_id = ${billId}`);
    const before = everything();

    expect(await closing.pass()).toBeNull();
    expect(everything()).toEqual(before);
    expect(leftUnpaid()).toEqual([]);

    end();
    expect(await closing.pass()).toBeNull();
    expect(leftUnpaid()).toHaveLength(1);
  });

  it.each<[string, () => Promise<string>]>([
    ["one dish of two on hold", () => heldCroquettes()],
    ["every dish on hold", () => onlyHeld()],
  ])("every wait writes nothing: an advance's correction is open, %s", async (_, setUp) => {
    const billId = await setUp();
    const advance = await advances.advance(billId, "5.00");
    const reasonId = await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house));
    const gross = "5.00";
    await openedCorrection(
      venue(),
      advance,
      {
        submissionId: randomUUID(),
        gross,
        reasonId,
        note: "Sent back",
        expectedSplit: await previewedSplit(venue(), advance, { gross }),
        override: { personId: venue().adminId, pin: "1234" },
      },
      venue().cookie,
    );
    const before = everything();

    expect(await (await job()).pass()).toBeNull();

    expect(everything()).toEqual(before);
  });

  it.each([[[]], [[TORTE]]])("a refusal after the dish came off puts it back: %j", async (sent) => {
    const billId = await heldCroquettes();
    for (const name of sent) await add(billId, name, "fire");
    const { editorVersion, draftId, draftRevision } = await inTx(venue(), (tx) =>
      readBillEditState(tx, billId),
    );
    const { revision } = venue().db.get<{ revision: number }>(
      sql`select revision from working_orders where id = ${billId}`,
    )!;
    const domicile = (value: string | null) =>
      inTx(venue(), (tx) => tx.update(taxpayer).set({ taxpayerDomicile: value }));
    await domicile("Calle Fiscal 8, Madrid");
    ok(
      await send(
        venue().app,
        venue().cookie,
        "PUT",
        `/api/working-orders/${billId}/invoice-choice`,
        {
          revision,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Harbour Foods",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          expectedEdit: { billId, editorVersion, draftId, draftRevision },
        },
      ),
    );
    await domicile(null);
    const before = everything();
    const closing = await job();
    try {
      expect(await closing.pass()).toBe("fiscal.taxpayer_domicile_missing");
      expect(everything()).toEqual(before);
    } finally {
      await domicile("Calle Fiscal 8, Madrid");
    }

    expect(await closing.pass()).toBeNull();
    expect(await standing(billId)).toMatchObject({ dishes: ["Octopus 2000"], filed: [OCTOPUS] });
  });

  it("takes it off a Counter order that still owes without it", async () => {
    const billId = await counterWithAddition("5.00");

    expect(await (await job()).pass()).toBeNull();

    expect(await standing(billId)).toEqual({
      status: "placed",
      party: null,
      dishes: ["Torte 1800"],
      filed: [TARTA],
      overpaid: 0,
    });
  });

  async function reopenedNextDay(tabId: string) {
    const { clock, appAt } = venue();
    const at = await nextDayAt(venue().db);
    const app = appAt({ ...clock, now: () => ({ ...clock.now(), instant: at }) });
    ok(await reopenInPlace(venue(), tabId, { app, approver: settled.ADMIN_PIN() }));
  }

  it.each<[string, (tabId: string) => Promise<void>]>([
    ["a bill reopened since the day began", reopenedNextDay],
    [
      "a reopened online order for a later day",
      async (tabId) => {
        await reopen(tabId);
        const { startAt } = businessDayBounds(
          await inTx(venue(), readVenueClock),
          businessDayAt(await inTx(venue(), readVenueClock), await nextDayAt(venue().db)),
        );
        await wantedAt(tabId, new Date(Date.parse(startAt) + 7_200_000));
      },
    ],
  ])("keeps it on %s, though an older bill holds one of its dishes", async (_, reopening) => {
    const { partyId, tabId } = await seatedWith(venue(), "Octopus", TORTE);
    ok(await serve(venue(), { partyId }, tabId, TORTE));
    await add(tabId, "Croquettes");
    ok(await printBill(venue(), { partyId }, tabId, true));
    await reopening(tabId);
    const second = await moveToNewBill(tabId);
    const before = everything();
    const at = await nextDayAt(venue().db);
    const closing = await job();

    expect(await closing.pass()).toBeNull();

    expect(everything()).toEqual(before);
    expect(closing.logged).toEqual([
      {
        event: "close_of_day.left_open",
        fields: { workingOrderId: tabId, reason: "dish_not_made" },
      },
    ]);

    expect(await closing.pass(new Date(at.getTime() + 86_400_000))).toBeNull();
    expect(await standing(tabId)).toMatchObject({
      dishes: ["Octopus 2000", "Croquettes 0"],
      filed: [{ total: -2800 }],
    });
    expect(await standing(second)).toMatchObject({ dishes: ["Torte 1800"], filed: [TARTA] });
  });

  it("cancels a bill with only an unserved dish off a reopened bill's receipt, filing nothing", async () => {
    const { partyId, tabId } = await seatedWith(venue(), "Octopus", TORTE);
    ok(await printBill(venue(), { partyId }, tabId, true));
    await reopenedNextDay(tabId);
    const second = await moveToNewBill(tabId);
    const at = await nextDayAt(venue().db);
    const closing = await job();

    expect(await closing.pass()).toBeNull();
    expect(await standing(second)).toMatchObject({ status: "abandoned", filed: [] });
    expect(filedFor(venue().db, tabId)).toEqual([]);

    expect(await closing.pass(new Date(at.getTime() + 86_400_000))).toBeNull();
    expect(await standing(tabId)).toMatchObject({
      party: "closed",
      dishes: ["Octopus 2000"],
      filed: [{ total: -1800 }],
    });
    expect(filedFor(venue().db, second)).toEqual([]);
  });

  it("closes a reopened bill below its advance once its held dish is off", async () => {
    const billId = await advances.seated("Salad bowl", "Small plate");
    await advances.advance(billId, "20.00");
    await settled.pay(billId, "cash", "5.00");
    await reopen(billId);
    await onAdvance.discount(billId, "Salad bowl", "9.00");
    await add(billId, "Small plate");

    expect(await (await job()).pass()).toBeNull();

    expect(await standing(billId)).toMatchObject({
      status: "settled",
      dishes: ["Salad bowl 1100", "Small plate 500"],
      filed: [{ total: -500 }],
      overpaid: 900,
    });
  });
});

describe("the day close on a set menu with a dish never sent", () => {
  let spec: SpecVenue;

  useVenueDb({
    resetPerTest: false,
    migrations,
    timeoutMs: 60_000,
    setup: async (db) => {
      spec = await setupSetMenuSpecVenue(db);
    },
  });

  async function closeTheDay() {
    const job = newDayCloseJob(spec.venue, { at: await nextDayAt(spec.venue.db) });
    expect(await job.pass()).toBeNull();
  }

  it.each(["hold", "fire"] as const)(
    "charges the Soup its own 6.00 once the 14.00 menu lost its main course: %s",
    async (release) => {
      const { venue, daily } = spec;
      const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
      await sendSpecDishes(spec, bill, [{ dish: "Soup", from: daily }], "fire");
      await serveSpecBill(spec, bill.partyId, bill.tabId);
      await sendSpecDishes(spec, bill, [{ dish: "Hake", from: daily }], release);
      expect(await specGrouping(spec, bill.tabId)).toMatchObject({ total: 1400 });

      await closeTheDay();

      expect(await specGrouping(spec, bill.tabId)).toEqual({
        rows: [{ what: "Soup", price: 600, in: null }],
        total: 600,
      });
      expect(filedFor(venue.db, bill.tabId)).toEqual([{ total: 600, vat: ["5.45 + 0.55"] }]);
    },
  );

  it("still charges 14.00 for a three-course menu that lost only its drink", async () => {
    const { venue } = spec;
    const lunch = await addSpecLunch(spec);
    const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
    const from = { ...lunch, name: "Lunch menu", priceCents: 1400 };
    await sendSpecDishes(
      spec,
      bill,
      [
        { dish: "Soup", from },
        { dish: "Hake", from },
      ],
      "fire",
    );
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    await sendSpecDishes(spec, bill, [{ dish: "Lemonade" as SpecDish, from }], "hold");
    expect(await specGrouping(spec, bill.tabId)).toMatchObject({ total: 1400 });

    await closeTheDay();

    const { rows, total } = await specGrouping(spec, bill.tabId);
    expect(total).toBe(1400);
    expect(rows.map(({ what }) => what)).toEqual(["Soup", "Hake", "Lunch menu 1"]);
    expect(filedFor(venue.db, bill.tabId)).toEqual([{ total: 1400, vat: ["12.73 + 1.27"] }]);
  });
});
