import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readOrderDetail } from "./orders-detail.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { inTx, seatedHeldWith, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import {
  filedOf,
  heldCounterOrder,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { printBill, serve } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import "./errors.js";

describe("the alert on a bill the day close closed", () => {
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
  const { settled, ok, reopen } = steps;

  // The day close passes over a bill a restore marked, so no test's bill reaches the next test's pass.
  afterEach(() => inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

  /** Runs the day close three times, an hour into the business day after today's. */
  async function closeDay() {
    const { at } = await steps.nextDayClose();
    const job = newDayCloseJob(venue(), { at });
    expect(await job.pass()).toBeNull();
    expect(await job.pass()).toBeNull();
    expect(await newDayCloseJob(venue(), { at }).pass()).toBeNull();
    return job.logged;
  }

  const alertsOn = (billId: string) =>
    venue()
      .db.all<{ params: string; severity: string; source: string; sale: string; bill: string }>(
        sql`select params, severity, source, sale_id as sale, working_order_id as bill from incidents
          where code = 'bill.closed_at_day_end'
            and json_extract(params, '$.orderId') = ${billId} order by rowid`,
      )
      .map(({ params, ...row }) => ({ ...row, params: JSON.parse(params) as object }));

  const orderNumberOf = (billId: string) =>
    venue().db.get<{ n: number }>(
      sql`select order_number as n from working_orders where id = ${billId}`,
    )!.n;

  /** The alert's own words: what came off, what was not marked served, what was left owing. */
  const told = (billId: string) =>
    alertsOn(billId).map(({ params }) => {
      const { orderId, orderNumber, ...parts } = params as Record<string, unknown>;
      expect([orderId, orderNumber]).toEqual([billId, orderNumberOf(billId)]);
      return parts;
    });

  /** A table's Torte (18.00), sent, and Croquettes (10.00) on hold. */
  async function heldCroquettes({ served = false, cash = "" } = {}) {
    const party = await seatedWithOneHeld(venue(), [TORTE], "Croquettes");
    if (served) ok(await serve(venue(), party, party.tabId, TORTE));
    if (cash !== "") await storeCash(venue(), party.tabId, cash);
    return party;
  }

  async function sentTorte({ served = false, cash = "" } = {}) {
    const { partyId, tabId } = await seatedWith(venue(), TORTE);
    if (served) ok(await serve(venue(), { partyId }, tabId));
    if (cash !== "") await storeCash(venue(), tabId, cash);
    return tabId;
  }

  const OFF = { takenOff: "Croquettes", dishesTakenOff: true };
  const UNSERVED = { notServed: TORTE, dishesNotServed: true };
  const OWING = (owed: string) => ({ owed, leftUnpaid: true });

  it.each<[string, () => Promise<string>, object]>([
    [
      "a dish came off",
      async () => (await heldCroquettes({ served: true, cash: "28.00" })).tabId,
      OFF,
    ],
    ["it was left unpaid", () => sentTorte({ served: true }), OWING("18.00")],
    [
      "all three",
      async () => (await heldCroquettes({ cash: "5.00" })).tabId,
      { ...OFF, ...UNSERVED, ...OWING("13.00") },
    ],
    [
      "its every dish came off, each named once with how many",
      async () => (await seatedHeldWith(venue(), "Croquettes", TORTE, "Croquettes")).tabId,
      { takenOff: "Croquettes\u00a0×\u00a02, Torte", dishesTakenOff: true },
    ],
    [
      "two of a dish were not marked served, and one more came off",
      async () => {
        const party = await seatedWith(venue(), TORTE, TORTE);
        await addDish(venue(), party, venue().offerFor(TORTE), "hold");
        ok(await printBill(venue(), party, party.tabId, true));
        return party.tabId;
      },
      {
        ...{ takenOff: TORTE, dishesTakenOff: true },
        ...{ notServed: "Torte\u00a0×\u00a02", dishesNotServed: true },
        ...OWING("36.00"),
      },
    ],
    [
      "a dish came off its printed bill",
      async () => {
        const party = await heldCroquettes();
        ok(await printBill(venue(), party, party.tabId, true));
        return party.tabId;
      },
      { ...OFF, ...UNSERVED, ...OWING("18.00") },
    ],
    [
      "a dish came off its reopened bill",
      async () => {
        const party = await heldCroquettes({ served: true });
        ok(await printBill(venue(), party, party.tabId, true));
        await reopen(party.tabId);
        return party.tabId;
      },
      { ...OFF, ...OWING("18.00") },
    ],
    [
      "it was paid, then a refund left it owing",
      async () => {
        const bill = await settled.settledCardBill();
        ok(await settled.refund(bill.tabId, bill.cardId, "10.00"));
        return bill.tabId;
      },
      expect.objectContaining(OWING("10.00")) as object,
    ],
    [
      "a dish came off a Counter order",
      async () => {
        const id = await heldCounterOrder(venue(), counterZone, ["Croquettes"]);
        await storeCash(venue(), id, "10.00");
        return id;
      },
      OFF,
    ],
    [
      "a Counter order was left unpaid, its dishes not named",
      async () => {
        const id = await sentCounterOrder(venue(), counterZone, [TORTE, "Octopus"]);
        await storeCash(venue(), id, "20.00");
        return id;
      },
      OWING("18.00"),
    ],
  ])("is one row, saying so, when %s", async (_, setUp, parts) => {
    const billId = await setUp();

    await closeDay();

    expect(told(billId)).toEqual([parts]);
    expect(alertsOn(billId)).toMatchObject([{ severity: "warning", source: "business_day_close" }]);
  });

  it.each<[string, () => Promise<string>]>([
    ["a table paid and served", () => sentTorte({ served: true, cash: "18.00" })],
    ["a paid table whose dish was not marked served", () => sentTorte({ cash: "18.00" })],
    [
      "a paid Counter order",
      async () => {
        const id = await sentCounterOrder(venue(), counterZone, [TORTE]);
        await storeCash(venue(), id, "18.00");
        return id;
      },
    ],
    ["a table nobody ordered at", async () => (await seatedWith(venue())).tabId],
    [
      "a bill staff closed, whose table alone was still taken",
      async () => (await settled.settledCardBill()).tabId,
    ],
    [
      "a bill staff cancelled while it held money",
      async () => {
        const party = await heldCroquettes();
        ok(await printBill(venue(), party, party.tabId, true));
        await takeContribution(venue(), party.tabId, "5.00", { method: "cash", tip: "0.00" });
        ok(await cancelBillOnTill(venue(), party.tabId, { override: settled.ADMIN_PIN() }));
        return party.tabId;
      },
    ],
  ])("is not raised for %s", async (_, setUp) => {
    const billId = await setUp();

    await closeDay();

    expect(["settled", "abandoned"]).toContain(steps.billOf(billId).status);
    expect(alertsOn(billId)).toEqual([]);
  });

  it("is a row for each of two bills left with no dish, which have no receipt", async () => {
    const bills = [
      (await seatedHeldWith(venue(), "Croquettes")).tabId,
      (await seatedHeldWith(venue(), "Croquettes")).tabId,
    ];

    await closeDay();

    for (const bill of bills) {
      expect(filedOf(venue(), bill)).toEqual([]);
      expect(alertsOn(bill)).toMatchObject([{ sale: null, bill, params: OFF }]);
    }
  });

  it("names a dish as its line saved it, with its size", async () => {
    const { tabId } = await seatedHeldWith(venue(), "Croquettes");
    venue().db.run(sql`update working_order_lines set variant_name = 'Half'
      where working_order_id = ${tabId}`);
    venue().db.run(sql`update products set name = 'Renamed' where name = 'Croquettes'`);
    try {
      await closeDay();
    } finally {
      venue().db.run(sql`update products set name = 'Croquettes' where name = 'Renamed'`);
    }

    expect(told(tabId)).toEqual([{ ...OFF, takenOff: "Croquettes (Half)" }]);
  });

  it("gives no amount for a dish sold by weight", async () => {
    const { tabId } = await seatedHeldWith(venue(), "Croquettes", "Croquettes");
    venue().db.run(sql`update working_order_lines set unit_name = '{"en":"g"}', hardware_unit = 'g',
      count_as_portions = 0, sold_in_each = 0, quantity = 300000 where working_order_id = ${tabId}`);

    await closeDay();

    expect(told(tabId)).toEqual([OFF]);
  });

  it("names an order the Dashboard opens, also one left with no dish, payment or receipt", async () => {
    const { tabId } = await seatedHeldWith(venue(), "Croquettes");
    await closeDay();

    expect(alertsOn(tabId)).toMatchObject([{ params: { orderId: tabId } }]);
    const detail = await inTx(venue(), (tx) => readOrderDetail(tx, tabId, "all", false));
    expect(detail).toMatchObject({
      row: { id: tabId, status: "cancelled", total: "0.00", saleId: null },
      ...{ lines: [], payments: [] },
    });
  });

  it("is a new row when a later day close corrects the bill again, the first still open", async () => {
    const { tabId } = await heldCroquettes({ cash: "28.00" });
    await closeDay();
    await reopen(tabId);
    venue().db.run(sql`update working_order_lines set unit_price_gross = 3000, line_total = 3000
      where working_order_id = ${tabId} and name = 'Torte'`);

    await closeDay();

    expect(told(tabId)).toEqual([
      { ...OFF, ...UNSERVED },
      { ...UNSERVED, ...OWING("2.00") },
    ]);
    const [first, second] = alertsOn(tabId);
    expect(second!.sale).not.toBe(first!.sale);
  });

  it("is no row for a bill closed only for another one that took a dish of its, when neither a dish came off it nor it owes", async () => {
    const { from, to } = await steps.dishMovedBetweenPaidBills();

    await closeDay();

    for (const bill of [from, to]) expect(steps.billOf(bill).status).toBe("settled");
    expect(alertsOn(from)).toEqual([]);
    expect(told(to)).toEqual([
      { notServed: "Croquettes\u00a0×\u00a02", dishesNotServed: true, ...OWING("10.00") },
    ]);
  });

  it("names a dish that came off a bill closed only for another one that took a dish of its", async () => {
    const { from, to } = await steps.dishMovedBetweenPaidBills();
    await addDish(
      venue(),
      { partyId: steps.partyOf(from), tabId: from },
      venue().offerFor(TORTE),
      "hold",
    );

    await closeDay();

    expect(steps.billOf(to).status).toBe("settled");
    expect(steps.billOf(from).status).toBe("settled");
    expect(told(from)).toMatchObject([{ takenOff: TORTE, dishesTakenOff: true }]);
  });
});
