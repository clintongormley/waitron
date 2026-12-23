import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { addGroupedTabRound, addTabRound } from "./testing/order-writer-fixture.js";
import { submitDraft } from "./order-drafts.js";
import {
  expectedDraftEditForTest,
  saveDraftForTest as saveDraft,
} from "./testing/draft-command-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull, sql, inArray } from "drizzle-orm";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  assignMenuToVenue,
  assignProductUnit,
  clearProductUnit,
  createMenu,
  createCategory,
  createProduct,
  updateProduct,
  units,
} from "@waitron/menu";
import {
  departments,
  diningTables,
  kitchenStations,
  lineServiceCancellations,
  orderGroups,
  parties,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createDepartment, createServiceZone } from "@waitron/venue-service";
import { setCourseWarningMinutes } from "./testing/release-reminder.js";
import { setNeedsClearingInEveryDepartment } from "./testing/needs-clearing.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { requestBill } from "./bill-request.js";
import { createCourse, createStation, setProductCourse } from "./kitchen.js";
import { readBillSignals } from "./table-signals.js";
import { checkQuietTable, snoozeTableWarning } from "./table-warnings.js";
import type { Logger } from "./logger.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { republishMenus } from "./testing/publish-menu.js";

import { fireGroup } from "./order-group-release.js";
import { snoozeReminder } from "./order-group-reminders.js";
import { readCurrentOrders, readHeldCounts } from "./order-group-reads.js";
import { placeGroupedRound, placeGroups } from "./testing/group-submit-fixture.js";
import { finishTable } from "./testing/party-close-fixture.js";
import { combineParties, joinTables, moveGuests } from "./testing/table-action-fixture.js";
import {
  BEER,
  billRow,
  cashContribution,
  commandFor,
  floorRow,
  inTx,
  nameParty,
  OPERATOR,
  order,
  orderForParty,
  pay,
  revisionOf,
  seatWithNoAllergies as seat,
  setOpenedAt,
  setupPartyVenue,
  split,
  type PartyVenue,
} from "./testing/party-venue.js";
import { serveLine } from "./testing/serve-line.js";
import { createTable } from "./testing/live-table.js";
import { offerProducts, routeProductTo } from "./testing/zone-offers.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { listHeldOrders } from "./working-order-held-read.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import {
  markGroupServed,
  markServed,
  restartQuietCountdown,
  unmarkServed,
} from "./working-order-serving.js";
import "./errors.js";

// The floor's attention signals (service spec §1; plan Task 10): several on one table at once, each
// read over the party's family, and the counter's tab list carrying the kitchen's two.
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function withBar(v: PartyVenue): Promise<string> {
  return inTx(v, async (tx) => {
    const { id } = await createStation(tx, { name: "Bar" });
    await routeProductTo(tx, v.productId(BEER), id);
    return id;
  });
}

/** The station the venue ships with. */
async function kitchenStationId(v: PartyVenue): Promise<string> {
  return inTx(v, async (tx) => {
    const [row] = await tx
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(eq(kitchenStations.isDefault, true));
    return row!.id;
  });
}

/** Every fired ticket item of the bill's lines named `name`, bumped to ready as a station does. */
async function makeReady(v: PartyVenue, billId: string, name: string): Promise<void> {
  await inTx(v, async (tx) => {
    const items = await tx
      .select({ id: ticketItems.id, state: ticketItems.state })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(
        and(
          eq(workingOrderLines.workingOrderId, billId),
          eq(workingOrderLines.name, name),
          isNotNull(ticketItems.firedAt),
        ),
      );
    for (const item of items) {
      if (item.state === "queued") await advanceTicketItem(tx, item.id, "preparing");
      if (item.state !== "ready") await advanceTicketItem(tx, item.id, "ready");
    }
  });
}

/** The bill's ticket items queued `minutes` ago, as though the kitchen had them that long. */
async function queuedAgo(v: PartyVenue, billId: string, minutes: number): Promise<void> {
  const at = new Date(Date.now() - minutes * 60_000).toISOString();
  await inTx(v, (tx) =>
    tx
      .update(ticketItems)
      .set({ queuedAt: at })
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          sql`(select id from working_order_lines where working_order_id = ${billId})`,
        ),
      ),
  );
}

/** Stores `iso` as the ready time of the bill's ticket items on line `lineNo`. */
async function setReadyAt(
  v: PartyVenue,
  billId: string,
  lineNo: number,
  iso: string | null,
): Promise<void> {
  const line = await lineId(v, billId, lineNo);
  await inTx(v, (tx) =>
    tx.update(ticketItems).set({ readyAt: iso }).where(eq(ticketItems.workingOrderLineId, line)),
  );
}

/** The earliest ready time stored on the bill's ticket items for the lines named `name`. */
async function readyAtOf(v: PartyVenue, billId: string, name: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({ at: sql<string>`min(${ticketItems.readyAt})` })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.name, name))),
  );
  expect(row!.at).toEqual(expect.any(String));
  return row!.at;
}

async function holdGroup(v: PartyVenue, partyId: string, ...names: string[]): Promise<string> {
  const placed = await inTx(v, (tx) =>
    placeGroups(tx, v.cfg, partyId, {
      groups: [
        {
          lines: names.map((name) => ({ menuItemId: v.item(name), quantity: "1" })),
          release: "hold",
        },
      ],
      operatorId: OPERATOR,
    }),
  );
  return placed.groups[0]!.id;
}

async function command(v: PartyVenue, partyId: string) {
  return { submissionId: randomUUID(), ...(await commandFor(v, partyId)) };
}

async function askForBill(v: PartyVenue, partyId: string): Promise<string> {
  const args = await command(v, partyId);
  const answer = await inTx(v, (tx) => requestBill(tx, partyId, true, args));
  return answer.billRequestedAt!;
}

async function billRequestedAt(v: PartyVenue, partyId: string): Promise<string | null> {
  const [row] = await inTx(v, (tx) =>
    tx.select({ at: parties.billRequestedAt }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.at;
}

async function remindAtOf(v: PartyVenue, groupId: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx.select({ at: orderGroups.remindAt }).from(orderGroups).where(eq(orderGroups.id, groupId)),
  );
  return row!.at!;
}

async function person(v: PartyVenue, displayName: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    seedPersons(tx, { displayName, pinHash: fixturePinHash("4321"), role: "staff" }),
  );
  return row!.id;
}

/** The line of the bill numbered `lineNo`. */
async function lineId(v: PartyVenue, billId: string, lineNo: number): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)),
      ),
  );
  return row!.id;
}

describe("the floor's attention signals", () => {
  it.each([
    { quantity: "150", hardwareUnit: "g" as const, precision: 0, measure: false },
    { quantity: "0.640", hardwareUnit: "kg" as const, precision: 3, measure: false },
    { quantity: "330", hardwareUnit: null, precision: 0, measure: true },
  ])(
    "counts a ready measured dish ($quantity, $hardwareUnit) as one item on the floor",
    async ({ quantity, hardwareUnit, precision, measure }) => {
      const v = await setupPartyVenue(suite.db);
      await inTx(v, async (tx) => {
        const [gram] = await tx
          .insert(units)
          .values({
            staffName: "Gram",
            staffAbbreviation: "g",
            name: { en: "Gram" },
            abbreviation: { en: "g" },
            hardwareUnit,
            precision,
            measure,
          })
          .returning({ id: units.id });
        await assignProductUnit(tx, v.productId("Burger"), gram!.id);
        await republishMenus(tx);
      });
      const table = await v.table("Table 2");
      const { tabId, partyId } = await seat(v, table);
      await inTx(v, (tx) =>
        addTabRound(tx, v.cfg, tabId, [{ menuItemId: v.item("Burger"), quantity }]),
      );
      await makeReady(v, tabId, "Burger");
      await inTx(v, (tx) => clearProductUnit(tx, v.productId("Burger")));

      const ready = (await floorRow(v, table)).signals.find((signal) => signal.kind === "ready");
      expect(ready).toMatchObject({ kind: "ready", byStation: [{ count: 1 }] });
      const current = await inTx(v, (tx) => readCurrentOrders(tx, partyId));
      expect(current.ungrouped).toMatchObject([{ countsWholePortions: false }]);
    },
  );

  it("counts a held zero-precision measure as one without changing the reminder", async () => {
    const v = await setupPartyVenue(suite.db);
    await inTx(v, async (tx) => {
      await setCourseWarningMinutes(tx, 10);
      const [measure] = await tx
        .insert(units)
        .values({
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { en: "Millilitre" },
          abbreviation: { en: "ml" },
          precision: 0,
          measure: true,
        })
        .returning({ id: units.id });
      await assignProductUnit(tx, v.productId("Burger"), measure!.id);
      await republishMenus(tx);
    });
    const table = await v.table("Table 2");
    const seated = await seat(v, table);
    const placed = await inTx(v, (tx) =>
      placeGroupedRound(
        tx,
        v.cfg,
        seated,
        {
          lines: [{ menuItemId: v.item("Burger"), quantity: "330" }],
          release: "hold",
        },
        OPERATOR,
      ),
    );
    await inTx(v, (tx) => clearProductUnit(tx, v.productId("Burger")));
    expect(await inTx(v, (tx) => readHeldCounts(tx, [seated.partyId]))).toEqual(
      new Map([[seated.partyId, 1]]),
    );
    expect((await floorRow(v, table)).party!.reminder).toEqual({
      groupId: placed.groups[0]!.id,
      dueAt: null,
    });
  });

  it("A725 ready signals sort opposite dish insertion order by station name", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const kitchen = await kitchenStationId(v);
    const table = await v.table("Table 2");
    const seated = await seat(v, table);
    await order(v, seated.tabId, "Burger", BEER);
    await makeReady(v, seated.tabId, "Burger");
    await makeReady(v, seated.tabId, BEER);
    expect((await floorRow(v, table)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: await readyAtOf(v, seated.tabId, BEER),
            readyWarningAfterMinutes: 3,
          },
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: await readyAtOf(v, seated.tabId, "Burger"),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
  });

  it("does not signal a made-here drink as ready at Bar", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const table2 = await v.table("Table 2");
    const { tabId } = await seat(v, table2);
    await order(v, tabId, BEER, "Burger");
    await makeReady(v, tabId, BEER);
    await inTx(v, (tx) =>
      tx
        .update(ticketItems)
        .set({ madeHere: true })
        .where(
          and(
            inArray(
              ticketItems.workingOrderLineId,
              sql`(select id from working_order_lines where working_order_id = ${tabId})`,
            ),
            eq(ticketItems.stationId, bar),
          ),
        ),
    );
    expect((await floorRow(v, table2)).signals).toEqual([]);
  });
  it("shows Table 2's ready drinks, its due held group and its bill request together; paying clears only the request, serving clears the drinks", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    await inTx(v, async (tx) => {
      const course = await createCourse(tx, { name: "First course" });
      await setProductCourse(tx, v.productId("Water"), course.id);
      await setCourseWarningMinutes(tx, 10);
    });
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    await orderForParty(v, partyId, ["Water"], tabId);
    await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, 1));
    await order(v, tabId, BEER, BEER, BEER);
    const mains = await holdGroup(v, partyId, "Burger");
    const snooze = await command(v, partyId);
    await inTx(v, (tx) => snoozeReminder(tx, v.cfg, partyId, mains, 15, snooze));
    await makeReady(v, tabId, BEER);
    const requestedAt = await askForBill(v, partyId);
    const barReady = {
      kind: "ready",
      byStation: [
        {
          stationId: bar,
          stationName: "Bar",
          count: 3,
          collection: expect.any(Object),
          oldestReadyAt: await readyAtOf(v, tabId, BEER),
          readyWarningAfterMinutes: 3,
        },
      ],
    };

    expect((await floorRow(v, table2)).signals).toEqual([
      barReady,
      { kind: "held", count: 1 },
      { kind: "release_due", groupId: mains, dueAt: await remindAtOf(v, mains) },
      { kind: "bill_requested", requestedAt },
    ]);

    const fire = await command(v, partyId);
    await inTx(v, (tx) => fireGroup(tx, v.cfg, partyId, mains, fire));
    await pay(v, tabId, "23.00");

    // Paid, but the drinks still wait at the bar.
    expect((await floorRow(v, table2)).signals).toEqual([barReady]);
    expect(await billRequestedAt(v, partyId)).toBeNull();

    for (const lineNo of [2, 3, 4]) {
      await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, lineNo));
    }

    expect((await floorRow(v, table2)).signals).toEqual([]);
  });

  it("A725 counts ready dishes by station name and serving takes them off", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const kitchen = await kitchenStationId(v);
    const table2 = await v.table("Table 2");
    const table8 = await v.table("Table 8");
    const two = await seat(v, table2);
    const eight = await seat(v, table8);
    await inTx(v, (tx) =>
      addGroupedTabRound(tx, v.cfg, two.tabId, [
        { menuItemId: v.item(BEER), quantity: "2" },
        { menuItemId: v.item(BEER), quantity: "1" },
        { menuItemId: v.item("Burger"), quantity: "1" },
      ]),
    );
    await order(v, eight.tabId, BEER);
    for (const [billId, name] of [
      [two.tabId, BEER],
      [two.tabId, "Burger"],
      [eight.tabId, BEER],
    ] as const) {
      await makeReady(v, billId, name);
    }
    const twoBar = await readyAtOf(v, two.tabId, BEER);
    const twoKitchen = await readyAtOf(v, two.tabId, "Burger");
    const eightBar = await readyAtOf(v, eight.tabId, BEER);

    expect((await floorRow(v, table2)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 3,
            collection: expect.any(Object),
            oldestReadyAt: twoBar,
            readyWarningAfterMinutes: 3,
          },
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: twoKitchen,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
    expect((await floorRow(v, table8)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: eightBar,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);

    const line1 = await lineId(v, two.tabId, 1);
    const serve = await command(v, two.partyId);
    await inTx(v, (tx) =>
      markServed(tx, v.cfg, two.partyId, [{ lineId: line1, quantity: "1" }], serve),
    );
    expect((await floorRow(v, table2)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 2,
            collection: expect.any(Object),
            oldestReadyAt: twoBar,
            readyWarningAfterMinutes: 3,
          },
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: twoKitchen,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);

    await inTx(v, (tx) => serveLine(tx, v.cfg, two.tabId, 1));
    await inTx(v, (tx) => serveLine(tx, v.cfg, two.tabId, 2));

    expect((await floorRow(v, table2)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: twoKitchen,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
    expect((await floorRow(v, table8)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: eightBar,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
  });

  it("counts a weighed dish as one and puts stations in name order", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const kitchen = await kitchenStationId(v);
    const octopusMenuItemId = await inTx(v, async (tx) => {
      const menu = await createMenu(tx, { name: "Weighed dishes" });
      const category = await createCategory(tx, { name: "Portions" });
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: "Octopus",
        customerName: { "es-ES": "Galician octopus" },
        kitchenName: "OCTOPUS",
        pricingUnit: "weight",
        unitPrice: "40.00",
      });
      await assignMenuToVenue(tx, menu.id);
      return (await offerProducts(tx, { zone: "tables" })).offerFor(product.id);
    });
    const table2 = await v.table("Table 2");
    const { tabId } = await seat(v, table2);
    await inTx(v, (tx) =>
      addTabRound(tx, v.cfg, tabId, [
        { menuItemId: octopusMenuItemId, quantity: "0.350" },
        { menuItemId: v.item(BEER), quantity: "1" },
      ]),
    );
    await makeReady(v, tabId, "Octopus");
    await makeReady(v, tabId, BEER);

    expect((await floorRow(v, table2)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: await readyAtOf(v, tabId, BEER),
            readyWarningAfterMinutes: 3,
          },
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: await readyAtOf(v, tabId, "Octopus"),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
  });

  it("warns of a long wait by the worst band over fired dishes still to serve", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { tabId } = await seat(v, table2);
    await order(v, tabId, "Burger");

    await queuedAgo(v, tabId, 6);
    expect((await floorRow(v, table2)).signals).toEqual([{ kind: "long_wait", band: "overdue" }]);

    await queuedAgo(v, tabId, 20);
    expect((await floorRow(v, table2)).signals).toEqual([{ kind: "long_wait", band: "forgotten" }]);

    await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, 1));
    expect((await floorRow(v, table2)).signals).toEqual([]);
  });

  it("does not count a held dish as waiting, however long ago it was taken", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    await holdGroup(v, partyId, "Burger");
    await queuedAgo(v, tabId, 20);
    const row = await floorRow(v, table2);

    expect(row.signals).toEqual([{ kind: "held", count: 1 }]);
  });

  it("does not let an old held dish turn the table's band, while an old fired one does", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    await order(v, tabId, BEER);
    await holdGroup(v, partyId, "Burger");
    const at = new Date(Date.now() - 16 * 60_000).toISOString();
    await inTx(v, (tx) =>
      tx.update(ticketItems).set({ queuedAt: at }).where(isNull(ticketItems.firedAt)),
    );

    expect((await floorRow(v, table2)).timingBand).toBe("fresh");

    await queuedAgo(v, tabId, 16);

    expect((await floorRow(v, table2)).timingBand).toBe("forgotten");
  });

  it("counts a released group's dish as waiting from when it was fired, not from when it was held", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    const mains = await holdGroup(v, partyId, "Burger");
    await queuedAgo(v, tabId, 20);
    const fire = await command(v, partyId);
    await inTx(v, (tx) => fireGroup(tx, v.cfg, partyId, mains, fire));

    const row = await floorRow(v, table2);

    expect(row.signals).toEqual([]);
    expect(row.timingBand).toBe("fresh");
  });

  it("names the held group and the staff name of a dish that became unavailable in it, cancels nothing, and clears once it is available again", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    // A dish in a fired group that became unavailable is already committed work: no signal for it.
    await orderForParty(v, partyId, ["Water"], tabId);
    const mains = await holdGroup(v, partyId, "Burger", "Paella");
    const setAvailable = (name: string, available: boolean) =>
      inTx(v, (tx) => updateProduct(tx, v.productId(name), { available }));

    await setAvailable("Burger", false);
    await setAvailable("Water", false);

    expect((await floorRow(v, table2)).signals).toEqual([
      { kind: "held", count: 2 },
      { kind: "held_unavailable", groupId: mains, lineNames: ["Burger"] },
    ]);
    const [group] = await inTx(v, (tx) =>
      tx.select({ state: orderGroups.state }).from(orderGroups).where(eq(orderGroups.id, mains)),
    );
    expect(group!.state).toBe("held");
    const held = await inTx(v, (tx) =>
      tx
        .select({ name: workingOrderLines.name })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.groupId, mains))
        .orderBy(workingOrderLines.lineNo),
    );
    expect(held.map((line) => line.name)).toEqual(["Burger", "Paella"]);

    await setAvailable("Burger", true);

    expect((await floorRow(v, table2)).signals).toEqual([{ kind: "held", count: 2 }]);
  });

  it("marks a table holding dishes with how many, with reminders off", async () => {
    const v = await setupPartyVenue(suite.db);
    await inTx(v, (tx) => setCourseWarningMinutes(tx, null));
    const table2 = await v.table("Table 2");
    const { partyId } = await seat(v, table2);
    await holdGroup(v, partyId, "Burger", "Burger", "Paella");

    expect((await floorRow(v, table2)).signals).toEqual([{ kind: "held", count: 3 }]);
  });

  it("counts each party's own held dishes, and stops once the group is fired", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const table3 = await v.table("Table 3");
    const two = await seat(v, table2);
    const three = await seat(v, table3);
    const mains = await holdGroup(v, two.partyId, "Burger", "Paella");
    await holdGroup(v, three.partyId, "Burger");

    expect((await floorRow(v, table2)).signals).toContainEqual({ kind: "held", count: 2 });
    expect((await floorRow(v, table3)).signals).toContainEqual({ kind: "held", count: 1 });

    const fire = await command(v, two.partyId);
    await inTx(v, (tx) => fireGroup(tx, v.cfg, two.partyId, mains, fire));

    expect((await floorRow(v, table2)).signals).not.toContainEqual(
      expect.objectContaining({ kind: "held" }),
    );
    expect((await floorRow(v, table3)).signals).toContainEqual({ kind: "held", count: 1 });
  });

  it("counts a held dish by what is left after a cancellation, a weighed dish as one, and no extra", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const seated = await seat(v, table2);
    const placed = await inTx(v, (tx) =>
      placeGroupedRound(
        tx,
        v.cfg,
        seated,
        {
          lines: [
            { menuItemId: v.item("Burger"), quantity: "2" },
            { menuItemId: v.item("Paella"), quantity: "2" },
          ],
          release: "hold",
        },
        OPERATOR,
      ),
    );
    const groupId = placed.groups[0]!.id;
    const lines = await inTx(v, (tx) =>
      tx
        .select({
          id: workingOrderLines.id,
          name: workingOrderLines.name,
          descriptions: workingOrderLines.descriptions,
          workingOrderId: workingOrderLines.workingOrderId,
          lineNo: workingOrderLines.lineNo,
        })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.groupId, groupId)),
    );
    const burger = lines.find((line) => line.name === "Burger")!;
    const riceDish = lines.find((line) => line.name === "Paella")!;
    const heldSignal = async () =>
      (await floorRow(v, table2)).signals.filter((signal) => signal.kind === "held");
    const cancel = (lineId: string, quantity: number) =>
      inTx(v, (tx) =>
        tx.insert(lineServiceCancellations).values({
          lineId,
          quantity,
          cancelledAt: new Date().toISOString(),
          wasStarted: false,
          actorId: OPERATOR,
        }),
      );

    await cancel(burger.id, 1000);
    expect(await heldSignal()).toEqual([{ kind: "held", count: 3 }]);

    await inTx(v, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ unitPrecision: 3, quantity: 350 })
        .where(eq(workingOrderLines.id, riceDish.id)),
    );
    expect(await heldSignal()).toEqual([{ kind: "held", count: 2 }]);

    await inTx(v, (tx) =>
      tx.insert(workingOrderLines).values({
        id: randomUUID(),
        workingOrderId: burger.workingOrderId,
        lineNo: Math.max(...lines.map((line) => line.lineNo)) + 1,
        name: "Cheese",
        descriptions: burger.descriptions,
        quantity: 2000,
        unitPriceGross: 100,
        lineTotal: 200,
        parentLineId: burger.id,
        groupId,
      }),
    );
    expect(await heldSignal()).toEqual([{ kind: "held", count: 2 }]);

    await inTx(v, (tx) =>
      tx
        .update(lineServiceCancellations)
        .set({ quantity: 2000 })
        .where(eq(lineServiceCancellations.lineId, burger.id)),
    );
    expect(await heldSignal()).toEqual([{ kind: "held", count: 1 }]);

    await cancel(riceDish.id, 350);
    expect(await heldSignal()).toEqual([]);
  });

  it("does not count a held dish on an abandoned bill", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    await holdGroup(v, partyId, "Burger");
    expect((await floorRow(v, table2)).signals).toContainEqual({ kind: "held", count: 1 });

    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, tabId)),
    );

    expect((await floorRow(v, table2)).signals).not.toContainEqual(
      expect.objectContaining({ kind: "held" }),
    );
  });

  it("readHeldCounts counts nothing for a party that is no longer open", async () => {
    const v = await setupPartyVenue(suite.db);
    const { partyId } = await seat(v, await v.table("Table 2"));
    await holdGroup(v, partyId, "Burger");
    expect(await inTx(v, (tx) => readHeldCounts(tx, [partyId]))).toEqual(new Map([[partyId, 1]]));

    await inTx(v, (tx) =>
      tx
        .update(parties)
        .set({ state: "closed", closedAt: new Date().toISOString() })
        .where(eq(parties.id, partyId)),
    );

    expect(await inTx(v, (tx) => readHeldCounts(tx, [partyId]))).toEqual(new Map());
  });

  it("readHeldCounts answers an empty list without reading", async () => {
    const v = await setupPartyVenue(suite.db);
    const { counts, statements } = await inTx(v, async (tx) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        return { counts: await readHeldCounts(tx, []), statements: prepare.mock.calls.length };
      } finally {
        prepare.mockRestore();
      }
    });

    expect(counts).toEqual(new Map());
    expect(statements).toBe(0);
  });

  it("gives joined tables the same signals, including those from a moved paid bill", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const table2 = await v.table("Table 2");
    const table8 = await v.table("Table 8");
    const into = await seat(v, table2);
    const from = await seat(v, table8);
    await order(v, from.tabId, BEER);
    await pay(v, from.tabId, "3.00");
    await makeReady(v, from.tabId, BEER);
    await order(v, into.tabId, "Water");
    const joining = {
      ...(await commandFor(v, into.partyId)),
      otherPartyId: from.partyId,
      expectedOtherPartyRevision: await revisionOf(v, from.partyId),
    };
    await inTx(v, (tx) => joinTables(tx, v.cfg, into.partyId, table8, joining));
    expect(await billRow(v, from.tabId)).toMatchObject({
      status: "settled",
      partyId: into.partyId,
    });

    const expected = [
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: await readyAtOf(v, from.tabId, BEER),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ];
    expect((await floorRow(v, table2)).signals).toEqual(expected);
    expect((await floorRow(v, table8)).signals).toEqual(expected);
    for (const tableId of [table2, table8]) {
      expect(await floorRow(v, tableId)).toMatchObject({ pendingToServe: 2, readyToServe: 1 });
    }
  });

  it("keeps a paid bill's dishes in the floor's figures until they are served", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { tabId } = await seat(v, table2);
    await order(v, tabId, BEER, "Water");
    await makeReady(v, tabId, BEER);
    await pay(v, tabId, "5.00");

    expect(await floorRow(v, table2)).toMatchObject({
      hasOpenTab: false,
      pendingToServe: 2,
      readyToServe: 1,
    });

    await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, 1));
    await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, 2));

    expect(await floorRow(v, table2)).toMatchObject({ pendingToServe: 0, readyToServe: 0 });
  });

  it.each([true, false])("ends calls and replies on Finish with clearing %s", async (clearing) => {
    const v = await setupPartyVenue(suite.db);
    await inTx(v, (tx) => setNeedsClearingInEveryDepartment(tx, clearing));
    const table = await v.table("Table 2");
    const { partyId } = await seat(v, table);
    const finish = { partyId, ...(await commandFor(v, partyId)) };
    const at = "2026-12-23T12:00:00.000Z";
    await inTx(v, async (tx) => {
      await tx
        .update(diningTables)
        .set(clearing ? { callingAt: at } : { onMyWayAt: at })
        .where(eq(diningTables.id, table));
      await finishTable(tx, finish);
      const [left] = await tx.select().from(diningTables).where(eq(diningTables.id, table));
      expect(left).toMatchObject({ callingAt: null, onMyWayAt: null });
    });
  });

  it("keeps the original On my way time when guests move", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 2");
    const target = await v.table("Table 8");
    const { partyId } = await seat(v, table);
    const moving = await commandFor(v, partyId);
    const onMyWayAt = "2026-12-23T12:00:00.000Z";
    await inTx(v, async (tx) => {
      await tx.update(diningTables).set({ onMyWayAt }).where(eq(diningTables.id, table));
      await moveGuests(tx, v.cfg, partyId, target, { ...moving, otherPartyId: null });
      const [to] = await tx.select().from(diningTables).where(eq(diningTables.id, target));
      expect(to).toMatchObject({ callingAt: null, onMyWayAt });
      const [left] = await tx.select().from(diningTables).where(eq(diningTables.id, table));
      expect(left!.onMyWayAt).toBeNull();
    });
  });

  it("moves the waiting call to the new table and leaves none behind", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 2");
    const target = await v.table("Table 8");
    const { partyId } = await seat(v, table);
    const moving = await commandFor(v, partyId);
    const callingAt = "2026-12-23T12:00:00.000Z";
    await inTx(v, async (tx) => {
      await tx.update(diningTables).set({ callingAt }).where(eq(diningTables.id, table));
      await moveGuests(tx, v.cfg, partyId, target, { ...moving, otherPartyId: null });
    });
    const call = { kind: "calling", dueAt: callingAt };
    expect((await floorRow(v, target)).signals).toContainEqual(call);
    expect((await floorRow(v, table)).signals).not.toContainEqual(call);
  });

  it("keeps the oldest seating and allergy jobs when joining parties", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 2");
    const other = await v.table("Table 8");
    const into = await seat(v, table);
    const from = await seat(v, other);
    const joining = {
      ...(await commandFor(v, into.partyId)),
      otherPartyId: from.partyId,
      expectedOtherPartyRevision: await revisionOf(v, from.partyId),
    };
    const early = "2026-12-23T12:00:00.000Z";
    const late = "2026-12-23T12:05:00.000Z";
    await inTx(v, async (tx) => {
      await tx
        .update(parties)
        .set({ satDownAt: early, allergyJobAt: early })
        .where(eq(parties.id, from.partyId));
      await tx.update(parties).set({ satDownAt: late }).where(eq(parties.id, into.partyId));
      await joinTables(tx, v.cfg, into.partyId, other, joining);
    });
    expect((await floorRow(v, table)).signals).toEqual(
      expect.arrayContaining([
        { kind: "sat_down", dueAt: early },
        { kind: "allergy", dueAt: early },
      ]),
    );
  });

  it("shows a table that needs clearing, with no party at it", async () => {
    const v = await setupPartyVenue(suite.db);
    await inTx(v, (tx) => setNeedsClearingInEveryDepartment(tx, true));
    const table2 = await v.table("Table 2");
    const { partyId } = await seat(v, table2);
    const finish = { partyId, ...(await commandFor(v, partyId)) };
    await inTx(v, (tx) => finishTable(tx, finish));
    const row = await floorRow(v, table2);

    expect(row.signals).toEqual([
      { kind: "needs_clearing", since: (await tableNeedsClearingSince(v, table2))! },
    ]);
    expect(row.party).toBeNull();
  });

  it("reads every kind of fact once for the whole floor, not once per table", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    await inTx(v, (tx) => setCourseWarningMinutes(tx, 10));
    const lucy = await person(v, "Lucy");
    const tabs = new Map<string, string>();
    const seatBusyTable = async (label: string) => {
      const tableId = await v.table(label);
      const { partyId, tabId } = await seat(v, tableId);
      tabs.set(tableId, tabId);
      await order(v, tabId, BEER);
      await makeReady(v, tabId, BEER);
      await holdGroup(v, partyId, "Burger");
      await askForBill(v, partyId);
      await inTx(v, (tx) =>
        saveDraft(tx, partyId, lucy, {
          billId: tabId,
          draftId: null,
          revision: 0,
          lines: [draftLine(v, "Water")],
        }),
      );
    };
    await seatBusyTable("Table 1");
    const statements = async () => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        const rows = await inTx(v, (tx) => listTablesWithState(tx));
        return { count: prepare.mock.calls.length, rows };
      } finally {
        prepare.mockRestore();
      }
    };
    const one = await statements();
    await seatBusyTable("Table 2");
    await seatBusyTable("Table 3");
    const three = await statements();

    for (const row of three.rows) {
      expect(row.signals.map((signal) => signal.kind)).toEqual([
        "unsent_draft",
        "ready",
        "held",
        "bill_requested",
      ]);
    }
    expect(three.rows[0]!.signals[1]).toEqual({
      kind: "ready",
      byStation: [
        {
          stationId: bar,
          stationName: "Bar",
          count: 1,
          collection: expect.any(Object),
          oldestReadyAt: await readyAtOf(v, tabs.get(three.rows[0]!.id)!, BEER),
          readyWarningAfterMinutes: 3,
        },
      ],
    });
    expect(three.count).toBe(one.count);
  });
});

describe("each station's oldest ready time", () => {
  const at = (minute: string) => `2026-10-26T20:${minute}:00.000Z`;

  async function readyTable(
    quantities: readonly string[],
    minutes: readonly string[] = ["04", "01"],
    add = addTabRound,
  ) {
    const v = await setupPartyVenue(suite.db);
    const bar = await inTx(v, async (tx) => {
      const { id } = await createStation(tx, {
        name: "Bar",
        thresholds: { readyWarningAfterMinutes: 6 },
      });
      await routeProductTo(tx, v.productId(BEER), id);
      return id;
    });
    const kitchen = await kitchenStationId(v);
    const table2 = await v.table("Table 2");
    const seated = await seat(v, table2);
    await inTx(v, (tx) =>
      add(tx, v.cfg, seated.tabId, [
        ...quantities.map((quantity) => ({ menuItemId: v.item(BEER), quantity })),
        { menuItemId: v.item("Burger"), quantity: "1" },
      ]),
    );
    await makeReady(v, seated.tabId, BEER);
    await makeReady(v, seated.tabId, "Burger");
    for (const [index, minute] of minutes.entries()) {
      await setReadyAt(v, seated.tabId, index + 1, at(minute));
    }
    await setReadyAt(v, seated.tabId, quantities.length + 1, at("03"));
    return { v, bar, kitchen, table2, ...seated };
  }

  it("each station's ready entry carries its oldest ready time and its own warning minutes", async () => {
    const { v, bar, kitchen, table2 } = await readyTable(["1", "1"]);

    expect((await floorRow(v, table2)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 2,
            collection: expect.any(Object),
            oldestReadyAt: at("01"),
            readyWarningAfterMinutes: 6,
          },
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: at("03"),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
  });

  it.each([
    ["first", ["01", "04", "05"]],
    ["between", ["04", "01", "05"]],
    ["last", ["04", "05", "01"]],
  ])(
    "the oldest ready time is the earliest stamp when its line comes %s",
    async (_place, minutes) => {
      const { v, bar, table2 } = await readyTable(["1", "1", "1"], minutes);
      const barEntry = (await floorRow(v, table2)).signals
        .flatMap((signal) => (signal.kind === "ready" ? signal.byStation : []))
        .find((entry) => entry.stationId === bar);

      expect(barEntry).toMatchObject({ count: 3, oldestReadyAt: at("01") });
    },
  );

  it.each([
    ["first", 1, "01"],
    ["second", 2, "04"],
  ])(
    "a ready time that does not parse is never the oldest when the %s line holds it",
    async (_place, badLine, oldest) => {
      const { v, bar, table2, tabId } = await readyTable(["1", "1"]);
      await setReadyAt(v, tabId, badLine, "not a time");
      const barEntry = (await floorRow(v, table2)).signals
        .flatMap((signal) => (signal.kind === "ready" ? signal.byStation : []))
        .find((entry) => entry.stationId === bar);

      expect(barEntry).toMatchObject({ count: 2, oldestReadyAt: at(oldest) });
    },
  );

  it("serving the oldest ready dish moves the oldest ready time to the next", async () => {
    const { v, bar, table2, partyId, tabId } = await readyTable(
      ["2", "1"],
      undefined,
      addGroupedTabRound,
    );
    const barEntry = async () =>
      (await floorRow(v, table2)).signals
        .flatMap((signal) => (signal.kind === "ready" ? signal.byStation : []))
        .find((entry) => entry.stationId === bar);

    await inTx(v, (tx) => serveLine(tx, v.cfg, tabId, 2));
    expect(await barEntry()).toMatchObject({ count: 2, oldestReadyAt: at("04") });

    const line1 = await lineId(v, tabId, 1);
    const serve = await command(v, partyId);
    await inTx(v, (tx) =>
      markServed(tx, v.cfg, partyId, [{ lineId: line1, quantity: "1" }], serve),
    );
    expect(await barEntry()).toMatchObject({ count: 1, oldestReadyAt: at("04") });
  });

  it("a ready dish with no stored ready time gives its station no oldest ready time", async () => {
    const { v, bar, kitchen, table2, tabId } = await readyTable(["1", "1"]);
    await setReadyAt(v, tabId, 3, null);
    await setReadyAt(v, tabId, 2, null);

    expect((await floorRow(v, table2)).signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 2,
            collection: expect.any(Object),
            oldestReadyAt: at("04"),
            readyWarningAfterMinutes: 6,
          },
          {
            stationId: kitchen,
            stationName: "Cocina",
            count: 1,
            collection: expect.any(Object),
            oldestReadyAt: null,
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
  });

  it("a table bill's ready signal read through readBillSignals carries the same two facts", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const { tabId } = await seat(v, await v.table("Table 2"));
    await order(v, tabId, BEER);
    await makeReady(v, tabId, BEER);
    await setReadyAt(v, tabId, 1, at("02"));

    const signals = await inTx(v, (tx) => readBillSignals(tx, [tabId], Date.now()));
    expect(signals.get(tabId)).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            oldestReadyAt: at("02"),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ]);
  });
});

describe("a ready dish a cook puts back to Preparing", () => {
  it("leaves the table's ready signal, goes back while part is still to serve, and is refused once all of it is served", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    await inTx(v, (tx) =>
      addGroupedTabRound(tx, v.cfg, tabId, [{ menuItemId: v.item(BEER), quantity: "2" }]),
    );
    const readySignals = async () =>
      (await floorRow(v, table2)).signals.filter((signal) => signal.kind === "ready");
    const item = async () => {
      const [row] = await inTx(v, (tx) =>
        tx
          .select({
            id: ticketItems.id,
            state: ticketItems.state,
            preparingAt: ticketItems.preparingAt,
            readyAt: ticketItems.readyAt,
          })
          .from(ticketItems)
          .innerJoin(workingOrderLines, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
          .where(eq(workingOrderLines.workingOrderId, tabId)),
      );
      return row!;
    };

    await makeReady(v, tabId, BEER);
    expect(await readySignals()).toEqual([
      { kind: "ready", byStation: [expect.objectContaining({ stationId: bar })] },
    ]);
    const ready = await item();

    await inTx(v, (tx) => advanceTicketItem(tx, ready.id, "preparing"));
    expect(await item()).toEqual({
      ...ready,
      state: "preparing",
      preparingAt: ready.preparingAt,
      readyAt: null,
    });
    expect(await readySignals()).toEqual([]);

    await makeReady(v, tabId, BEER);
    const line1 = await lineId(v, tabId, 1);
    const serveOne = async () => {
      const serve = await command(v, partyId);
      await inTx(v, (tx) =>
        markServed(tx, v.cfg, partyId, [{ lineId: line1, quantity: "1" }], serve),
      );
    };
    await serveOne();
    await inTx(v, (tx) => advanceTicketItem(tx, ready.id, "preparing"));
    expect((await item()).state).toBe("preparing");

    await makeReady(v, tabId, BEER);
    await serveOne();
    await expect(
      inTx(v, (tx) => advanceTicketItem(tx, ready.id, "preparing")),
    ).rejects.toMatchObject({
      code: "ticket.invalid_transition",
      params: { ticketItemId: ready.id },
    });
    expect((await item()).state).toBe("ready");
  });
});

describe("the counter's tab list", () => {
  it("shows a counter tab without a table, labelled Ana, with its ready and long-wait signals", async () => {
    const v = await setupPartyVenue(suite.db);
    const bar = await withBar(v);
    const table5 = await v.table("Table 5");
    const { partyId, tabId } = await seat(v, table5);
    await nameParty(v, partyId, "Ana");
    await order(v, tabId, "Burger", BEER);
    const counterBill = await split(v, partyId, tabId, [2]);
    const moving = { ...(await commandFor(v, partyId)), partyId };
    await inTx(v, (tx) =>
      moveBill(tx, v.cfg, counterBill, { counter: { zoneId: v.counter.zoneId } }, moving),
    );
    const drink = await lineId(v, counterBill, 1);
    await inTx(v, (tx) =>
      tx
        .update(ticketItems)
        .set({ queuedAt: "2026-12-05T10:06:00.000Z" })
        .where(eq(ticketItems.workingOrderLineId, drink)),
    );
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    const { preparing, statements } = await listHeldOrders({ db: v.db })
      .then((rows) => ({
        preparing: rows.find((row) => row.id === counterBill),
        statements: prepare.mock.calls.map(([statement]) => statement),
      }))
      .finally(() => prepare.mockRestore());
    expect(statements.filter((statement) => statement.includes('"signal_dish"'))).toHaveLength(1);
    expect(preparing?.preparationTiming).toEqual({
      overdueAt: Date.parse("2026-12-05T10:11:00.000Z"),
      forgottenAt: Date.parse("2026-12-05T10:21:00.000Z"),
      forgottenStationName: "Bar",
    });
    await inTx(v, (tx) =>
      tx.update(kitchenStations).set({ warmAfterMinutes: 3 }).where(eq(kitchenStations.id, bar)),
    );
    const changed = (await listHeldOrders({ db: v.db })).find((row) => row.id === counterBill);
    expect(changed?.preparationTiming?.overdueAt).toBe(Date.parse("2026-12-05T10:09:00.000Z"));
    await makeReady(v, counterBill, BEER);
    await queuedAgo(v, counterBill, 20);

    const listed = await listHeldOrders({ db: v.db });
    const counterTab = listed.find((row) => row.id === counterBill)!;

    expect(counterTab).toMatchObject({ label: "Ana", partyId: null });
    expect(counterTab).not.toHaveProperty("preparationTiming");
    expect(counterTab.signals).toEqual([
      {
        kind: "ready",
        byStation: [
          {
            stationId: bar,
            stationName: "Bar",
            count: 1,
            oldestReadyAt: await readyAtOf(v, counterBill, BEER),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
      { kind: "long_wait", band: "forgotten" },
    ]);
    expect(listed.find((row) => row.id === tabId)!.signals).toEqual([]);
  });
});

describe("a bill request", () => {
  it("stays while one of two bills is unpaid, and goes when a bill payment settles the other", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const { partyId, tabId } = await seat(v, table2);
    await order(v, tabId, "Burger", BEER);
    const other = await split(v, partyId, tabId, [2]);
    const requestedAt = await askForBill(v, partyId);

    await pay(v, tabId, "12.00");

    expect(await billRequestedAt(v, partyId)).toBe(requestedAt);
    expect((await floorRow(v, table2)).signals).toContainEqual({
      kind: "bill_requested",
      requestedAt,
    });

    await cashContribution(v, other, "3.00");

    expect(await billRequestedAt(v, partyId)).toBeNull();
  });

  it("stays, and a bill payment still settles the bill, when clearing it is refused", async () => {
    const v = await setupPartyVenue(suite.db);
    const { partyId, tabId } = await seat(v, await v.table("Table 2"));
    await order(v, tabId, BEER);
    const requestedAt = await askForBill(v, partyId);
    const logged: unknown[][] = [];
    const log: Logger = (...args) => void logged.push(args);

    v.db.run(sql`create trigger refuse_bill_request_clearing
      before update of bill_requested_at on parties when new.bill_requested_at is null
      begin select raise(abort, 'clearing refused'); end`);
    try {
      const paid = await takeBillPayment(
        { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock, log },
        v.cfg,
        tabId,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "3.00",
          method: "cash",
          tendered: "3.00",
          applied: "3.00",
          tip: "0.00",
        },
        v.operator,
      );
      expect(paid.invoice).toBeDefined();
    } finally {
      v.db.run(sql`drop trigger refuse_bill_request_clearing`);
    }

    expect(await billsOn(v, partyId)).toEqual([{ status: "settled" }]);
    expect(await billRequestedAt(v, partyId)).toBe(requestedAt);
    expect(logged).toEqual([
      [
        "warn",
        "bill_request.clear_failed",
        { billId: tabId, partyId, error: expect.stringContaining("clearing refused") },
      ],
    ]);
  });

  it("stays on the surviving party while a merged-in party's bill still owes, and goes when that bill is paid", async () => {
    const v = await setupPartyVenue(suite.db);
    const table2 = await v.table("Table 2");
    const table8 = await v.table("Table 8");
    const into = await seat(v, table2);
    const from = await seat(v, table8);
    await order(v, into.tabId, "Burger", "Water");
    const stray = await split(v, into.partyId, into.tabId, [2]);
    await order(v, from.tabId, BEER);
    await pay(v, from.tabId, "3.00");
    const joining = {
      ...(await commandFor(v, into.partyId)),
      otherPartyId: from.partyId,
      expectedOtherPartyRevision: await revisionOf(v, from.partyId),
    };
    await inTx(v, (tx) => joinTables(tx, v.cfg, into.partyId, table8, joining));
    // By hand: a merge moves open and presented bills across (P13), so no product path leaves an
    // owing bill on the absorbed party today; D2 says such a bill counts until it is paid.
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ partyId: from.partyId }).where(eq(workingOrders.id, stray)),
    );
    const requestedAt = await askForBill(v, into.partyId);

    await pay(v, into.tabId, "12.00");

    expect(await billRequestedAt(v, into.partyId)).toBe(requestedAt);

    await pay(v, stray, "2.00");

    expect(await billRequestedAt(v, into.partyId)).toBeNull();
    expect((await floorRow(v, table2)).signals).not.toContainEqual(
      expect.objectContaining({ kind: "bill_requested" }),
    );
  });
});

describe("Take the order", () => {
  it("reports Take the order before sending and only the forgotten dish after it ages", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 4");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const { partyId, tabId } = await seat(v, table);
      vi.setSystemTime(new Date("2026-11-28T20:05:00.000Z"));
      expect((await floorRow(v, table)).signals).toContainEqual({
        kind: "no_order_yet",
        dueAt: "2026-11-28T20:05:00.000Z",
      });

      await orderForParty(v, partyId, ["Burger"], tabId);
      vi.setSystemTime(new Date("2026-11-28T20:24:00.000Z"));

      const row = await floorRow(v, table);
      expect(row.timingBand).toBe("forgotten");
      expect(row.signals).toEqual([{ kind: "long_wait", band: "forgotten" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts at the seated deadline, survives a draft, and clears on placement", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    const { partyId, tabId } = await seat(v, table);
    const lucy = await person(v, "Lucy");
    await setOpenedAt(v, partyId, "2026-11-28T20:00:00.000Z");
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T20:04:59.999Z"));
    const warning = { kind: "no_order_yet", dueAt: "2026-11-28T20:05:00.000Z" };
    try {
      expect((await floorRow(v, table)).signals).not.toContainEqual(warning);
      const draft = await inTx(v, (tx) =>
        saveDraft(tx, partyId, lucy, {
          billId: tabId,
          draftId: null,
          revision: 0,
          lines: [draftLine(v, "Burger")],
        }),
      );
      now.mockReturnValue(Date.parse("2026-11-28T20:05:00.000Z"));
      expect((await floorRow(v, table)).signals).toContainEqual(warning);
      const command = await commandFor(v, partyId);
      await inTx(v, async (tx) =>
        submitDraft(tx, v.cfg, partyId, draft.id, {
          ...command,
          operatorId: lucy,
          submissionId: randomUUID(),
          expectedEdit: await expectedDraftEditForTest(tx, draft),
          draftRevision: draft.revision,
          groups: [{ lineIds: draft.lines.map(({ id }) => id), release: "hold" }],
        }),
      );
      expect((await floorRow(v, table)).signals).not.toContainEqual(warning);
    } finally {
      now.mockRestore();
    }
  });

  it("uses the new department's timing after a move and leaves it off when set to Off", async () => {
    const v = await setupPartyVenue(suite.db);
    const first = await v.table("Table 1");
    const { partyId } = await seat(v, first);
    const target = await inTx(v, async (tx) => {
      const department = await createDepartment(tx, { name: "Terrace", orderStart: "table" });
      const zone = await createServiceZone(tx, { name: "Outside", departmentId: department.id });
      const { id } = await createTable(tx, { label: "Outside 1", zoneId: zone.id });
      await tx
        .update(departments)
        .set({ noOrderWarnMinutes: 10 })
        .where(eq(departments.id, department.id));
      await tx
        .update(parties)
        .set({ openedAt: "2026-11-28T20:00:00.000Z" })
        .where(eq(parties.id, partyId));
      return { tableId: id, departmentId: department.id };
    });
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T20:08:00.000Z"));
    try {
      expect((await floorRow(v, first)).signals).toContainEqual({
        kind: "no_order_yet",
        dueAt: "2026-11-28T20:05:00.000Z",
      });
      const moving = await commandFor(v, partyId);
      await inTx(v, (tx) =>
        moveGuests(tx, v.cfg, partyId, target.tableId, {
          ...moving,
          otherPartyId: null,
        }),
      );
      expect((await floorRow(v, target.tableId)).signals).not.toContainEqual(
        expect.objectContaining({ kind: "no_order_yet" }),
      );
      now.mockReturnValue(Date.parse("2026-11-28T20:10:00.000Z"));
      expect((await floorRow(v, target.tableId)).signals).toContainEqual({
        kind: "no_order_yet",
        dueAt: "2026-11-28T20:10:00.000Z",
      });
      await inTx(v, (tx) =>
        tx
          .update(departments)
          .set({ noOrderWarnMinutes: null })
          .where(eq(departments.id, target.departmentId)),
      );
      expect((await floorRow(v, target.tableId)).signals).not.toContainEqual(
        expect.objectContaining({ kind: "no_order_yet" }),
      );
    } finally {
      now.mockRestore();
    }
  });

  it("clears the warning while a moved bill brings an order to the seated party", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    const into = await seat(v, table);
    const from = await seat(v, await v.table("Table 3"));
    await order(v, from.tabId, "Burger");
    const dueAt = new Date(Date.parse(await openedAtOf(v, into.partyId)) + 5 * 60_000);
    const warning = { kind: "no_order_yet", dueAt: dueAt.toISOString() };
    const now = vi.spyOn(Date, "now").mockReturnValue(dueAt.getTime());
    try {
      expect((await floorRow(v, table)).signals).toContainEqual(warning);
      const moveIn = {
        ...(await commandFor(v, from.partyId)),
        partyId: from.partyId,
        otherPartyId: into.partyId,
        expectedOtherPartyRevision: await revisionOf(v, into.partyId),
      };
      await inTx(v, (tx) => moveBill(tx, v.cfg, from.tabId, { tableId: table }, moveIn));
      expect((await floorRow(v, table)).signals).not.toContainEqual(
        expect.objectContaining({ kind: "no_order_yet" }),
      );

      const moveOut = { ...(await commandFor(v, into.partyId)), partyId: into.partyId };
      await inTx(v, (tx) =>
        moveBill(tx, v.cfg, from.tabId, { counter: { zoneId: v.counter.zoneId } }, moveOut),
      );
      expect((await floorRow(v, table)).signals).toContainEqual(warning);
    } finally {
      now.mockRestore();
    }
  });

  it("counts the placed order of a party merged into the seated party", async () => {
    const v = await setupPartyVenue(suite.db);
    const first = await v.table("Table 1");
    const second = await v.table("Table 3");
    const into = await seat(v, first);
    const from = await seat(v, second);
    await setOpenedAt(v, into.partyId, "2026-11-28T20:00:00.000Z");
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T20:08:00.000Z"));
    const warning = { kind: "no_order_yet", dueAt: "2026-11-28T20:05:00.000Z" };
    try {
      await inTx(v, async (tx) =>
        placeGroups(tx, v.cfg, from.partyId, {
          billId: from.tabId,
          operatorId: OPERATOR,
          groups: [{ release: "fire", lines: [{ menuItemId: v.item("Burger"), quantity: "1" }] }],
        }),
      );
      expect((await floorRow(v, first)).signals).toContainEqual(warning);
      const joining = {
        ...(await commandFor(v, into.partyId)),
        otherPartyId: from.partyId,
        expectedOtherPartyRevision: await revisionOf(v, from.partyId),
      };
      await inTx(v, (tx) => joinTables(tx, v.cfg, into.partyId, second, joining));
      expect((await floorRow(v, first)).signals).not.toContainEqual(warning);
    } finally {
      now.mockRestore();
    }
  });
});

it.each([
  { kind: "no_order_yet", dueAt: "2026-11-28T20:02:00.000Z" },
  { kind: "quiet_table", dueAt: "2026-11-28T20:10:00.000Z" },
] as const)("shares the shortest $kind wait and Snooze across joined tables", async (warning) => {
  const v = await setupPartyVenue(suite.db);
  const inside = await v.table("Table 1");
  const outside = await inTx(v, async (tx) => {
    const department = await createDepartment(tx, { name: "Terrace", orderStart: "table" });
    const zone = await createServiceZone(tx, { name: "Outside", departmentId: department.id });
    await tx
      .update(departments)
      .set({ noOrderWarnMinutes: 2, quietWarnMinutes: 10 })
      .where(eq(departments.id, department.id));
    return (await createTable(tx, { label: "Outside 1", zoneId: zone.id })).id;
  });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
  try {
    const into = await seat(v, inside);
    const from = await seat(v, outside);
    if (warning.kind === "quiet_table")
      await orderForParty(v, into.partyId, ["Burger"], into.tabId);
    await inTx(v, (tx) =>
      combineParties(tx, v.cfg, {
        from: from.partyId,
        into: into.partyId,
        tables: "join",
        operatorId: OPERATOR,
      }),
    );
    vi.setSystemTime(new Date("2026-11-28T20:25:00.000Z"));
    expect((await floorRow(v, inside)).signals).toContainEqual(warning);
    expect((await floorRow(v, outside)).signals).toContainEqual(warning);
    await inTx(v, (tx) =>
      snoozeTableWarning(tx, inside, into.partyId, warning.kind, warning.dueAt, Date.now()),
    );
    vi.setSystemTime(new Date("2026-11-28T20:29:59.999Z"));
    expect((await floorRow(v, inside)).signals).not.toContainEqual(
      expect.objectContaining({ kind: warning.kind }),
    );
    expect((await floorRow(v, outside)).signals).not.toContainEqual(
      expect.objectContaining({ kind: warning.kind }),
    );
    vi.setSystemTime(new Date("2026-11-28T20:30:00.000Z"));
    const returned = { kind: warning.kind, dueAt: "2026-11-28T20:30:00.000Z" };
    expect((await floorRow(v, inside)).signals).toContainEqual(returned);
    expect((await floorRow(v, outside)).signals).toContainEqual(returned);
  } finally {
    vi.useRealTimers();
  }
});

describe("Check the table", () => {
  const quietAt = async (v: PartyVenue, table: string) =>
    (await floorRow(v, table)).signals.find(({ kind }) => kind === "quiet_table");

  async function orderedQuietly(v: PartyVenue, table: string) {
    await inTx(v, (tx) => tx.update(departments).set({ quietWarnMinutes: 10 }));
    const { partyId, tabId } = await seat(v, table);
    await orderForParty(v, partyId, ["Burger"], tabId);
    return partyId;
  }

  it("Checked restarts the full quiet countdown instead of a five-minute snooze", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const partyId = await orderedQuietly(v, table);
      const warning = { kind: "quiet_table", dueAt: "2026-11-28T20:10:00.000Z" };
      vi.setSystemTime(new Date("2026-11-28T20:25:00.000Z"));
      expect(await quietAt(v, table)).toEqual(warning);
      await inTx(v, (tx) => checkQuietTable(tx, table, partyId, warning.dueAt, Date.now()));
      vi.setSystemTime(new Date("2026-11-28T20:30:00.000Z"));
      expect(await quietAt(v, table)).toBeUndefined();
      vi.setSystemTime(new Date("2026-11-28T20:34:59.999Z"));
      expect(await quietAt(v, table)).toBeUndefined();
      vi.setSystemTime(new Date("2026-11-28T20:35:00.000Z"));
      expect(await quietAt(v, table)).toEqual({
        kind: "quiet_table",
        dueAt: "2026-11-28T20:35:00.000Z",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("Checked with a deadline that is no longer due changes nothing", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const partyId = await orderedQuietly(v, table);
      vi.setSystemTime(new Date("2026-11-28T20:25:00.000Z"));
      await inTx(v, (tx) =>
        checkQuietTable(tx, table, partyId, "2026-11-28T20:09:00.000Z", Date.now()),
      );
      expect(await quietAt(v, table)).toEqual({
        kind: "quiet_table",
        dueAt: "2026-11-28T20:10:00.000Z",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("Checked on one joined table clears both and both return together", async () => {
    const v = await setupPartyVenue(suite.db);
    const inside = await v.table("Table 1");
    const outside = await inTx(v, async (tx) => {
      const department = await createDepartment(tx, { name: "Terrace", orderStart: "table" });
      const zone = await createServiceZone(tx, { name: "Outside", departmentId: department.id });
      await tx
        .update(departments)
        .set({ noOrderWarnMinutes: 2, quietWarnMinutes: 10 })
        .where(eq(departments.id, department.id));
      return (await createTable(tx, { label: "Outside 1", zoneId: zone.id })).id;
    });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const into = await seat(v, inside);
      const from = await seat(v, outside);
      await orderForParty(v, into.partyId, ["Burger"], into.tabId);
      await inTx(v, (tx) =>
        combineParties(tx, v.cfg, {
          from: from.partyId,
          into: into.partyId,
          tables: "join",
          operatorId: OPERATOR,
        }),
      );
      const warning = { kind: "quiet_table", dueAt: "2026-11-28T20:10:00.000Z" };
      vi.setSystemTime(new Date("2026-11-28T20:25:00.000Z"));
      expect(await quietAt(v, inside)).toEqual(warning);
      expect(await quietAt(v, outside)).toEqual(warning);
      await inTx(v, (tx) => checkQuietTable(tx, outside, into.partyId, warning.dueAt, Date.now()));
      vi.setSystemTime(new Date("2026-11-28T20:34:59.999Z"));
      expect(await quietAt(v, inside)).toBeUndefined();
      expect(await quietAt(v, outside)).toBeUndefined();
      vi.setSystemTime(new Date("2026-11-28T20:35:00.000Z"));
      const returned = { kind: "quiet_table", dueAt: "2026-11-28T20:35:00.000Z" };
      expect(await quietAt(v, inside)).toEqual(returned);
      expect(await quietAt(v, outside)).toEqual(returned);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Checked after a Snooze restarts the countdown from the moment of Checked", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const partyId = await orderedQuietly(v, table);
      vi.setSystemTime(new Date("2026-11-28T20:12:00.000Z"));
      await inTx(v, (tx) =>
        snoozeTableWarning(
          tx,
          table,
          partyId,
          "quiet_table",
          "2026-11-28T20:10:00.000Z",
          Date.now(),
        ),
      );
      vi.setSystemTime(new Date("2026-11-28T20:18:00.000Z"));
      const snoozed = { kind: "quiet_table", dueAt: "2026-11-28T20:17:00.000Z" };
      expect(await quietAt(v, table)).toEqual(snoozed);
      await inTx(v, (tx) => checkQuietTable(tx, table, partyId, snoozed.dueAt, Date.now()));
      vi.setSystemTime(new Date("2026-11-28T20:27:59.999Z"));
      expect(await quietAt(v, table)).toBeUndefined();
      vi.setSystemTime(new Date("2026-11-28T20:28:00.000Z"));
      expect(await quietAt(v, table)).toEqual({
        kind: "quiet_table",
        dueAt: "2026-11-28T20:28:00.000Z",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("Checked never moves the quiet activity time backwards", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    const { partyId } = await seat(v, table);
    const later = "2026-11-28T20:30:00.000Z";
    await inTx(v, (tx) =>
      tx.update(parties).set({ quietActivityAt: later }).where(eq(parties.id, partyId)),
    );
    await inTx(v, (tx) => restartQuietCountdown(tx, partyId, "2026-11-28T20:25:00.000Z"));
    const [row] = await inTx(v, (tx) =>
      tx.select({ at: parties.quietActivityAt }).from(parties).where(eq(parties.id, partyId)),
    );
    expect(row!.at).toBe(later);
  });

  it("starts at the quiet deadline when No order yet is off, and stops when Quiet is off", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const { partyId } = await seat(v, table);
      const warning = { kind: "quiet_table", dueAt: "2026-11-28T20:20:00.000Z" };
      vi.setSystemTime(new Date("2026-11-28T20:19:59.999Z"));
      expect((await floorRow(v, table)).signals).not.toContainEqual(warning);
      vi.setSystemTime(new Date(warning.dueAt));
      const orderDue = "2026-11-28T20:05:00.000Z";
      expect((await floorRow(v, table)).signals).toContainEqual({
        kind: "no_order_yet",
        dueAt: orderDue,
      });
      await inTx(v, (tx) =>
        snoozeTableWarning(tx, table, partyId, "no_order_yet", orderDue, Date.now()),
      );
      expect((await floorRow(v, table)).signals).not.toContainEqual(warning);
      await inTx(v, (tx) => tx.update(departments).set({ noOrderWarnMinutes: null }));
      expect((await floorRow(v, table)).signals).toContainEqual(warning);
      await inTx(v, (tx) => tx.update(departments).set({ quietWarnMinutes: null }));
      expect((await floorRow(v, table)).signals).not.toContainEqual(warning);
    } finally {
      vi.useRealTimers();
    }
  });

  it("restarts on serving and firing, and does not count draft edits, replays, no-op serving or undo", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    const lucy = await person(v, "Lucy");
    await inTx(v, async (tx) => {
      const course = await createCourse(tx, { name: "First course" });
      await setProductCourse(tx, v.productId("Water"), course.id);
      await setCourseWarningMinutes(tx, 0);
    });
    const time = (hhmm: string) => new Date(`2026-11-28T${hhmm}:00.000Z`);
    vi.useFakeTimers({ toFake: ["Date"], now: time("20:00") });
    try {
      const { partyId, tabId } = await seat(v, table);
      await orderForParty(v, partyId, ["Water"], tabId);
      const held = await holdGroup(v, partyId, "Burger");
      const [fired] = await inTx(v, (tx) =>
        tx
          .select({ id: orderGroups.id })
          .from(orderGroups)
          .where(and(eq(orderGroups.partyId, partyId), eq(orderGroups.state, "fired"))),
      );
      const items = [{ lineId: await lineId(v, tabId, 1), quantity: "1" }];
      const quiet = async () =>
        (await floorRow(v, table)).signals.find(({ kind }) => kind === "quiet_table");
      vi.setSystemTime(time("20:20"));
      expect(await quiet()).toEqual({ kind: "quiet_table", dueAt: time("20:20").toISOString() });

      const serving = await command(v, partyId);
      await inTx(v, (tx) => markServed(tx, v.cfg, partyId, items, serving));
      expect(await quiet()).toBeUndefined();
      const snoozing = await command(v, partyId);
      await inTx(v, (tx) => snoozeReminder(tx, v.cfg, partyId, held, 30, snoozing));
      vi.setSystemTime(time("20:40"));
      expect(await quiet()).toBeUndefined();
      const firing = await command(v, partyId);
      await inTx(v, (tx) => fireGroup(tx, v.cfg, partyId, held, firing));
      expect(await quiet()).toBeUndefined();

      vi.setSystemTime(time("20:45"));
      await inTx(v, (tx) => markServed(tx, v.cfg, partyId, items, serving));
      const noOp = await command(v, partyId);
      await inTx(v, (tx) => markGroupServed(tx, v.cfg, partyId, fired!.id, noOp));
      const undo = await command(v, partyId);
      await inTx(v, (tx) => unmarkServed(tx, v.cfg, partyId, items, undo));
      await inTx(v, (tx) =>
        saveDraft(tx, partyId, lucy, {
          billId: tabId,
          draftId: null,
          revision: 0,
          lines: [draftLine(v, "Burger")],
        }),
      );
      vi.setSystemTime(time("21:00"));
      expect(await quiet()).toEqual({ kind: "quiet_table", dueAt: time("21:00").toISOString() });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last activity when a party moves and uses the destination department timing", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    const target = await inTx(v, async (tx) => {
      const department = await createDepartment(tx, { name: "Terrace", orderStart: "table" });
      const zone = await createServiceZone(tx, { name: "Outside", departmentId: department.id });
      await tx
        .update(departments)
        .set({ quietWarnMinutes: 10 })
        .where(eq(departments.id, department.id));
      return (await createTable(tx, { label: "Outside 1", zoneId: zone.id })).id;
    });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const { partyId, tabId } = await seat(v, table);
      vi.setSystemTime(new Date("2026-11-28T20:04:00.000Z"));
      await orderForParty(v, partyId, ["Burger"], tabId);
      vi.setSystemTime(new Date("2026-11-28T20:15:00.000Z"));
      const moving = await commandFor(v, partyId);
      await inTx(v, (tx) =>
        moveGuests(tx, v.cfg, partyId, target, { ...moving, otherPartyId: null }),
      );
      expect((await floorRow(v, target)).signals).toContainEqual({
        kind: "quiet_table",
        dueAt: "2026-11-28T20:14:00.000Z",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the first request for the standing bill to restart the clock", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Table 1");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T20:00:00.000Z") });
    try {
      const { partyId, tabId } = await seat(v, table);
      await orderForParty(v, partyId, ["Burger"], tabId);
      vi.setSystemTime(new Date("2026-11-28T20:18:00.000Z"));
      await askForBill(v, partyId);
      vi.setSystemTime(new Date("2026-11-28T20:25:00.000Z"));
      await askForBill(v, partyId);
      expect((await floorRow(v, table)).signals).not.toContainEqual(
        expect.objectContaining({ kind: "quiet_table" }),
      );
      vi.setSystemTime(new Date("2026-11-28T20:38:00.000Z"));
      expect((await floorRow(v, table)).signals).toContainEqual({
        kind: "quiet_table",
        dueAt: "2026-11-28T20:38:00.000Z",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

async function openedAtOf(v: PartyVenue, partyId: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx.select({ at: parties.openedAt }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.at;
}

async function tableNeedsClearingSince(v: PartyVenue, tableId: string): Promise<string | null> {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({ since: diningTables.needsClearingSince })
      .from(diningTables)
      .where(eq(diningTables.id, tableId)),
  );
  return row!.since;
}

async function billsOn(v: PartyVenue, partyId: string) {
  return inTx(v, (tx) =>
    tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.partyId, partyId)),
  );
}

function draftLine(v: PartyVenue, name: string) {
  return {
    menuItemId: v.item(name),
    variantId: null,
    menuVersionId: null,
    options: [],
    extras: [],
    note: null,
    quantity: "1",
    courseId: null,
    noMerge: false,
  };
}
