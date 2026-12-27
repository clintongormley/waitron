import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addDay, businessDayAt, businessDayBounds } from "@waitron/shared";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readOrderDetail } from "./orders-detail.js";
import { listOrdersTablePage, type OrderListFilter } from "./orders-list.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { inTx, seatedHeldWith, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { sentCounterOrder, storeCash } from "./testing/exactly-paid-fixture.js";
import { seatWithNoAllergies } from "./testing/party-venue.js";
import {
  sendSpecDishes,
  serveSpecBill,
  setupSetMenuSpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { serveSent } from "./testing/serve-line.js";
import { printBill, reopenInPlace, serve } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import "./errors.js";

const migrations = migrationOptionsFor(manifestSets(), null);

describe("the bills the day close closed", () => {
  let advanceVenue: AdvanceVenue;
  let counterZone: string;
  let nights = 0;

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
  const { settled, ok, reopen, receipts } = steps;

  // Each test closes nights no other test does.
  beforeEach(() => void (nights += 3));
  // The day close passes over a bill a restore marked, so no test's bill reaches the next test's pass.
  afterEach(() => inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

  const clock = () => inTx(venue(), readVenueClock);

  /** Runs the day close `minutes` after the end of this test's night, or of one `later`; the night. */
  async function closeDay({ later = 0, minutes = 1 } = {}) {
    const venueClock = await clock();
    const night = addDay(businessDayAt(venueClock, new Date()), nights + later);
    const { endAt } = businessDayBounds(venueClock, night);
    const at = new Date(Date.parse(endAt) + minutes * 60_000);
    expect(await newDayCloseJob(venue(), { at }).pass()).toBeNull();
    return { night, at };
  }

  /** The unhandled alerts on the bills closed at the end of `night`. */
  const alertsFor = async (night: string) =>
    (await inTx(venue(), listOpenIncidents)).filter(
      ({ code, params }) =>
        code === "bill.closed_at_day_end" &&
        (params as { businessDay: string }).businessDay === night,
    );
  const numbersFor = async (night: string) => (await alertsFor(night)).map(({ params }) => params);

  const listed = async (night: string | "any", also: Partial<OrderListFilter> = {}) => {
    const dates = night === "any" ? night : { from: night, to: night, ...(await clock()) };
    const { rows, total } = await inTx(venue(), (tx) =>
      listOrdersTablePage(
        tx,
        {
          ...{ status: "all", credited: false, limit: 50, scope: "all" },
          ...{ dates, closedByBox: true, ...also },
        },
        { page: 0, sortKey: "", sortDirection: "descending" },
      ),
    );
    expect(total).toBe(rows.length);
    return rows;
  };
  const idsFor = async (night: string) => (await listed(night)).map(({ id }) => id).sort();

  const takenOff = async (billId: string) =>
    (await inTx(venue(), (tx) => readOrderDetail(tx, billId, "all", false))).takenOffByBox;

  const linesOf = (billId: string) =>
    venue().db.all(
      sql`select at from order_events where kind = 'bill.closed' and from_order_id = ${billId}`,
    );

  const off = (name: string, quantity: string, total: string | null) => ({
    ...{ name, variantName: null, quantity: `${quantity}.000`, total },
  });

  const typed = (party: { partyId: string; tabId: string }) =>
    receipts.draft(party.partyId, party.tabId, venue().offerFor(TORTE));

  async function sentTorte({ served = false, cash = "" } = {}) {
    const party = await seatedWith(venue(), TORTE);
    if (served) ok(await serve(venue(), party, party.tabId));
    if (cash !== "") await storeCash(venue(), party.tabId, cash);
    return party;
  }

  it.each<[string, () => Promise<string>, string, object[]]>([
    ["paid in full", async () => (await sentTorte({ cash: "18.00" })).tabId, "paid", []],
    [
      "left unpaid, with a dish never sent beside a basket",
      async () => {
        const party = await sentTorte({ served: true });
        await addDish(venue(), party, venue().offerFor("Croquettes"), "hold");
        await typed(party);
        return party.tabId;
      },
      "left_without_paying",
      [off("Croquettes", "1", "10.00"), off(TORTE, "1", null)],
    ],
    [
      "printed, with a basket alone to take off",
      async () => {
        const party = await sentTorte({ served: true });
        ok(await printBill(venue(), party, party.tabId));
        // The till refuses a basket on a printed bill, so this one is moved to it.
        const other = await seatedWith(venue());
        await typed(other);
        venue().db.run(sql`update order_drafts set party_id = ${party.partyId},
          bill_id = ${party.tabId} where bill_id = ${other.tabId}`);
        venue().db.run(sql`update working_orders
          set editor_id = iif(id = ${party.tabId}, ${venue().operatorId}, null)
          where id in (${party.tabId}, ${other.tabId})`);
        return party.tabId;
      },
      "left_without_paying",
      [off(TORTE, "1", null)],
    ],
    [
      "cancelled, its like dishes in one line",
      async () => (await seatedHeldWith(venue(), "Croquettes", TORTE, "Croquettes")).tabId,
      "cancelled",
      [off("Croquettes", "2", "20.00"), off(TORTE, "1", "18.00")],
    ],
    [
      "cancelled, with only a basket",
      async () => {
        const party = await seatedWith(venue());
        await typed(party);
        return party.tabId;
      },
      "cancelled",
      [off(TORTE, "1", null)],
    ],
    [
      "cancelled, its one dish already taken off by staff",
      async () => {
        const { tabId } = await seatedHeldWith(venue(), TORTE);
        await inTx(venue(), (tx) => cancelItemForTest(tx, venue().cfg, tabId, 1));
        return tabId;
      },
      "cancelled",
      [],
    ],
    [
      "reopened, printed and unpaid",
      async () => {
        const party = await seatedWithOneHeld(venue(), [TORTE], "Croquettes");
        ok(await serve(venue(), party, party.tabId, TORTE));
        ok(await printBill(venue(), party, party.tabId, true));
        await reopen(party.tabId);
        return party.tabId;
      },
      "left_without_paying",
      [off("Croquettes", "1", "10.00")],
    ],
    [
      "a Counter order",
      async () => {
        const id = await sentCounterOrder(venue(), counterZone, [TORTE]);
        await storeCash(venue(), id, "18.00");
        return id;
      },
      "paid",
      [],
    ],
    [
      "cancelled by staff while it held money",
      async () => {
        const party = await sentTorte();
        ok(await printBill(venue(), party, party.tabId, true));
        await takeContribution(venue(), party.tabId, "5.00");
        ok(await cancelBillOnTill(venue(), party.tabId, { override: settled.ADMIN_PIN() }));
        return party.tabId;
      },
      "cancelled",
      [],
    ],
    [
      "paid, then owing after a refund, when its table is freed",
      async () => {
        const bill = await settled.settledCardBill();
        ok(await settled.refund(bill.tabId, bill.cardId, "10.00"));
        return bill.tabId;
      },
      "paid",
      [],
    ],
  ])("are listed and counted: %s", async (_, setUp, status, dishes) => {
    const billId = await setUp();

    const { night, at } = await closeDay();

    expect(linesOf(billId)).toEqual([{ at: at.toISOString() }]);
    expect(await listed(night)).toMatchObject([{ id: billId, status }]);
    expect(await numbersFor(night)).toEqual([{ businessDay: night, count: 1 }]);
    expect(await takenOff(billId)).toEqual(dishes.length ? [{ at: at.toISOString(), dishes }] : []);
  });

  it.each<[string, () => Promise<string>]>([
    ["nobody ordered at", async () => (await seatedWith(venue())).tabId],
    ["whose bill staff closed", async () => (await settled.settledCardBill()).tabId],
  ])("leave out a table %s, which is only freed", async (_, setUp) => {
    const billId = await setUp();

    const { night } = await closeDay();

    expect(["settled", "abandoned"]).toContain(steps.billOf(billId).status);
    expect(linesOf(billId)).toEqual([]);
    expect(await listed(night)).toEqual([]);
    expect(await numbersFor(night)).toEqual([]);
  });

  it("have one alert for the night, whose number a later close raises", async () => {
    const first = [await sentTorte({ served: true }), await sentTorte({ cash: "18.00" })];
    const { night } = await closeDay();
    expect(await numbersFor(night)).toEqual([{ businessDay: night, count: 2 }]);
    const [alert] = await alertsFor(night);
    expect(alert).toMatchObject({ severity: "warning", source: "business_day_close" });

    // A bill closed twice in one night is still one bill.
    venue().db.run(sql`insert into order_events (id, kind, at, from_order_id, detail)
      select 'again', kind, at, from_order_id, detail from order_events
      where kind = 'bill.closed' and from_order_id = ${first[0]!.tabId}`);
    const late = await sentTorte({ served: true });
    await closeDay({ minutes: 420 });

    expect(await alertsFor(night)).toEqual([
      { ...alert, params: { businessDay: night, count: 3 } },
    ]);
    expect(await idsFor(night)).toEqual([...first, late].map(({ tabId }) => tabId).sort());
  });

  it("have a new alert for the whole night once the first is handled, which hides no bill", async () => {
    const { tabId: cancelled } = await seatedHeldWith(venue(), "Croquettes");
    const { night } = await closeDay();
    const { id } = (await alertsFor(night))[0]!;
    await inTx(venue(), (tx) =>
      markIncidentHandled(tx, { id, personId: null, handledAt: new Date() }),
    );
    expect(await idsFor(night)).toEqual([cancelled]);

    const { tabId: late } = await sentTorte({ served: true });
    await closeDay({ minutes: 420 });

    expect(await numbersFor(night)).toEqual([{ businessDay: night, count: 2 }]);
    expect(await idsFor(night)).toEqual([cancelled, late].sort());
  });

  it("have an alert for each night, and a bill closed on two is found on both", async () => {
    const other = await sentTorte({ served: true });
    const party = await seatedWithOneHeld(venue(), [TORTE], "Croquettes");
    await storeCash(venue(), party.tabId, "18.00");
    const first = await closeDay();
    await reopen(party.tabId);
    venue().db.run(sql`update parties set state = 'open', closed_at = null
      where id = ${party.partyId}`);
    await addDish(venue(), party, venue().offerFor("Octopus"), "hold");
    const second = await closeDay({ later: 1 });

    expect(await numbersFor(first.night)).toEqual([{ businessDay: first.night, count: 2 }]);
    expect(await numbersFor(second.night)).toEqual([{ businessDay: second.night, count: 1 }]);
    expect(await idsFor(first.night)).toEqual([other.tabId, party.tabId].sort());
    expect(await idsFor(second.night)).toEqual([party.tabId]);
    expect((await listed("any")).filter(({ id }) => id === party.tabId)).toHaveLength(1);
    expect(await listed(second.night, { status: "cancelled" })).toEqual([]);
    expect(await takenOff(party.tabId)).toEqual([
      { at: first.at.toISOString(), dishes: [off("Croquettes", "1", "10.00")] },
      { at: second.at.toISOString(), dishes: [off("Octopus", "1", "20.00")] },
    ]);
  });

  it("include one reopened today that a late close shuts on the way to an older bill", async () => {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    ok(await printBill(venue(), party, party.tabId, true));
    const venueClock = await clock();
    const night = addDay(businessDayAt(venueClock, new Date()), nights);
    const today = businessDayBounds(venueClock, night).endAt;
    const { clock: till, appAt } = venue();
    const app = appAt({ ...till, now: () => ({ ...till.now(), instant: new Date(today) }) });
    ok(await reopenInPlace(venue(), party.tabId, { app, approver: settled.ADMIN_PIN() }));
    const older = await steps.moveToNewBill(party.tabId);
    serveSent(venue(), older);
    venue().db.run(
      sql`update working_orders set trusted_opened_at = ${today} where id = ${party.tabId}`,
    );

    await closeDay();

    expect(linesOf(party.tabId)).toHaveLength(1);
    expect(await idsFor(night)).toEqual([older, party.tabId].sort());
    expect(await numbersFor(night)).toEqual([{ businessDay: night, count: 2 }]);
  });

  it("leave no line when the close fails", async () => {
    const { tabId } = await sentTorte({ served: true });
    venue().db.run(sql`create trigger refuse_departure before insert on unpaid_departures
      begin select raise(abort, 'departure refused'); end`);
    try {
      await expect(closeDay()).rejects.toThrow("departure refused");
    } finally {
      venue().db.run(sql`drop trigger refuse_departure`);
    }

    expect(steps.billOf(tabId).status).toBe("open");
    expect(linesOf(tabId)).toEqual([]);
  });

  it("keep their size, and the unit of one sold by weight", async () => {
    const { tabId } = await seatedHeldWith(venue(), "Croquettes");
    venue().db.run(sql`update working_order_lines set variant_name = 'Half', hardware_unit = 'g',
      unit_name = '{"en":"g"}', count_as_portions = 0, sold_in_each = 0, quantity = 300000
      where working_order_id = ${tabId}`);

    await closeDay();

    expect(await takenOff(tabId)).toMatchObject([
      {
        dishes: [
          { variantName: "Half", quantity: "300.000", unitName: { en: "g" }, hardwareUnit: "g" },
        ],
      },
    ]);
  });
});

describe("a set menu's dish the day close took off", () => {
  let spec: Awaited<ReturnType<typeof setupSetMenuSpecVenue>>;

  useVenueDb({
    resetPerTest: false,
    migrations,
    timeoutMs: 60_000,
    setup: async (db) => {
      spec = await setupSetMenuSpecVenue(db);
    },
  });

  it("is named without a price", async () => {
    const { venue, daily } = spec;
    const bill = await seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));
    await sendSpecDishes(spec, bill, [{ dish: "Soup", from: daily }], "fire");
    await serveSpecBill(spec, bill.partyId, bill.tabId);
    await sendSpecDishes(spec, bill, [{ dish: "Hake", from: daily }], "hold");
    const clock = await inTx(venue, readVenueClock);
    const { endAt } = businessDayBounds(clock, businessDayAt(clock, new Date()));

    expect(await newDayCloseJob(venue, { at: new Date(endAt) }).pass()).toBeNull();

    const detail = await inTx(venue, (tx) => readOrderDetail(tx, bill.tabId, "all", false));
    expect(detail.takenOffByBox).toEqual([
      { at: endAt, dishes: [{ name: "Hake", variantName: null, quantity: "1.000", total: null }] },
    ]);
  });
});
