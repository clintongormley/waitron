import { eq, and, isNotNull, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, kitchenStations, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedActivityActor } from "@waitron/db/testing/seed.js";
import { setStationToday } from "./station-times.js";
import { VENUE_SERVICE } from "./service.js";
import { VENUE_SERVICE_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";

describe("VENUE_SERVICE", () => {
  it("exposes every generic ordering capability", () => {
    expect(Object.keys(VENUE_SERVICE).sort()).toEqual([
      "acceptDepartmentTransfer",
      "acknowledgeKitchenNotice",
      "addProfileKitchenScreen",
      "allocateBillNumber",
      "assertBusinessDayClockChange",
      "assertBusinessDayScheduleWrite",
      "assertPassScreenZone",
      "assertProfileZone",
      "assertZoneTakesNewOrders",
      "closeStationForToday",
      "closedOrderMenus",
      "closedZoneIdsAt",
      "copyOrderContext",
      "copyProfileKitchenScreens",
      "copyTicketAllergy",
      "declineDepartmentTransfer",
      "diningStartOf",
      "dueFloorLayouts",
      "findOrderContext",
      "findOrderModes",
      "findOrderZones",
      "findOrdersWithDiningChoice",
      "getOrderContext",
      "kitchenNoteKey",
      "lineContextColumns",
      "listDepartmentSentTransfers",
      "listDepartmentTransferDestinations",
      "listIncomingDepartmentTransfers",
      "listLineContexts",
      "listSentDepartmentTransfers",
      "listServiceZones",
      "listStationNotices",
      "listStationsNotices",
      "listZoneOffers",
      "listZoneSetMenus",
      "menuState",
      "mergePartyAllergies",
      "moveAllergyDraftTicks",
      "moveBillAllergies",
      "openStationForToday",
      "orderInZones",
      "orderZoneIdSql",
      "paidTransferDestinations",
      "partiesWithAllergicGuests",
      "productsOfferedIn",
      "readBillIdentities",
      "readDepartmentLogoRasters",
      "readDepartmentReceipt",
      "readDepartmentReceiptPolicy",
      "readDepartmentTransfer",
      "readDeviceKitchenScreens",
      "readDeviceZoneSelection",
      "readDevicesKitchenScreens",
      "readFloorPlanSets",
      "readIncomingDepartmentTransfer",
      "readKitchenNotes",
      "readLateSendMarks",
      "readLateSendNeedsManager",
      "readLinesSoldInEach",
      "readMenuDeletePeriods",
      "readPartyAllergy",
      "readPrintedDepartmentReceipt",
      "readProfileDepartments",
      "readProfileKitchenScreens",
      "readProfileServiceAccess",
      "readProfileServiceScopes",
      "readProfileZones",
      "readProfilesZones",
      "readRetainedDepartmentReceipt",
      "readSentLineNutrition",
      "readServiceDay",
      "readStationScreens",
      "readTablesNeedingClearing",
      "readTicketAllergies",
      "readZoneClosingStates",
      "receiptDefaultDepartment",
      "receiptDepartmentForOrder",
      "receiptDepartmentForSale",
      "recordKitchenNotices",
      "recordLateSendMarks",
      "recordOrderContext",
      "recordSentLineNutrition",
      "recordTicketAllergies",
      "releaseBillNumber",
      "replaceDeletedPeriodMenus",
      "requestDepartmentTransfer",
      "rescopeBillNumbers",
      "resolveDefaultMenu",
      "resolveDepartmentService",
      "resolveExtraMakers",
      "resolveMakers",
      "resolveNewOrderZone",
      "resolveNextDepartmentMenu",
      "resolveOrderDining",
      "resolveSalePolicy",
      "resolveZoneContext",
      "resolveZoneMainMenu",
      "retargetOrderContext",
      "routingAt",
      "saleReceiptHeader",
      "saveDepartmentReceiptSettings",
      "savePartyAllergy",
      "setAllergyLineTicks",
      "setBillName",
      "setDeviceZoneSelection",
      "setProfileKitchenScreens",
      "setProfileServiceScope",
      "setTicketAllergyCurrent",
      "splitPartyAllergies",
      "stationDestinations",
      "stationStates",
      "venueChargesTakeawayVat",
      "withdrawDepartmentTransfer",
      "withdrawPendingDepartmentTransfers",
      "writeDepartmentReceipt",
      "writeKitchenNote",
      "writePartyAllergy",
    ]);
  });

  it("never transfers the kitchen notices, which are operational rows", () => {
    const names = VENUE_SERVICE_CONFIGURATION_TRANSFER.tables.map((table) => table.name);
    expect(names).not.toContain("kitchen_notices");
  });

  it("transfers service calendars without station hours, fallbacks or today's by-hand state", () => {
    const names = VENUE_SERVICE_CONFIGURATION_TRANSFER.tables.map((table) => table.name);
    for (const table of [
      "hours_week_cells",
      "hours_week_periods",
      "special_date_hours",
      "special_date_hours_periods",
    ])
      expect(names).not.toContain(table);
    expect(names).toContain("special_days");
    expect(names).toContain("special_day_dates");
    expect(names).toContain("menu_periods");
    expect(names).toContain("opening_hours");
    expect(names).not.toContain("station_hours");
    expect(names).not.toContain("department_hours");
    expect(names).not.toContain("station_fallbacks");
    expect(names).not.toContain("station_day_states");
    expect(names).not.toContain("period_extensions");
    expect(names).not.toContain("zone_extensions");
  });
});

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const AT = new Date("2026-10-02T18:00:00Z");

async function stationFixture(tx: Transaction) {
  await seedVenue(tx, {
    name: "Venue",
    invoiceLocales: ["en-GB"],
    timeZone: "Europe/Madrid",
    dayCutover: "06:00:00",
  });
  const cfg = {};
  const stations = await tx
    .insert(kitchenStations)
    .values([
      { ...cfg, name: "Grill" },
      { ...cfg, name: "Kitchen", isDefault: true },
      { ...cfg, name: "Bar" },
      { ...cfg, name: "Closed bar" },
      { ...cfg, name: "Retired", active: false },
    ])
    .returning();
  return {
    cfg,
    grill: stations[0]!.id,
    kitchen: stations[1]!.id,
    bar: stations[2]!.id,
    closed: stations[3]!.id,
  };
}

describe("station day seats", () => {
  it("lists destinations by name and omits the source and unavailable stations", async () => {
    await withTransaction(suite.db, async (tx) => {
      const f = await stationFixture(tx);
      await setStationToday(tx, f.closed, { to: null }, AT, await seedActivityActor(tx));
      expect(await VENUE_SERVICE.stationDestinations(tx, f.grill, AT)).toEqual([
        { id: f.bar, name: "Bar", isDefault: false, preferred: false },
        { id: f.kitchen, name: "Kitchen", isDefault: true, preferred: false },
      ]);
    });
  });

  it("offers and accepts a station made default after closing for the day", async () => {
    await withTransaction(suite.db, async (tx) => {
      const f = await stationFixture(tx);
      const actor = await seedActivityActor(tx);
      await VENUE_SERVICE.closeStationForToday(tx, f.bar, f.kitchen, AT, actor);
      await tx
        .update(kitchenStations)
        .set({ isDefault: false })
        .where(eq(kitchenStations.id, f.kitchen));
      await tx
        .update(kitchenStations)
        .set({ isDefault: true })
        .where(eq(kitchenStations.id, f.bar));
      expect(await VENUE_SERVICE.stationDestinations(tx, f.grill, AT)).toContainEqual(
        expect.objectContaining({ id: f.bar, isDefault: true }),
      );
      await VENUE_SERVICE.closeStationForToday(tx, f.grill, f.bar, AT, actor);
      expect((await VENUE_SERVICE.stationStates(tx, AT)).get(f.grill)?.sendsTo).toBe(f.bar);
    });
  });

  it("closes the chosen station for this business day and records its destination", async () => {
    await withTransaction(suite.db, async (tx) => {
      const f = await stationFixture(tx);
      const actor = await seedActivityActor(tx);
      const session = (
        tx as unknown as { session: { prepareQuery: (query: { sql: string }) => unknown } }
      ).session;
      const prepared = vi.spyOn(session, "prepareQuery");
      try {
        await VENUE_SERVICE.closeStationForToday(tx, f.grill, f.bar, AT, actor);
        const reads = prepared.mock.calls.map(([query]) => query.sql);
        expect(reads.filter((sql) => sql.includes('from "kitchen_stations"'))).toHaveLength(2);
        expect(reads.filter((sql) => sql.includes('from "settings"'))).toHaveLength(1);
      } finally {
        prepared.mockRestore();
      }
      expect(
        await tx
          .select({
            id: kitchenStations.id,
            stationId: kitchenStations.id,
            businessDay: kitchenStations.closedOnDay,
            open: sql<boolean>`0`.mapWith(Boolean),
            sendsToStationId: kitchenStations.closedSendsToStationId,
          })
          .from(kitchenStations)
          .where(and(isNotNull(kitchenStations.closedOnDay), eq(kitchenStations.id, f.grill))),
      ).toEqual([
        {
          id: expect.any(String),
          stationId: f.grill,
          businessDay: "2026-10-02",
          open: false,
          sendsToStationId: f.bar,
        },
      ]);
      expect((await VENUE_SERVICE.stationStates(tx, AT)).get(f.grill)).toMatchObject({
        open: false,
        sendsTo: f.bar,
        why: "closed_by_hand",
      });
    });
  });

  it("opens a station by deleting its closure and destination", async () => {
    await withTransaction(suite.db, async (tx) => {
      const f = await stationFixture(tx);
      await setStationToday(tx, f.grill, { to: f.bar }, AT, await seedActivityActor(tx));
      await VENUE_SERVICE.openStationForToday(tx, f.grill, AT, await seedActivityActor(tx));
      expect(
        await tx
          .select({
            id: kitchenStations.id,
            stationId: kitchenStations.id,
            businessDay: kitchenStations.closedOnDay,
            open: sql<boolean>`0`.mapWith(Boolean),
            sendsToStationId: kitchenStations.closedSendsToStationId,
          })
          .from(kitchenStations)
          .where(and(isNotNull(kitchenStations.closedOnDay), eq(kitchenStations.id, f.grill))),
      ).toEqual([]);
      expect((await VENUE_SERVICE.stationStates(tx, AT)).get(f.grill)).toMatchObject({
        open: true,
        sendsTo: null,
        why: "open",
      });
    });
  });
});
