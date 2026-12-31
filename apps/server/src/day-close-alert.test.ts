import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { orderEvents, readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addDay, businessDayAt, businessDayBounds } from "@waitron/shared";
import { BOOKINGS_CUSTOMERS } from "@waitron/bookings";
import { bookingAdvanceServices } from "./booking-advance.js";
import { bookingReleaseDetail } from "./booking-release.js";
import { bookedParty } from "./testing/booked-party.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readOrderDetail } from "./orders-detail.js";
import { keptClosedByBox } from "./closed-by-box.js";
import { listOrdersTablePage, type OrderListFilter } from "./orders-list.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import { lineIdOf } from "./testing/adjustment-venue.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import {
  inTx,
  placedCounterBillMovedTo,
  seatedHeldWith,
  seatedWith,
  takeContribution,
} from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { storeCash } from "./testing/exactly-paid-fixture.js";
import { addFixtureExtra } from "./testing/portion-bill.js";
import { serveSent } from "./testing/serve-line.js";
import { offerProducts } from "./testing/zone-offers.js";
import { printBill, reopenInPlace, serve } from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import "./errors.js";

describe("the bills the day close closed", () => {
  let advanceVenue: AdvanceVenue;
  let nights = 0;

  useVenueDb({
    resetPerTest: false,
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 60_000,
    setup: async (db) => {
      advanceVenue = await provisionDayCloseVenue(db);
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
          ...{ ...keptClosedByBox(dates), ...also },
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

  const GRAMS = { unitName: { en: "g" }, hardwareUnit: "g" };

  const counterZone = async () =>
    (await inTx(venue(), (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" })))
      .zoneId;

  /** Types a dish in the bill's basket; the bill. */
  async function typed({ partyId, tabId }: { partyId: string; tabId: string }) {
    await receipts.draft(partyId, tabId, venue().offerFor(TORTE));
    return tabId;
  }

  /** Reopens `party`'s bill of two dishes, moves its Croquettes to a new bill and types a dish; paying
   * the new bill closes the first again, its basket kept. */
  async function closedWithBasket<P extends { partyId: string; tabId: string }>(party: P) {
    await reopen(party.tabId);
    const moved = await steps.moveToNewBill(party.tabId);
    await typed(party);
    await takeContribution(venue(), moved, "10.00");
    return party;
  }

  async function sentTorte({ served = false, cash = "" } = {}) {
    const party = await seatedWith(venue(), TORTE);
    if (served) ok(await serve(venue(), party, party.tabId));
    if (cash !== "") await storeCash(venue(), party.tabId, cash);
    return party;
  }

  it.each<[string, () => Promise<string>, string, object[]]>([
    ["paid in full", async () => (await sentTorte({ cash: "18.00" })).tabId, "paid", []],
    [
      "paid at a till, with a dish on hold",
      async () => {
        const { tabId } = await seatedWithOneHeld(venue(), [TORTE], "Croquettes");
        await settled.pay(tabId, "cash", "28.00");
        return tabId;
      },
      "paid",
      [off("Croquettes", "1", "10.00")],
    ],
    [
      "printed, with a basket alone to take off",
      async () => (await closedWithBasket(await steps.printedUnpaid())).tabId,
      "left_without_paying",
      [off(TORTE, "1", null)],
    ],
    [
      "cancelled, its like dishes in one line, one with an extra discounted, then the whole bill",
      async () => {
        const { tabId } = await seatedHeldWith(venue(), "Croquettes", TORTE, "Croquettes");
        const torte = await lineIdOf(venue(), tabId, 2);
        const extra = venue().offerFor("Octopus");
        await inTx(venue(), (tx) => addFixtureExtra(tx, venue().cfg, tabId, torte, extra));
        ok(await settled.discountDish(tabId, TORTE, "4.00"));
        ok(await settled.billDiscount(tabId, "3.00"));
        return tabId;
      },
      "cancelled",
      [off("Croquettes", "2", "20.00"), off(TORTE, "1", "34.00")],
    ],
    [
      "cancelled, a size sold by weight",
      async () => {
        const { tabId } = await seatedHeldWith(venue(), "Croquettes");
        venue().db
          .run(sql`update working_order_lines set variant_name = 'Half', hardware_unit = 'g',
          unit_name = '{"en":"g"}', count_as_portions = 0, sold_in_each = 0, quantity = 300000
          where working_order_id = ${tabId}`);
        return tabId;
      },
      "cancelled",
      [{ ...off("Croquettes", "300", "10.00"), variantName: "Half", ...GRAMS }],
    ],
    [
      "cancelled, with only a basket",
      async () => typed(await seatedWith(venue())),
      "cancelled",
      [off(TORTE, "1", null)],
    ],
    [
      "cancelled only as its table is freed, with only a basket",
      async () => {
        const { tabId: sold } = await settled.settledCardBill();
        const billId = await typed(await seatedWith(venue()));
        venue().db.run(sql`insert into returned_sale_bills (sale_id, working_order_id)
          select id, ${billId} from sales where working_order_id = ${sold}`);
        return billId;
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
      "reopened, printed and unpaid, with a basket",
      async () => {
        const party = await seatedWithOneHeld(venue(), [TORTE], "Croquettes");
        ok(await serve(venue(), party, party.tabId, TORTE));
        ok(await printBill(venue(), party, party.tabId, true));
        await reopen(party.tabId);
        return typed(party);
      },
      "left_without_paying",
      [off("Croquettes", "1", "10.00"), off(TORTE, "1", null)],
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
    ...[false, true].map((basket): [string, () => Promise<string>, string, object[]] => [
      `paid, then owing after a refund, when its table is freed${basket ? ", with a basket" : ""}`,
      async () => {
        const bill = await settled.settledCardBill();
        if (basket) await closedWithBasket(bill);
        ok(await settled.refund(bill.tabId, bill.cardId, "15.00"));
        return bill.tabId;
      },
      "paid",
      basket ? [off(TORTE, "1", null)] : [],
    ]),
    [
      "cancelled, sent at the Counter and then moved to a table",
      async () => placedCounterBillMovedTo(venue(), await counterZone(), await seatedWith(venue())),
      "cancelled",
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
    [
      "where staff only released a booking payment",
      async () => {
        const { billId, bookingId, advanceSaleId } = await bookedParty(advanceVenue, "Set dinner", {
          dishes: [],
          amount: "10.00",
          invoice: "ticket",
        });
        const services = bookingAdvanceServices(venue().cfg, {
          ...venue(),
          admission: testTradingAdmission(),
        });
        await inTx(venue(), async (tx) => {
          await services.applySeatedAdvances(tx, billId, venue().adminId, [advanceSaleId]);
          await tx.insert(orderEvents).values({
            kind: "booking.released",
            fromOrderId: billId,
            actorId: venue().operatorId,
            detail: await bookingReleaseDetail(tx, BOOKINGS_CUSTOMERS, billId, bookingId),
          });
        });
        return billId;
      },
    ],
    ["whose bill staff closed", async () => (await settled.settledCardBill()).tabId],
  ])("leave out a table %s, which is only freed", async (_, setUp) => {
    const billId = await setUp();

    const { night } = await closeDay();

    expect(["settled", "abandoned"]).toContain(steps.billOf(billId).status);
    expect(linesOf(billId)).toEqual([]);
    expect(await listed(night)).toEqual([]);
    expect(await numbersFor(night)).toEqual([]);
  });

  it.each(["paid", "unpaid"])("leave out one staff left %s, its basket dropped", async (end) => {
    const party = await closedWithBasket(await settled.settledCardBill());
    if (end === "unpaid") {
      ok(await settled.refund(party.tabId, party.cardId, "15.00"));
      ok(await settled.leaveUnpaid(party.partyId, party.tabId));
    }
    const detail = () => inTx(venue(), (tx) => readOrderDetail(tx, party.tabId, "all", false));
    const before = await detail();

    const { night } = await closeDay();

    expect(
      venue().db.all(sql`select state from order_drafts where bill_id = ${party.tabId}`),
    ).toEqual([{ state: "discarded" }]);
    const { party: table, ...bill } = await detail();
    expect({ ...bill, party: before.party }).toEqual(before);
    expect(table).toMatchObject({ closedBy: null, closedAtDayClose: true });
    expect(await listed(night)).toEqual([]);
    expect(await numbersFor(night)).toEqual([]);
  });

  it("show a dish moved onto another bill without its share of its old bill's discount", async () => {
    const { tabId } = await seatedHeldWith(venue(), "Croquettes", TORTE, "Octopus");
    const other = await steps.moveToNewBill(tabId);
    ok(await settled.billDiscount(tabId, "3.00"));
    await steps.moveDish(tabId, other, 3);
    await closeDay();
    const dishes = [{ total: "18.00" }, { name: "Octopus", total: "20.00" }];
    expect(await takenOff(other)).toMatchObject([{ dishes }]);
  });

  it("have one alert for the night, whose number a later close raises, and a new one once that is handled", async () => {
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

    const handled = { id: alert!.id, personId: null, handledAt: new Date() };
    await inTx(venue(), (tx) => markIncidentHandled(tx, handled));
    const last = await sentTorte({ served: true });
    await closeDay({ minutes: 480 });
    expect(await numbersFor(night)).toEqual([{ businessDay: night, count: 4 }]);
    expect(await idsFor(night)).toEqual([...first, late, last].map(({ tabId }) => tabId).sort());
  });

  it("have an alert for each night, and a bill closed on two is found on both", async () => {
    const party = await seatedWithOneHeld(venue(), [TORTE], "Croquettes");
    await storeCash(venue(), party.tabId, "18.00");
    const other = await sentTorte({ served: true });
    const first = await closeDay();
    await reopen(party.tabId);
    venue().db.run(sql`update parties set state = 'open', closed_at = null
      where id = ${party.partyId}`);
    await addDish(venue(), party, venue().offerFor("Octopus"), "hold");
    const last = await sentTorte({ served: true });
    const second = await closeDay({ later: 1 });

    expect(await numbersFor(first.night)).toEqual([{ businessDay: first.night, count: 2 }]);
    expect(await numbersFor(second.night)).toEqual([{ businessDay: second.night, count: 2 }]);
    expect(await idsFor(first.night)).toEqual([other.tabId, party.tabId].sort());
    expect(await idsFor(second.night)).toEqual([last.tabId, party.tabId].sort());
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
});
