import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "./client.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { removedLine } from "./removed-line.js";
import { lineServiceCancellations } from "./schema/line-service-cancellations.js";
import { menuItems } from "./schema/menu/menu.js";
import { orderEvents } from "./schema/order-events.js";
import { workingOrderLines } from "./schema/orders.js";
import { saleLineDishes } from "./schema/sale-line-dishes.js";
import { saleLines, sales } from "./schema/sales.js";
import { invoiceSeries } from "./schema/series.js";
import {
  seedDevice,
  seedMenuItem,
  seedNode,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
} from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";

const AT = "2026-10-27T12:00:00.000Z";
const BURGER = { name: "Burger", descriptions: { en: "Burger" }, unitPriceGross: 1650 };

describe("removedLine", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let orderId = "";
  let saleLineId = "";
  let actorId = "";
  let nodeId = "";
  let nextLineNo = 0;

  beforeEach(async () => {
    db = suite.db;
    nextLineNo = 0;
    await seedVenue(db, { name: "Loc", invoiceLocales: ["en"] });
    nodeId = await seedNode(db);
    const { deviceId } = await seedDevice(db);
    actorId = await seedPerson(db);
    ({ id: orderId } = await seedWorkingOrder(db, {
      source: "dashboard",
      deviceId: null,
      nodeId,
      orderNumber: 1,
      status: "open",
      openedAt: AT,
    }));
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "FA", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    const [sale] = await db
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId,
        seriesId: series!.id,
        invoiceNumber: 1,
        issuedAt: AT,
        issuedOffsetMinutes: 60,
        total: 1650,
        vatBreakdown: [],
        locale: "en",
        invoiceLocales: ["en"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      })
      .returning({ id: sales.id });
    const [line] = await db
      .insert(saleLines)
      .values({
        saleId: sale!.id,
        lineNo: 1,
        ...BURGER,
        quantity: 1000,
        unitPrice: 1650,
        vatRate: 1000,
        lineTotal: 1650,
      })
      .returning({ id: saleLines.id });
    saleLineId = line!.id;
  });

  /** A line on the order: a burger the receipt lists, wholly cancelled and charging nothing, as
   * `deleteDishes` keeps one, unless `shape` says otherwise. */
  async function line(
    shape: {
      lineTotal?: number;
      cancelled?: number | null;
      onReceipt?: boolean;
      parentLineId?: string;
      event?: Record<string, unknown> | null;
      inSetMenu?: true;
    } = {},
  ): Promise<string> {
    nextLineNo += 1;
    const [row] = await db
      .insert(workingOrderLines)
      .values({
        ...BURGER,
        lineNo: nextLineNo,
        workingOrderId: orderId,
        quantity: 1000,
        lineTotal: shape.lineTotal ?? 0,
        parentLineId: shape.parentLineId ?? null,
        ...(shape.inSetMenu && (await inSetMenu())),
      })
      .returning({ id: workingOrderLines.id });
    const id = row!.id;
    const cancelled = shape.cancelled === undefined ? 1000 : shape.cancelled;
    if (cancelled !== null)
      await db
        .insert(lineServiceCancellations)
        .values({ lineId: id, quantity: cancelled, cancelledAt: AT, wasStarted: false, actorId });
    if (shape.onReceipt ?? shape.parentLineId === undefined)
      await db.insert(saleLineDishes).values({ saleLineId, dishLineId: id });
    const event = shape.event === undefined ? { voidedQuantity: 1 } : shape.event;
    if (event !== null)
      await db
        .insert(orderEvents)
        .values({ lineId: id, kind: "dish.cancelled", fromOrderId: orderId, detail: event });
    return id;
  }

  /** A dish line's columns as a set menu's dish, offered on a menu. */
  async function inSetMenu() {
    const menuItemId = await seedMenuItem(db);
    const [item] = await db.select().from(menuItems).where(eq(menuItems.id, menuItemId));
    return {
      menuItemId,
      menuId: item!.menuId,
      menuName: "Lunch",
      offerDepartmentId: "dining-room",
      departmentName: "Dining room",
      unitId: "each",
      soldInEach: true,
      offerUnitName: { en: "portion" },
      offerUnitPrecision: 0,
      offerCategoryName: "Mains",
      setMenuRole: "dish" as const,
      setMenuPlace: 1,
      countsAsCourseId: "main",
    };
  }

  async function removed(...ids: string[]): Promise<boolean[]> {
    const rows = await db.all<{ removed: number }>(
      sql`select ${removedLine(sql`l.id`)} as removed
        from working_order_lines l
        join json_each(${JSON.stringify(ids)}) wanted on wanted.value = l.id
        order by wanted.key`,
    );
    return rows.map((row) => row.removed === 1);
  }

  it("names a dish taken wholly off, and its extra", async () => {
    const dish = await line();
    const extra = await line({ parentLineId: dish, cancelled: null, event: null });
    expect(await removed(dish, extra)).toEqual([true, true]);
  });

  it("does not name a dish cancelled with its charge kept, which writes no cancel event", async () => {
    const dish = await line({ event: null });
    const extra = await line({ parentLineId: dish, cancelled: null, event: null });
    expect(await removed(dish, extra)).toEqual([false, false]);
  });

  it("does not name a dish whose only cancel event is a part cancel", async () => {
    expect(
      await removed(await line({ event: { voidedQuantity: 1, quantityBeforeVoid: 2 } })),
    ).toEqual([false]);
  });

  it("names a dish a whole removal followed a part cancel on", async () => {
    const dish = await line({ event: { voidedQuantity: 1, quantityBeforeVoid: 2 } });
    await db.insert(orderEvents).values({
      lineId: dish,
      kind: "dish.cancelled",
      fromOrderId: orderId,
      detail: { voidedQuantity: 1 },
    });
    expect(await removed(dish)).toEqual([true]);
  });

  it("does not name a dish that still charges, is cancelled in part, or is not on the receipt", async () => {
    expect(
      await removed(
        await line({ lineTotal: 1650 }),
        await line({ cancelled: 500 }),
        await line({ cancelled: null }),
        await line({ onReceipt: false }),
      ),
    ).toEqual([false, false, false, false]);
  });

  it("does not name a dish still in a set menu", async () => {
    expect(await removed(await line({ inSetMenu: true }))).toEqual([false]);
  });

  it("does not name a dish moved rather than cancelled", async () => {
    const dish = await line({ event: null });
    const { id: toOrderId } = await seedWorkingOrder(db, {
      source: "dashboard",
      deviceId: null,
      nodeId,
      orderNumber: 2,
      status: "open",
      openedAt: AT,
    });
    await db
      .insert(orderEvents)
      .values({ lineId: dish, kind: "dish.moved", fromOrderId: orderId, toOrderId });
    expect(await removed(dish)).toEqual([false]);
  });
});
