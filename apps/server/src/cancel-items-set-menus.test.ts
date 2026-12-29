import { and, eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { adjustments } from "@waitron/adjustments";
import { kitchenPrintJobs, kitchenStations, orderEvents, ticketItems } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { attachPrinterToStation } from "./station-printers.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { send } from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  cancelItemHttp,
  cancelItemsRequest,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { inTx, seatWithNoAllergies } from "./testing/party-venue.js";
import {
  sendSpecDishes,
  setupSetMenuSpecVenue,
  specBill,
  specGrouping,
  specLineId,
  specRows,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";

let spec: SpecVenue;
let app: Hono;
let cookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    const { venue } = spec;
    await inTx(venue, async (tx) => {
      const stations = await tx.select({ id: kitchenStations.id }).from(kitchenStations);
      const printer = await createPrinter(tx, {
        name: "Kitchen printer",
        transport: "cloud_poll",
        pollId: `poll-${crypto.randomUUID()}`,
      });
      for (const { id } of stations)
        await attachPrinterToStation(tx, { stationId: id, printerId: printer.id });
    });
    ({ app, cookie } = await specTillApp(spec));
  },
});

/** A bill the kitchen was sent 3 Soups and 1 Hake for: one Daily menu and a row of two Soups. */
async function soupsAndHake() {
  const { venue, daily } = spec;
  const bill = await seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));
  await sendSpecDishes(
    spec,
    bill,
    (["Soup", "Soup", "Soup", "Hake"] as const).map((dish) => ({ dish, from: daily })),
    "fire",
  );
  return bill;
}

const soupsOf = async (billId: string) =>
  (await specRows(spec, billId)).filter(
    ({ setMenuRole, productId }) =>
      setMenuRole !== "set_menu" && productId === spec.productIds.Soup,
  );

async function cancel(
  billId: string,
  dishes: Parameters<typeof cancelItemsRequest>[2],
  overrides?: Record<string, unknown>,
) {
  const { path, body } = await cancelItemsRequest(spec.venue.db, billId, dishes, overrides);
  return send(app, cookie, "POST", path, body);
}

async function snapshot(billId: string) {
  const ids = (await specRows(spec, billId)).map(({ id }) => id);
  return {
    lines: await specRows(spec, billId),
    tickets: (await spec.venue.db.select().from(ticketItems)).filter(({ workingOrderLineId }) =>
      ids.includes(workingOrderLineId!),
    ),
    records: await recordsOf(billId),
  };
}

const recordsOf = (billId: string) =>
  spec.venue.db.select().from(adjustments).where(eq(adjustments.workingOrderId, billId));

describe("cancelling several dishes of a bill with set menus", () => {
  it("cancels two dishes of one set menu together", async () => {
    const bill = await specBill(spec, "fire");
    const before = await specRows(spec, bill.tabId);
    const menuId = bill.daily[0]!;
    const named = before
      .filter(({ setMenuLineId }) => setMenuLineId === menuId)
      .map(({ id }) => id);
    expect(named).toHaveLength(2);
    const answer = await cancel(bill.tabId, named);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const dishes = (rows: typeof before) =>
      rows.filter(({ setMenuRole }) => setMenuRole !== "set_menu").map(({ id }) => id);
    expect(dishes(await specRows(spec, bill.tabId)).sort()).toEqual(
      dishes(before)
        .filter((id) => !named.includes(id))
        .sort(),
    );
    const { rows, total } = await specGrouping(spec, bill.tabId);
    expect(total).toBe(rows.reduce((sum, { price }) => sum + price, 0));
  });

  it.each(["Daily", "bill"])(
    "records three started Soups with a discount on the %s",
    async (target) => {
      const { venue } = spec;
      const { tabId } = await soupsAndHake();
      const soups = await soupsOf(tabId);
      const menu = soups.find((s) => s.setMenuLineId !== null)!;
      const pair = soups.filter((s) => s.setMenuLineId === null).map((s) => s.id);
      const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON));
      await inTx(venue, async (tx) =>
        holdDiscount(
          tx,
          {
            reasonId: { complaint: await reasonIdOf(tx, REASONS.house) },
            staffId: venue.operator.personId,
          },
          target === "bill"
            ? { workingOrderId: tabId }
            : {
                workingOrderId: tabId,
                setMenuId: spec.daily.menuId,
                setMenuName: "Daily menu",
                setMenuLineId: menu.setMenuLineId,
              },
        ),
      );
      const answer = await cancel(tabId, [menu.id, pair], { preparationStarted: true, reasonId });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(await soupsOf(tabId)).toEqual([]);
      expect((await specGrouping(spec, tabId)).total).toBe(1400);
      const records = await recordsOf(tabId);
      if (target === "bill") {
        expect(records.map(({ quantity }) => quantity)).toEqual([1000, 1000, 1000]);
        return;
      }
      expect(records).toHaveLength(2);
      expect(records).toContainEqual(expect.objectContaining({ quantity: 1000, reduction: 600 }));
      expect(records).toContainEqual(expect.objectContaining({ quantity: 2000, reduction: 600 }));
    },
  );

  it.each([
    { preparationStarted: undefined, records: 0 },
    { preparationStarted: true, records: 3 },
  ])(
    "cancels a row's portions one at a time once cancelling the menu's dish breaks up the row ($preparationStarted)",
    async ({ preparationStarted, records }) => {
      const { venue } = spec;
      const bill = await soupsAndHake();
      const soups = await soupsOf(bill.tabId);
      const inMenu = soups.filter(({ setMenuLineId }) => setMenuLineId !== null);
      const row = soups.filter(({ setMenuLineId }) => setMenuLineId === null);
      expect([inMenu.length, row.length]).toEqual([1, 2]);
      const answer = await cancel(
        bill.tabId,
        [inMenu[0]!.id, row.map(({ id }) => id)],
        preparationStarted === undefined
          ? {}
          : {
              preparationStarted,
              reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
            },
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(await soupsOf(bill.tabId)).toEqual([]);
      // The same dishes cancelled one request at a time leave the same bill.
      const apart = await soupsAndHake();
      for (let left = 3; left > 0; left -= 1) {
        const [soup] = await soupsOf(apart.tabId);
        const one = await cancelItemHttp(venue.db, app, cookie, apart.tabId, soup!.lineNo);
        expect(one.status, JSON.stringify(one.json)).toBe(200);
      }
      const grouping = await specGrouping(spec, bill.tabId);
      expect(grouping).toEqual(await specGrouping(spec, apart.tabId));
      expect(grouping.total).toBe(1400);
      const recorded = await recordsOf(bill.tabId);
      expect(recorded).toHaveLength(records);
      for (const { quantity } of recorded) expect(quantity).toBe(1000);
    },
  );

  it("cancels a broken-up row's portions in line order, whatever order the request lists them in", async () => {
    const { venue } = spec;
    const bill = await soupsAndHake();
    const soups = await soupsOf(bill.tabId);
    const inMenu = soups.find(({ setMenuLineId }) => setMenuLineId !== null)!;
    const row = soups
      .filter(({ setMenuLineId }) => setMenuLineId === null)
      .sort((a, b) => a.lineNo - b.lineNo)
      .map(({ id }) => id);
    expect(row).toHaveLength(2);
    const answer = await cancel(bill.tabId, [inMenu.id, [...row].reverse()], {
      preparationStarted: true,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const removed = await venue.db
      .select({ lineId: orderEvents.lineId })
      .from(orderEvents)
      .where(and(eq(orderEvents.fromOrderId, bill.tabId), eq(orderEvents.kind, "dish.cancelled")))
      .orderBy(sql`rowid`);
    expect(removed.map(({ lineId }) => lineId)).toEqual([inMenu.id, ...row]);
  });

  it("takes off a broken-up row's portions, recording which one the kitchen started", async () => {
    const { venue } = spec;
    const bill = await soupsAndHake();
    const soups = await soupsOf(bill.tabId);
    const inMenu = soups.find(({ setMenuLineId }) => setMenuLineId !== null)!;
    const row = soups.filter(({ setMenuLineId }) => setMenuLineId === null).map(({ id }) => id);
    const started = row[1]!;
    await inTx(venue, async (tx) => {
      const [ticket] = await tx
        .select({ id: ticketItems.id })
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, started));
      await advanceTicketItem(tx, ticket!.id, "preparing");
    });
    const others = (await specRows(spec, bill.tabId))
      .filter(
        ({ setMenuRole, id }) => setMenuRole !== "set_menu" && ![inMenu.id, ...row].includes(id),
      )
      .map(({ id }) => id);
    expect(others).toHaveLength(1);
    const slipIds = async () =>
      (
        await venue.db
          .select({ id: kitchenPrintJobs.printJobId })
          .from(kitchenPrintJobs)
          .where(
            and(
              eq(kitchenPrintJobs.workingOrderId, bill.tabId),
              eq(kitchenPrintJobs.correctionSlip, true),
            ),
          )
      ).map(({ id }) => id);
    expect(await slipIds()).toEqual([]);
    const answer = await cancel(bill.tabId, [inMenu.id, row], {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const left = (await specRows(spec, bill.tabId)).filter(
      ({ setMenuRole }) => setMenuRole !== "set_menu",
    );
    expect(left.map(({ id }) => id)).toEqual(others);
    const records = await recordsOf(bill.tabId);
    expect(records).toHaveLength(3);
    for (const record of records)
      expect(record).toMatchObject({
        action: "cancel",
        quantity: 1000,
        chargeKept: false,
        preparationStarted: record.lineId === started,
      });
    expect(records.map(({ lineId }) => lineId).sort()).toEqual([inMenu.id, ...row].sort());
    expect(await slipIds()).toHaveLength(3);
  });

  it("leaves out a portion of a broken-up row whose charge was kept before", async () => {
    const { venue } = spec;
    const bill = await soupsAndHake();
    const soups = await soupsOf(bill.tabId);
    const inMenu = soups.find(({ setMenuLineId }) => setMenuLineId !== null)!;
    const row = soups.filter(({ setMenuLineId }) => setMenuLineId === null).map(({ id }) => id);
    const kept = await cancel(bill.tabId, [row[0]!], {
      outcome: "keep_charge",
      preparationStarted: true,
    });
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    const answer = await cancel(bill.tabId, [inMenu.id, row], {
      preparationStarted: true,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await soupsOf(bill.tabId)).map(({ id }) => id)).toEqual([row[0]]);
    expect((await recordsOf(bill.tabId)).map(({ chargeKept }) => chargeKept).sort()).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("refuses a whole set menu, cancelling nothing", async () => {
    const bill = await specBill(spec, "fire");
    const before = await snapshot(bill.tabId);
    const answer = await cancel(
      bill.tabId,
      [await specLineId(spec, bill.tabId, "Soup"), bill.daily[0]!],
      { reasonId: await inTx(spec.venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
    );
    expect(answer.json).toMatchObject({ code: "set_menu.worked_out_by_bill" });
    expect(await snapshot(bill.tabId)).toEqual(before);
  });
});
