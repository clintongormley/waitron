import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  devices,
  kitchenStations,
  printJobs,
  saleLines,
  ticketItems,
  units,
  workingOrderLines,
} from "@waitron/db";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  assignProductUnit,
  createExtraList,
  createUnit,
  deleteUnit,
  updateUnit,
  writeProductModifiers,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { resolveSnapshotText } from "@waitron/shared";
import { readOrderPreviewItems } from "./order-preview.js";
import { readCurrentOrders } from "./order-group-reads.js";
import { readScopedPassBoard } from "./pass-board.js";
import { createStation } from "./kitchen.js";
import { readMadeHereItems } from "./made-here.js";
import { readOrderDetail } from "./orders-detail.js";
import { previewPayForItems } from "./pay-for-items.js";
import { readStaffUnitNames } from "./staff-unit-names.js";
import { readTabLines } from "./stored-order-lines.js";
import { printedLines } from "./testing/decode-ticket.js";
import { placeGroupedRound, placeGroups } from "./testing/group-submit-fixture.js";
import {
  OPERATOR,
  inTx,
  pay,
  seatWithNoAllergies,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { republishMenus } from "./testing/publish-menu.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { printSaleReceipt } from "./till-sale.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { listTablesWithState } from "./working-order-table-state.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const PORTION = {
  staffName: "Staff portion",
  staffAbbreviation: "ptn",
  name: { en: "serving", es: "ES serving", fr: "portion" },
  abbreviation: { en: "srv", es: "rac", fr: "por" },
  precision: 2,
};

/** One and a half portions of Burger sent from a table, at a venue whose menu is in Spanish first,
 *  then English; French is not one of its languages. */
async function sentPortion(unit: Parameters<typeof createUnit>[1] = PORTION) {
  const v = await setupPartyVenue(suite.db);
  const { stationId, unitId } = await inTx(v, async (tx) => {
    await seedVenueSettings(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "en"] });
    const station = await createStation(tx, { name: "Grill" });
    await routeProductTo(tx, v.productId("Burger"), station.id);
    const { id } = await createUnit(tx, unit, "es");
    await assignProductUnit(tx, v.productId("Burger"), id);
    await republishMenus(tx);
    return { stationId: station.id, unitId: id };
  });
  const { partyId, tabId } = await seatWithNoAllergies(v, await v.table("3"));
  await inTx(v, (tx) =>
    placeGroups(tx, v.cfg, partyId, {
      operatorId: OPERATOR,
      groups: [{ lines: [{ menuItemId: v.item("Burger"), quantity: "1.5" }], release: "fire" }],
    }),
  );
  return { v, partyId, tabId, stationId, unitId };
}

/** The unit's words each staff read sends the till for the one dish sent. */
function staffReads({ v, partyId, tabId, stationId }: Awaited<ReturnType<typeof sentPortion>>) {
  return inTx(v, async (tx) => {
    const current = await readCurrentOrders(tx, partyId);
    const board = await readScopedPassBoard(tx, { stationIds: null, zoneIds: null });
    return {
      preview: (await readOrderPreviewItems(tx, [tabId])).get(tabId)![0]!.unitName,
      sentRow: current.groups.flatMap((group) => group.rows)[0]!.unitName,
      pass: board.inProgress.flatMap((card) => card.items)[0]!.unitName,
      station: (await listStationQueue(tx, stationId))[0]!.items[0]!.unitName,
      bill: (await readTabLines(tx, tabId))[0]!.unitName,
    };
  });
}

const everyRead = <T>(words: T) => ({
  preview: words,
  sentRow: words,
  pass: words,
  station: words,
  bill: words,
});

async function printedReceipt(v: PartyVenue, tabId: string): Promise<string> {
  await inTx(v, async (tx) => {
    const { id } = await createPrinter(tx, {
      name: "Receipts",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      hasCashDrawer: false,
    });
    await tx
      .update(devices)
      .set({ receiptPrinterId: id })
      .where(eq(devices.id, v.cfg.origin.deviceId));
  });
  await pay(v, tabId, "100.00");
  await inTx(v, (tx) => tx.delete(printJobs));
  await printSaleReceipt(v, v.cfg, tabId, "original");
  const [job] = await inTx(v, (tx) => tx.select({ payload: printJobs.payload }).from(printJobs));
  return printedLines(new Uint8Array(job!.payload!)).join("\n");
}

/** A Burger with a measured extra at one station, and a measured Flan at another, sent together. */
async function sentWithMeasuredExtra() {
  const v = await setupPartyVenue(suite.db);
  const { grill, listId } = await inTx(v, async (tx) => {
    await seedVenueSettings(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "en"] });
    const grill = (await createStation(tx, { name: "Grill" })).id;
    const cold = (await createStation(tx, { name: "Cold" })).id;
    await tx
      .update(kitchenStations)
      .set({ showsRestOfOrder: true })
      .where(eq(kitchenStations.id, grill));
    await routeProductTo(tx, v.productId("Burger"), grill);
    await routeProductTo(tx, v.productId("Flan"), cold);
    const { id } = await createUnit(tx, PORTION, "es");
    await assignProductUnit(tx, v.productId("Flan"), id);
    await assignProductUnit(tx, v.productId("Water"), id);
    const [each] = await tx
      .insert(units)
      .values({
        staffName: "Each",
        staffAbbreviation: "pcs",
        seedKey: "each",
        name: { en: "Each" },
        abbreviation: { en: "pcs", es: "ud" },
        precision: 0,
      })
      .returning({ id: units.id });
    await assignProductUnit(tx, v.productId(TORTE), each!.id);
    const list = await createExtraList(
      tx,
      {
        name: "Sides",
        minPicks: 0,
        maxPicks: null,
        active: true,
        items: [
          {
            productId: v.productId("Water"),
            maxQuantity: 1,
            preselected: false,
            price: "1.00",
            portion: "0.5",
          },
          {
            productId: v.productId(TORTE),
            maxQuantity: 2,
            preselected: false,
            price: "1.00",
          },
        ],
      },
      "es",
    );
    await writeProductModifiers(tx, v.productId("Burger"), [{ kind: "extras", id: list.id }]);
    await republishMenus(tx);
    return { grill, listId: list.id };
  });
  const seat = await seatWithNoAllergies(v, await v.table("3"));
  const round = {
    release: "fire" as const,
    lines: [
      {
        menuItemId: v.item("Burger"),
        quantity: "2",
        extras: [{ listId, picks: [{ productId: v.productId("Water"), quantity: 1 }] }],
      },
      { menuItemId: v.item("Flan"), quantity: "1.5" },
    ],
  };
  await inTx(v, (tx) => placeGroupedRound(tx, v.cfg, seat, round, OPERATOR));
  return { v, grill, listId, seat, round };
}

describe("a sent dish's unit on staff screens", () => {
  it("reads in the till's language after Send, the saved language first and only the menu's languages", async () => {
    const sent = await sentPortion();
    const reads = await staffReads(sent);
    expect(reads).toEqual(everyRead({ es: "rac", en: "srv" }));
    expect(Object.keys(reads.sentRow!)).toEqual(["es", "en"]);
    expect(resolveSnapshotText(reads.sentRow!, "en-GB", "es")).toBe("srv");
    expect(resolveSnapshotText(reads.pass!, "en-GB", "es")).toBe("srv");
    const order = await inTx(sent.v, (tx) => readOrderDetail(tx, sent.tabId, "all", false));
    expect(order.lines[0]!.unitName).toEqual({ es: "rac", en: "srv" });
  });

  it("leaves what the order and the sale store, and what the receipt prints, in the main language", async () => {
    const sent = await sentPortion();
    await staffReads(sent);
    const receipt = await printedReceipt(sent.v, sent.tabId);
    expect(receipt).toMatch(/1,50? rac /u);
    expect(receipt).not.toContain("srv");
    const stored = await inTx(sent.v, async (tx) => [
      ...(await tx.select({ unitName: workingOrderLines.unitName }).from(workingOrderLines)),
      ...(await tx.select({ unitName: saleLines.unitName }).from(saleLines)),
    ]);
    expect(stored).toEqual([{ unitName: { es: "rac" } }, { unitName: { es: "rac" } }]);
  });

  it("keeps the saved word alone once the unit is renamed", async () => {
    const sent = await sentPortion();
    await inTx(sent.v, (tx) =>
      updateUnit(tx, sent.unitId, { abbreviation: { es: "ES-new", en: "EN-new" } }, "es"),
    );
    expect(await staffReads(sent)).toEqual(everyRead({ es: "rac" }));
  });

  it("keeps the saved word alone once the unit is deleted", async () => {
    const sent = await sentPortion();
    await inTx(sent.v, async (tx) => {
      const other = await createUnit(tx, { ...PORTION, staffName: "Other portion" }, "es");
      await assignProductUnit(tx, sent.v.productId("Burger"), other.id);
      await deleteUnit(tx, sent.unitId);
      expect(await tx.select().from(units).where(eq(units.id, sent.unitId))).toEqual([]);
    });
    expect(await staffReads(sent)).toEqual(everyRead({ es: "rac" }));
  });

  it("adds the translations of a unit saved under its staff word", async () => {
    const sent = await sentPortion({ ...PORTION, abbreviation: { en: "srv" } });
    expect(await staffReads(sent)).toEqual(everyRead({ es: "ptn", en: "srv" }));
  });

  it("reads measured units on staff screens and omits the bill unit for Each extras", async () => {
    const { v, grill, listId, seat, round } = await sentWithMeasuredExtra();
    const words = { es: "rac", en: "srv" };
    const bill = await inTx(v, (tx) => readTabLines(tx, seat.tabId));
    expect(bill.find((line) => line.name === "Water")).toMatchObject({
      quantity: "1.000",
      unitName: words,
    });
    const current = await inTx(v, (tx) => readCurrentOrders(tx, seat.partyId));
    expect(current.groups[0]!.rows.find((row) => row.name === "Burger")).toMatchObject({
      quantity: "2.000",
      extras: [{ name: "Water", quantity: "1.000", amount: "0.500", unitName: words }],
    });
    const [order] = await inTx(v, (tx) => listStationQueue(tx, grill));
    expect(order!.items[0]!.modifiers[0]).toMatchObject({ amount: "0.500", unitName: words });
    expect(order!.elsewhere![0]).toMatchObject({ name: "FLAN", unitName: words });
    const lines = await inTx(v, async (tx) => {
      await tx.update(ticketItems).set({ madeHere: true });
      return tx.select({ id: ticketItems.workingOrderLineId }).from(ticketItems);
    });
    const made = await readMadeHereItems(suite.db, new Set(lines.map((line) => line.id)));
    expect(made).toMatchObject([
      { name: "Burger", extras: [{ name: "Water", unitName: words }] },
      { name: "Flan", unitName: words },
    ]);

    await inTx(v, (tx) =>
      placeGroupedRound(
        tx,
        v.cfg,
        seat,
        {
          ...round,
          lines: [
            {
              ...round.lines[0]!,
              extras: [{ listId, picks: [{ productId: v.productId(TORTE), quantity: 2 }] }],
            },
          ],
        },
        OPERATOR,
      ),
    );
    const billWithEach = await inTx(v, (tx) => readTabLines(tx, seat.tabId));
    const counted = billWithEach.find((line) => line.name === TORTE);
    expect(counted).toMatchObject({ quantity: "4.000" });
    expect(counted).not.toHaveProperty("unitName");
  });

  it.each([
    { sold: "Waitron's kilograms", hardwareUnit: "kg" as const, code: { hardwareUnit: "kg" } },
    { sold: "a venue's own unit named kg", hardwareUnit: null, code: {} },
  ])("sends staff screens the code of $sold", async ({ hardwareUnit, code }) => {
    const { v, grill, seat } = await sentWithMeasuredExtra();
    const unitName = { es: "kg" };
    await inTx(v, async (tx) => {
      const measured = { unitName, hardwareUnit, soldInEach: false, countAsPortions: false };
      await tx.update(workingOrderLines).set(measured);
    });
    const reads = await inTx(v, async (tx) => {
      const [item] = (await readOrderPreviewItems(tx, [seat.tabId])).get(seat.tabId)!;
      const current = await readCurrentOrders(tx, seat.partyId);
      const sent = current.groups[0]!.rows.find((row) => row.name === "Burger")!;
      const board = await readScopedPassBoard(tx, { stationIds: null, zoneIds: null });
      const passed = board.inProgress
        .flatMap((card) => card.items)
        .find((row) => row.modifiers.length > 0)!;
      const [queued] = await listStationQueue(tx, grill);
      const cooking = queued!.items[0]!;
      const bill = await readTabLines(tx, seat.tabId);
      await tx.update(ticketItems).set({ state: "ready" });
      const tables = await listTablesWithState(tx);
      const { signals } = tables.find((table) => table.party?.id === seat.partyId)!;
      const ready = signals.flatMap((signal) => (signal.kind === "ready" ? signal.byStation : []));
      return {
        preview: [item!, ...item!.extras],
        sentRow: [sent, ...sent.extras],
        pass: [passed, ...passed.modifiers],
        station: [cooking, ...cooking.modifiers],
        elsewhere: queued!.elsewhere!,
        bill,
        floor: ready.flatMap((at) => at.collection!.dishes),
      };
    });
    const unitOf = (row: object) =>
      Object.fromEntries(
        Object.entries(row).filter(([key]) => key === "unitName" || key === "hardwareUnit"),
      );
    const unit = { unitName, ...code };
    expect(
      Object.fromEntries(Object.entries(reads).map(([read, rows]) => [read, rows.map(unitOf)])),
    ).toEqual({
      preview: [unit, unit],
      sentRow: [unit, unit],
      pass: [unit, unit],
      station: [unit, unit],
      elsewhere: [unit],
      bill: [unit, unit, unit],
      floor: [unit, unit],
    });
  });

  it("leaves a line saved with no word for its unit as it was saved", async () => {
    const sent = await sentPortion();
    await inTx(sent.v, (tx) => tx.update(workingOrderLines).set({ unitName: {} }));
    expect(await staffReads(sent)).toEqual(everyRead({}));
  });

  it("previews paying for part of a line saved with no word for its unit", async () => {
    const { v, tabId } = await sentPortion();
    const [line] = await inTx(v, (tx) =>
      tx.update(workingOrderLines).set({ unitName: {} }).returning({ id: workingOrderLines.id }),
    );
    const preview = await previewPayForItems(
      { ...v, admission: testTradingAdmission() },
      v.cfg,
      tabId,
      {
        picks: [{ lineId: line!.id, quantity: "0.5" }],
        method: "cash",
        tendered: "100.00",
      },
      v.operator,
      null,
    );
    expect(preview.bill.lines).toMatchObject([{ name: "Burger", quantity: "0.500", unitName: {} }]);
  });

  it("reads nothing for no lines", async () => {
    expect(await inTx(suite, (tx) => readStaffUnitNames(tx, []))).toEqual(new Map());
  });
});
