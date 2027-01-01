import { unboundLineCohort } from "./testing/portion-bill.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { eq, inArray, sql, type Query } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core";
import { describe, expect, it, vi } from "vitest";
import {
  insertInChunks,
  orderGroups,
  parties,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { OPERATOR } from "./testing/party-venue.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { setCourseWarningMinutes } from "./testing/release-reminder.js";
import {
  createOfferedOrder,
  fireNewOrder,
  setupSplitExtrasVenue,
  useSplitExtrasDb,
} from "./testing/split-extras-venue.js";
import { listOrderGroups, readHeldCounts, readReleaseReminders } from "./order-group-reads.js";
import { startGroup } from "./order-group-records.js";
import { firedPassDishes, readScopedPassBoard } from "./pass-board.js";
import { readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { readPassCoverage } from "./pass-coverage.js";
import { foodOnItsWay } from "./delivery-release.js";
import { listCounterWaiting } from "./working-order-counter.js";
import {
  listStationQueues,
  readCookingQuantities,
  stationHasWork,
} from "./working-order-station-queue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function capture<T>(read: () => Promise<T>) {
  const queries: Query[] = [];
  const plans: { sql: string; details: string[]; lookupBills: string[] }[] = [];
  const prototype = SQLiteSelectBase.prototype as unknown as {
    _prepare(oneTime?: boolean): unknown;
    toSQL(): Query;
  };
  const prepare = prototype._prepare;
  const builder = vi.spyOn(prototype, "_prepare").mockImplementation(function (
    this: { toSQL(): Query },
    oneTime,
  ) {
    queries.push(this.toSQL());
    return prepare.call(this, oneTime);
  });
  const nativePrepare = DatabaseSync.prototype.prepare;
  const native = vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
    this: DatabaseSync,
    text,
  ) {
    const query = queries.filter((query) => query.sql === text).at(-1);
    const lookupBills: string[] = [];
    const observed = text.replace(
      'select "working_orders"."id" from "working_orders"',
      'select observe_service_bill("working_orders"."id") from "working_orders"',
    );
    if (observed !== text) {
      this.function("observe_service_bill", (id) => {
        lookupBills.push(String(id));
        return id;
      });
    }
    if (query !== undefined) {
      const explanation = nativePrepare.call(this, `explain query plan ${text}`);
      const rows = explanation.all(...(query.params as SQLInputValue[]));
      plans.push({ sql: text, details: rows.map((row) => String(row.detail)), lookupBills });
    }
    return nativePrepare.call(this, observed);
  });
  try {
    return { result: await read(), plans };
  } finally {
    native.mockRestore();
    builder.mockRestore();
  }
}

async function history(tx: Transaction, billId: string, count = 256, leaveOpen = false) {
  const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const [line] = await tx
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const [ticket] = await ticketItemsWithBill(tx).where(
    eq(workingOrderLines.workingOrderId, billId),
  );
  const ids = Array.from({ length: count }, () => ({ bill: randomUUID(), line: randomUUID() }));
  await insertInChunks(
    tx,
    workingOrders,
    ids.map((id, i) => ({
      ...bill!,
      id: id.bill,
      orderNumber: i + 100,
      partyId: null,
      billNumber: null,
      status: "open" as const,
      settledAt: null,
      collectedAt: null,
      kitchenTicketed: false,
    })),
  );
  await insertInChunks(
    tx,
    workingOrderLines,
    ids.map((id) => ({
      ...line!,
      ...unboundLineCohort,
      id: id.line,
      workingOrderId: id.bill,
      lineNo: 1,
      groupId: null,
      parentLineId: null,
    })),
  );
  await insertInChunks(
    tx,
    ticketItems,
    ids.map((id) => ({
      ...ticket!,
      id: randomUUID(),
      workingOrderId: id.bill,
      workingOrderLineId: id.line,
      state: "ready" as const,
    })),
  );
  if (!leaveOpen)
    await tx
      .update(workingOrders)
      .set({
        status: "settled",
        settledAt: "2025-01-01T12:00:00.000Z",
        collectedAt: "2025-01-01T12:01:00.000Z",
      })
      .where(
        inArray(
          workingOrders.id,
          ids.map((id) => id.bill),
        ),
      );
  return ids;
}

async function fixture() {
  useSplitExtrasDb(suite.db);
  const venue = await setupSplitExtrasVenue();
  const placed = await withTransaction(suite.db, async (tx) => {
    await setCourseWarningMinutes(tx, 10);
    const dish = { menuItemId: venue.tables.offerFor(venue.products.burger), quantity: "1" };
    return placeGroups(tx, venue.cfg, venue.party.partyId, {
      operatorId: OPERATOR,
      groups: [
        { release: "fire", lines: [dish] },
        {
          release: "hold",
          lines: [
            {
              ...dish,
              extras: [
                {
                  listId: venue.lists.burger,
                  picks: [{ productId: venue.products.chips, quantity: 1 }],
                },
              ],
            },
          ],
        },
      ],
    });
  });
  return { venue, heldId: placed.groups[1]!.id };
}

function expectLiveTicketLookup(details: string[]) {
  const plan = details.join("\n");
  expect(plan).toContain("working_orders_uncollected_idx");
  expect(plan).toMatch(/SEARCH working_order_lines .*\(working_order_id=\?\)/);
  expect(plan).toMatch(/SEARCH ticket_items .*\(working_order_line_id=\?\)/);
}

describe("current service reads with collected history", () => {
  it("finds live bills without visiting settled Counter history", async () => {
    const { venue } = await fixture();
    await withTransaction(suite.db, async (tx) => {
      const counter = await fireNewOrder(tx, venue.cfg, [
        { productId: venue.products.burger, quantity: "1" },
      ]);
      await tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: "2025-01-01T12:00:00.000Z" })
        .where(eq(workingOrders.id, counter));
      const query = parseBillsQuery(new URLSearchParams());
      const before = await readFindBills(tx, query);
      expect(before.rows.map((row) => row.workingOrderId).sort()).toEqual(
        [counter, venue.party.tabId].sort(),
      );
      await history(tx, counter);

      const execute = vi.spyOn(tx, "execute");
      const { after, statements } = await readFindBills(tx, query)
        .then((after) => ({
          after,
          statements: execute.mock.calls.map(([statement]) => statement),
        }))
        .finally(() => execute.mockRestore());
      expect(after).toEqual(before);

      const findPlans: string[] = [];
      const reopenedPlans: string[] = [];
      let pendingPlan: string | undefined;
      for (const statement of statements) {
        if (typeof statement === "string") continue;
        const explanation = await tx.execute<{ detail: string }>(
          sql`explain query plan ${statement}`,
        );
        const plan = explanation.rows.map(({ detail }) => detail).join("\n");
        if (plan.includes("MATERIALIZE ranked")) findPlans.push(plan);
        else if (/(SCAN|SEARCH) br\b/.test(plan)) reopenedPlans.push(plan);
        if (plan.includes("held") && plan.includes("bill_discounts")) pendingPlan = plan;
      }
      expect(pendingPlan).toMatch(/SEARCH wo USING .*\(id=\?\)/);
      expect(pendingPlan).not.toMatch(/SCAN l\b/);
      expect(reopenedPlans).toEqual([
        expect.stringMatching(/^SCAN br USING INDEX bill_reopenings_open_bill_key$/m),
      ]);
      expect(reopenedPlans[0]).not.toMatch(/SCAN (?!br )/);
      expect(findPlans).toHaveLength(2);
      for (const plan of findPlans) {
        expect(plan).toContain("working_orders_uncollected_idx");
        expect(plan).toContain("working_orders_status_idx");
        expect(plan).not.toMatch(/SCAN wo\b(?! USING INDEX working_orders_uncollected_idx)/);
      }
    });
  });

  it("reads Counter waiting without scanning historical bill lines", async () => {
    const { venue } = await fixture();
    const counterId = await withTransaction(suite.db, async (tx) => {
      const id = await fireNewOrder(tx, venue.cfg, [
        { productId: venue.products.burger, quantity: "1" },
      ]);
      await tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: "2025-01-01T12:00:00.000Z" })
        .where(eq(workingOrders.id, id));
      return id;
    });
    const read = () => listCounterWaiting({ db: suite.db });
    const before = await read();
    expect(before.map((row) => row.id)).toEqual([counterId]);
    await withTransaction(suite.db, (tx) => history(tx, counterId));
    const after = await capture(read);
    expect(after.result).toEqual(before);
    const discovery = after.plans.find(({ sql }) =>
      sql.includes('max(case when "ticket_items"."state"'),
    )!;
    const plan = discovery.details.join("\n");
    expect(plan).not.toMatch(/SCAN working_order_lines\b/);
    const perBill = plan.match(/CORRELATED SCALAR SUBQUERY[^]*?(?=\nUNION ALL|$)/g) ?? [];
    expect(perBill.map((lookups) => lookups.replace(/(?<=SUBQUERY) \d+/g, "").split("\n"))).toEqual(
      [
        [
          "CORRELATED SCALAR SUBQUERY",
          "SEARCH unpaid_departures USING COVERING INDEX unpaid_departures_working_order_key (working_order_id=? AND reopenings=?)",
          "CORRELATED SCALAR SUBQUERY",
          "SEARCH br USING INDEX bill_reopenings_working_order_idx (working_order_id=?)",
        ],
      ],
    );
    expect(plan).not.toMatch(
      /SCAN working_orders\b(?! USING INDEX working_orders_uncollected_idx)/,
    );
    expectLiveTicketLookup(discovery.details);
  });

  it("finds ticketed, uncollected bills through their own index", () => {
    const plan = suite.db.all<{ detail: string }>(sql`
      explain query plan select id from working_orders
      where collected_at is null and status <> ${"abandoned"} and kitchen_ticketed = 1
    `);
    expect(plan.map((row) => row.detail).join("\n")).toContain("working_orders_uncollected_idx");
    const control = suite.db.all<{ detail: string }>(sql`
      explain query plan select id from working_orders where collected_at is null and status <> ${"abandoned"}
    `);
    expect(control.map((row) => row.detail).join("\n")).not.toContain(
      "working_orders_uncollected_idx",
    );
  });

  it("keeps the uncollected bill index available to the pending-delivery filter", () => {
    const plan = suite.db.all<{ detail: string }>(sql`
      explain query plan select delivery_table_id, count(*)
      from ${workingOrders}
      where ${foodOnItsWay()}
      group by delivery_table_id
    `);
    expect(plan.map((row) => row.detail).join("\n")).toContain("working_orders_uncollected_idx");
  });

  it("looks up the requested parties and groups before their dishes", async () => {
    const { venue, heldId } = await fixture();
    await withTransaction(suite.db, async (tx) => {
      const read = async () => ({
        held: await readHeldCounts(tx, [venue.party.partyId]),
        reminders: await readReleaseReminders(tx, [venue.party.partyId]),
        groups: await listOrderGroups(tx, venue.party.partyId),
      });
      const before = await read();
      expect(before.held).toEqual(new Map([[venue.party.partyId, 1]]));
      expect(before.reminders).toEqual(
        new Map([[venue.party.partyId, { groupId: heldId, dueAt: null }]]),
      );
      await history(tx, venue.party.tabId);
      const after = await capture(read);
      expect(after.result).toEqual(before);
      const dishes = after.plans.filter(
        (plan) =>
          plan.sql.includes('from "working_order_lines"') &&
          plan.sql.includes('"parent_line_id" is null'),
      );
      expect(dishes).toHaveLength(3);
      for (const plan of dishes) {
        expect.soft(plan.details.join("\n")).not.toContain("working_order_lines_parent_idx");
        expect(plan.details.join("\n")).not.toMatch(/SCAN working_order_lines/);
      }
    });
  });

  it.each(["all stations", "selected stations"])(
    "finds pass board dishes through live bills for %s",
    async (scope) => {
      const { venue } = await fixture();
      await withTransaction(suite.db, async (tx) => {
        await history(tx, venue.party.tabId);
        const counterId = await fireNewOrder(tx, venue.cfg, [
          { productId: venue.products.burger, quantity: "1" },
        ]);
        const readyAt = new Date().toISOString();
        const [line] = await tx
          .select({ id: workingOrderLines.id })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, counterId));
        await tx
          .update(ticketItems)
          .set({ state: "ready", readyAt })
          .where(eq(ticketItems.workingOrderLineId, line!.id));
        await tx
          .update(workingOrders)
          .set({ status: "settled", settledAt: readyAt })
          .where(eq(workingOrders.id, counterId));
        const stationIds =
          scope === "all stations" ? null : [venue.stations.grill, venue.stations.fryer];
        const { plans, result } = await capture(() =>
          readScopedPassBoard(tx, { stationIds, zoneIds: null }),
        );
        expect(result.ready.map((card) => card.key)).toEqual([`bill:${counterId}`]);
        const discovery = plans.find(
          ({ sql }) =>
            sql.includes('from "ticket_items"') && !sql.includes('join "kitchen_stations"'),
        )!;
        expectLiveTicketLookup(discovery.details);
        const cards = plans.find(({ sql }) => sql.includes('left join "order_groups"'))!;
        expect(cards.details.join("\n")).toContain("MULTI-INDEX OR");
        expect(cards.details.join("\n")).not.toMatch(/SCAN (?:ticket_items|working_order_lines)\b/);
      });
    },
  );

  it("finds requested dishes for pass coverage through live bills", async () => {
    const { venue } = await fixture();
    await withTransaction(suite.db, async (tx) => {
      await history(tx, venue.party.tabId);
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      await placeGroups(tx, venue.cfg, venue.party.partyId, {
        operatorId: OPERATOR,
        groups: [
          {
            release: "fire",
            lines: [{ menuItemId: venue.tables.offerFor(venue.products.burger), quantity: "1" }],
          },
        ],
      });
      await setStationsWaitForPass(tx, false, [venue.stations.grill]);
      const { plans, result } = await capture(() => readPassCoverage(tx));
      expect(result.map(({ stationId, zoneId }) => [stationId, zoneId])).toEqual([
        [venue.stations.grill, venue.party.zoneId],
      ]);
      expectLiveTicketLookup(plans.find(({ sql }) => sql.includes('from "ticket_items"'))!.details);
    });
  });

  it("finds recently fired dishes for the station-output warning through live bills", async () => {
    const { venue } = await fixture();
    await withTransaction(suite.db, async (tx) => {
      await history(tx, venue.party.tabId);
      const { plans } = await capture(() => firedPassDishes(tx, "2025-01-01T00:00:00.000Z", false));
      expectLiveTicketLookup(plans.find(({ sql }) => sql.includes('from "ticket_items"'))!.details);
    });
  });

  it("finds station dishes through uncollected bills instead of the station's history", async () => {
    const { venue } = await fixture();
    await withTransaction(suite.db, async (tx) => {
      const stationIds = [venue.stations.grill, venue.stations.fryer, venue.stations.bar];
      const cooking = await readCookingQuantities(tx, stationIds);
      const before = await listStationQueues(tx, stationIds);
      expect(before.get(venue.stations.grill)).toHaveLength(1);
      expect(before.get(venue.stations.fryer)).toHaveLength(1);
      expect(before.get(venue.stations.bar)).toEqual([]);
      await history(tx, venue.party.tabId);
      const unticketed = randomUUID();
      await createOfferedOrder(tx, venue.cfg, unticketed, [
        { productId: venue.products.water, quantity: "1" },
      ]);
      await tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: "2025-01-01T12:00:00.000Z" })
        .where(eq(workingOrders.id, unticketed));
      const after = await capture(async () => ({
        cooking: await readCookingQuantities(tx, stationIds),
        queues: await listStationQueues(tx, stationIds),
        work: await stationHasWork(tx, venue.stations.grill),
        empty: await stationHasWork(tx, venue.stations.bar),
      }));
      expect(after.result).toEqual({ cooking, queues: before, work: true, empty: false });
      const items = after.plans.filter(
        (plan) =>
          plan.sql.includes('from "ticket_items"') &&
          plan.sql.includes('"ticket_items"."station_id" in'),
      );
      expect(items).toHaveLength(4);
      for (const plan of items) {
        expect(plan.lookupBills).toEqual([venue.party.tabId]);
        expect(plan.details.join("\n")).toContain("working_orders_uncollected_idx");
        expect(plan.details.join("\n")).toContain("ticket_items_working_order_line_id_key");
        expect(plan.details.join("\n")).toMatch(
          /SEARCH working_order_lines USING (?:COVERING )?INDEX working_order_lines_(?:order_idx|line_no_key) \(working_order_id=\?\)/,
        );
        expect(plan.details.join("\n")).not.toMatch(/SCAN (?:ticket_items|working_order_lines)\b/);
        expect(plan.details.join("\n")).not.toContain("ticket_items_waiting_idx");
        expect(plan.details.join("\n")).not.toContain("ticket_items_queue_idx");
      }
      await tx
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, venue.party.tabId));
      expect(await stationHasWork(tx, venue.stations.grill)).toBe(false);
      expect((await listStationQueues(tx, stationIds)).get(venue.stations.grill)).toEqual([]);
    });
  });
  it("keeps ready uncollected counter bills and excludes collected, abandoned and made-here work", async () => {
    const { venue } = await fixture();
    await withTransaction(suite.db, async (tx) => {
      const rows = await history(tx, venue.party.tabId, 4, true);
      const [collected, abandoned, madeHere, ready] = rows;
      await tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: "2025-01-01T12:00:00.000Z" })
        .where(inArray(workingOrders.id, [collected!.bill, madeHere!.bill, ready!.bill]));
      await tx
        .update(workingOrders)
        .set({ collectedAt: "2025-01-01T12:01:00.000Z" })
        .where(eq(workingOrders.id, collected!.bill));
      await tx
        .update(workingOrders)
        .set({ status: "abandoned", settledAt: null })
        .where(eq(workingOrders.id, abandoned!.bill));
      await tx
        .update(ticketItems)
        .set({ madeHere: true })
        .where(eq(ticketItems.workingOrderLineId, madeHere!.line));
      const measured = await capture(() => listStationQueues(tx, [venue.stations.grill]));
      const lookup = measured.plans.find((plan) => plan.sql.includes('from "ticket_items"'))!;
      expect(lookup.lookupBills).toContain(venue.party.tabId);
      expect(lookup.lookupBills).toContain(ready!.bill);
      expect(lookup.lookupBills).not.toContain(collected!.bill);
      expect(lookup.lookupBills).not.toContain(abandoned!.bill);
      const orders = measured.result.get(venue.stations.grill)!;
      expect(orders.map((order) => order.orderId).sort()).toEqual(
        [venue.party.tabId, ready!.bill].sort(),
      );
      const counter = orders.find((order) => order.orderId === ready!.bill)!;
      expect(counter.status).toBe("settled");
      expect(counter.items.map((item) => item.state)).toEqual(["ready"]);
      expect(orders.some((order) => order.orderId === collected!.bill)).toBe(false);
      expect(await stationHasWork(tx, venue.stations.grill)).toBe(true);
      await tx
        .update(workingOrders)
        .set({ collectedAt: "2026-01-01T12:00:00.000Z" })
        .where(inArray(workingOrders.id, [venue.party.tabId, ready!.bill]));
      expect(await stationHasWork(tx, venue.stations.grill)).toBe(false);
      expect(
        (await listStationQueues(tx, [venue.stations.grill])).get(venue.stations.grill),
      ).toEqual([]);
    });
  });

  it.each([{ statistics: false }, { statistics: true }])(
    "finds a party's next group number through the party and number-party indexes (statistics: $statistics)",
    async ({ statistics }) => {
      const { venue } = await fixture();
      const partyId = venue.party.partyId;
      await withTransaction(suite.db, async (tx) => {
        const own = await tx
          .select({ displayNumber: orderGroups.displayNumber })
          .from(orderGroups)
          .where(eq(orderGroups.partyId, partyId));
        expect(own.map((group) => group.displayNumber).sort()).toEqual([1, 2]);
        const others = Array.from({ length: 256 }, () => randomUUID());
        await insertInChunks(
          tx,
          parties,
          others.map((id) => ({
            id,
            state: "closed" as const,
            openedAt: "2025-01-01T12:00:00.000Z",
            openedBy: OPERATOR,
            closedAt: "2025-01-01T14:00:00.000Z",
            closedBy: OPERATOR,
          })),
        );
        await insertInChunks(
          tx,
          orderGroups,
          others.flatMap((other) =>
            [1, 2, 3, 4, 5, 6].map((n) => ({
              partyId: other,
              position: n,
              displayNumber: n,
              numberPartyId: other,
              state: "fired" as const,
              firedAt: "2025-01-01T12:30:00.000Z",
              firedBy: OPERATOR,
              submittedBy: OPERATOR,
            })),
          ),
        );
        // The shape moveGroupsToParty gives a group: held by another party, numbered in this one's sequence.
        await tx.insert(orderGroups).values({
          partyId: others[0]!,
          position: 7,
          displayNumber: 3,
          numberPartyId: partyId,
          state: "fired",
          firedAt: "2025-01-01T12:30:00.000Z",
          firedBy: OPERATOR,
          submittedBy: OPERATOR,
        });
        if (statistics) tx.execute(sql`analyze`);
        const statTables = tx.execute<{ name: string }>(
          sql`select name from sqlite_master where name = 'sqlite_stat1'`,
        ).rows;
        if (statistics)
          expect(
            tx.execute<{ stat: string }>(
              sql`select stat from sqlite_stat1 where idx = 'order_groups_number_party_idx'`,
            ).rows,
          ).toEqual([{ stat: expect.stringMatching(/^1539 /) }]);
        else expect(statTables).toEqual([]);
        const measured = await capture(() =>
          startGroup(tx, partyId, "hold", OPERATOR, "next_course"),
        );
        const [started] = await tx
          .select({
            displayNumber: orderGroups.displayNumber,
            numberPartyId: orderGroups.numberPartyId,
          })
          .from(orderGroups)
          .where(eq(orderGroups.id, measured.result));
        expect(started).toEqual({ displayNumber: 4, numberPartyId: partyId });
        const numbers = measured.plans.filter(
          (plan) =>
            plan.sql.includes('from "order_groups"') && plan.sql.includes('"number_party_id" = ?'),
        );
        expect(numbers).toHaveLength(1);
        const details = numbers[0]!.details.join("\n");
        expect(details).not.toMatch(/SCAN order_groups/);
        expect(details).toContain("order_groups_number_party_idx");
        expect(details).toContain("order_groups_party_idx");
      });
    },
  );
});
