import { TORTE } from "./testing/venue-dessert.js";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  kitchenStations,
  lineServiceCancellations,
  menuItems,
  nowIso,
  ticketItems,
  workingOrderLines,
  workingOrders,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readOrderPreviewItems } from "./order-preview.js";
import { listHeldOrders } from "./working-order-held-read.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";

let venue: BillVenue;
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

beforeEach(async () => {
  venue = await provisionBillVenue(suite.db);
});

describe("A738 order previews", () => {
  it("A738 lists stored dish variant extras quantity and note for open placed and settled orders", async () => {
    const orders = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const ids = orders.map(() => [randomUUID(), randomUUID(), randomUUID()]);
    await withTransaction(venue.db, async (tx) => {
      const [station] = await tx.select({ id: kitchenStations.id }).from(kitchenStations).limit(1);
      const menuItemId = venue.offerFor(TORTE);
      const [menuItem] = await tx
        .select({ menuId: menuItems.menuId })
        .from(menuItems)
        .where(eq(menuItems.id, menuItemId));
      for (const [i, id] of orders.entries()) {
        await seedWorkingOrder(tx, {
          id,
          source: "dashboard",
          deviceId: null,
          nodeId: venue.cfg.nodeId,
          orderNumber: 100 + i,
          status: "open",
        });
        if (i === 3) continue;
        const [dish, extra, plain] = ids[i]!;
        // Insert out of display order; no live product/offer backs these recorded names.
        await tx.insert(workingOrderLines).values([
          {
            id: plain!,
            workingOrderId: id,
            lineNo: 3,
            name: "Staff water",
            descriptions: { "es-ES": "Customer water" },
            kitchenName: "KITCHEN WATER",
            quantity: 2000,
            unitPriceGross: 100,
            lineTotal: 200,
          },
          {
            id: dish!,
            workingOrderId: id,
            lineNo: 1,
            name: "Staff soup",
            variantName: "Large",
            variantDescriptions: { "es-ES": "Customer large" },
            variantKitchenName: "LG",
            descriptions: { "es-ES": "Customer soup" },
            kitchenName: "KITCHEN SOUP",
            quantity: 375,
            countAsPortions: false,
            unitName: { en: "l" },
            unitPriceGross: 400,
            lineTotal: 150,
            note: "No salt <please>",
          },
          {
            id: extra!,
            workingOrderId: id,
            lineNo: 2,
            parentLineId: dish!,
            name: "Staff cheese",
            descriptions: { "es-ES": "Customer cheese" },
            kitchenName: "KITCHEN CHEESE",
            quantity: 750,
            unitName: i === 2 ? { en: "pc" } : { en: "kg", es: "kg" },
            ...(i === 2
              ? {
                  menuItemId,
                  menuId: menuItem!.menuId,
                  menuName: "Menu",
                  offerDepartmentId: randomUUID(),
                  departmentName: "Counter",
                  unitId: "each",
                  soldInEach: true,
                  offerUnitName: { en: "Each" },
                  offerUnitPrecision: 0,
                  offerCategoryName: "Sides",
                }
              : {}),
            unitPriceGross: 100,
            lineTotal: 75,
          },
        ]);
        if (i === 1 || i === 2)
          await tx
            .update(workingOrders)
            .set({
              status: i === 1 ? "placed" : "settled",
              settledAt: i === 2 ? nowIso() : null,
            })
            .where(eq(workingOrders.id, id));
        if (i === 2)
          await tx.insert(ticketItems).values({
            workingOrderLineId: dish!,
            stationId: station!.id,
            state: "queued",
            firedAt: nowIso(),
            quantity: 125,
          });
      }
    });
    await withTransaction(venue.db, async (tx) => {
      const query = vi.spyOn(tx, "select");
      try {
        expect(await readOrderPreviewItems(tx, [])).toEqual(new Map());
        expect(query).not.toHaveBeenCalled();
        const previews = await readOrderPreviewItems(tx, orders);
        expect(query).toHaveBeenCalledTimes(1);
        expect(previews.get(orders[3]!)).toEqual([]);
        expect(previews.get(orders[0]!)?.[0]?.quantity).toBe("0.375");
      } finally {
        query.mockRestore();
      }
    });
    const parked = await listHeldOrders({ db: venue.db });
    const waiting = await listCounterWaiting({ db: venue.db });
    for (const [i, list] of [
      [0, parked],
      [1, waiting],
      [2, waiting],
    ] as const) {
      const row = list.find((order) => order.id === orders[i])!;
      expect(row).toMatchObject({ orderNumber: 100 + i, total: "4.25" });
      expect(row.items).toEqual([
        {
          lineId: ids[i]![0],
          name: "Staff soup (Large)",
          quantity: "0.375",
          unitName: { en: "l" },
          note: "No salt <please>",
          extras: [
            {
              lineId: ids[i]![1],
              name: "Staff cheese",
              quantity: "0.750",
              ...(i === 2 ? {} : { unitName: { en: "kg", es: "kg" } }),
            },
          ],
        },
        { lineId: ids[i]![2], name: "Staff water", quantity: "2.000", note: null, extras: [] },
      ]);
    }
    expect(parked.find((order) => order.id === orders[3])).toMatchObject({
      counts: { ordered: 0, unsent: 0, held: 0, waiting: 0, ready: 0 },
      total: "0.00",
      items: [],
    });
    expect(parked.map((row) => row.id)).toEqual([orders[0], orders[3]]);
    expect(waiting.map((row) => row.id)).toEqual([orders[1], orders[2]]);
  });

  /** Previews an order of three Soups with six Cheeses, one Soup cancelled, and two Waters, both
   * cancelled. */
  async function previewCancelled(status: "open" | "placed" | "settled") {
    const id = randomUUID();
    const [soup, cheese, water] = [randomUUID(), randomUUID(), randomUUID()];
    const priced = {
      workingOrderId: id,
      descriptions: { "es-ES": "Customer dish" },
      kitchenName: "KITCHEN DISH",
      unitPriceGross: 100,
      lineTotal: 100,
    };
    const items = await withTransaction(venue.db, async (tx) => {
      await seedWorkingOrder(tx, {
        id,
        source: "dashboard",
        deviceId: null,
        nodeId: venue.cfg.nodeId,
        orderNumber: 200,
        status: "open",
      });
      await tx.insert(workingOrderLines).values([
        { ...priced, id: soup, lineNo: 1, name: "Soup", quantity: 3000 },
        { ...priced, id: cheese, lineNo: 2, name: "Cheese", quantity: 6000, parentLineId: soup },
        { ...priced, id: water, lineNo: 3, name: "Water", quantity: 2000 },
      ]);
      const cancel = (lineId: string, quantity: number) =>
        tx.insert(lineServiceCancellations).values({
          lineId,
          quantity,
          cancelledAt: nowIso(),
          wasStarted: false,
          actorId: venue.operatorId,
        });
      await cancel(soup, 1000);
      await cancel(water, 2000);
      if (status !== "open")
        await tx
          .update(workingOrders)
          .set({ status, settledAt: status === "settled" ? nowIso() : null })
          .where(eq(workingOrders.id, id));
      return (await readOrderPreviewItems(tx, [id])).get(id);
    });
    return { items, soup, cheese, water };
  }

  it("names a settled order's dish by the quantity not cancelled, its extras with it, and leaves out one wholly cancelled", async () => {
    const { items, soup, cheese } = await previewCancelled("settled");

    expect(items).toEqual([
      {
        lineId: soup,
        name: "Soup",
        quantity: "2.000",
        note: null,
        extras: [{ lineId: cheese, name: "Cheese", quantity: "4.000" }],
      },
    ]);
  });

  it.each(["open", "placed"] as const)(
    "names every dish of an unpaid %s order by its whole quantity, cancelled ones too",
    async (status) => {
      const { items, soup, cheese, water } = await previewCancelled(status);

      expect(items).toEqual([
        {
          lineId: soup,
          name: "Soup",
          quantity: "3.000",
          note: null,
          extras: [{ lineId: cheese, name: "Cheese", quantity: "6.000" }],
        },
        { lineId: water, name: "Water", quantity: "2.000", note: null, extras: [] },
      ]);
    },
  );
});
