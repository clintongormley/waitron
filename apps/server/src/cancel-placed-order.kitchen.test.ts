import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedZone } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  kitchenNotices,
  printJobs,
  saleVoids,
  sales,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { createPrinter } from "@waitron/printing";
import { attachPrinterToStation } from "./station-printers.js";
import {
  cancelBillOnTill,
  cancelBillRequest,
  closeWithoutPayingPath,
} from "./testing/cancel-bill.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import {
  inTx,
  provisionBillVenue,
  seedHandOverBeforePayment,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: BillVenue;
let zoneId: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    zoneId = await inTx(venue, async (tx) => {
      const [zone] = [await seedZone(tx, { name: "Counter, pays after sending" })];
      await offerProducts(tx, { zone: { zoneId: zone!.id }, orderStart: "counter" });
      await tx.execute(
        sql`update floor_zones set paid_when = 'ticket_then_pay' where id = ${zone!.id}`,
      );
      return zone!.id;
    });
  },
});

/** The answer for a bill at no table. */
const CANCELLED = { status: 200, json: { state: "closed", departures: [] } };
const ADMIN = () => ({ personId: venue.adminId, pin: "1234" });

/** Cancels the order as the till does, on an administrator's PIN. */
const cancel = (id: string) =>
  cancelBillOnTill({ app: venue.app, cookie: venue.cookie, db: venue.db }, id, {
    override: ADMIN(),
  });

const deps = () => ({ db: venue.db, backend: venue.backend, clock: venue.clock });

describe("cancelling a counter order the kitchen already has", () => {
  it.each(["fired", "served", "unfired", "collected"] as const)(
    "cancelling %s work tells only a station still making it",
    async (stage) => {
      const id = randomUUID();
      await parkOrder(deps(), venue.cfg, {
        id,
        zoneId,
        lines: [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
        operatorId: venue.operatorId,
      });
      await placeOrder(
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        id,
        venue.operatorId,
      );
      const [item] = await ticketItemsWithBill(venue.db).where(
        eq(workingOrderLines.workingOrderId, id),
      );
      expect(item).toMatchObject({ state: "queued", firedAt: expect.any(String) });
      if (stage === "served")
        await inTx(venue, (tx) =>
          tx
            .update(workingOrderLines)
            .set({ servedQuantity: 1000, servedAt: "2026-11-11T10:00:00Z" })
            .where(eq(workingOrderLines.id, item!.workingOrderLineId)),
        );
      if (stage === "unfired")
        await inTx(venue, (tx) =>
          tx.update(ticketItems).set({ firedAt: null }).where(eq(ticketItems.id, item!.id)),
        );
      if (stage === "collected") await seedHandOverBeforePayment(venue, id);
      const printerId = await inTx(venue, async (tx) => {
        const printer = await createPrinter(tx, {
          name: `Kitchen ${randomUUID().slice(0, 8)}`,
          transport: "cloud_poll",
          pollId: randomUUID(),
        });
        await attachPrinterToStation(tx, { stationId: item!.stationId, printerId: printer.id });
        return printer.id;
      });

      const { view, ...answer } = await cancel(id);

      if (stage === "fired" || stage === "unfired") expect(answer).toEqual(CANCELLED);
      else {
        expect(view).toMatchObject({
          ending: "unpaid",
          served: { dishes: [{ name: "Steak", quantity: "1.000" }] },
          sent: { dishes: [], cancelSlip: false },
        });
        expect({ status: answer.status, code: answer.json.code }).toEqual({
          status: 409,
          code: "bill.changed",
        });
        const left = await send(venue.app, venue.cookie, "POST", closeWithoutPayingPath(id), {
          ...(await cancelBillRequest(venue.db, id, view!.shown, ADMIN())),
          ending: "unpaid",
        });
        expect(left.status, JSON.stringify(left.json)).toBe(200);
      }
      expect(await statusOf(venue, id)).toBe(
        stage === "fired" || stage === "unfired" ? "abandoned" : "placed",
      );
      expect(
        await venue.db
          .select({ kind: kitchenNotices.kind })
          .from(kitchenNotices)
          .where(eq(kitchenNotices.workingOrderId, id)),
      ).toEqual(stage === "fired" ? [{ kind: "void" }] : []);
      expect(
        await venue.db
          .select({ id: printJobs.id })
          .from(printJobs)
          .where(eq(printJobs.printerId, printerId)),
      ).toHaveLength(stage === "fired" ? 1 : 0);
    },
  );
});

describe("cancelling a counter order whose receipt nobody paid and nothing was served on", () => {
  it("cancels the receipt and tells the station making the dish", async () => {
    const id = randomUUID();
    await parkOrder(deps(), venue.cfg, {
      id,
      zoneId,
      lines: [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
      operatorId: venue.operatorId,
    });
    const tillDeps = { ...deps(), admission: testTradingAdmission() };
    await issueOrderInvoice(tillDeps, venue.cfg, id, venue.operatorId);
    await placeOrder(tillDeps, venue.cfg, id, venue.operatorId);

    const { view, ...answer } = await cancel(id);

    expect(view).toMatchObject({ ending: "cancel" });
    expect(answer).toEqual(CANCELLED);
    const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
    expect(
      await venue.db
        .select({ voidedBy: saleVoids.voidedBy })
        .from(saleVoids)
        .where(eq(saleVoids.saleId, sale!.id)),
    ).toEqual([{ voidedBy: venue.adminId }]);
    expect(
      await venue.db
        .select({ kind: kitchenNotices.kind })
        .from(kitchenNotices)
        .where(eq(kitchenNotices.workingOrderId, id)),
    ).toEqual([{ kind: "void" }]);
  });

  it("refuses once the order was handed over, naming its dishes and writing nothing", async () => {
    const id = randomUUID();
    await parkOrder(deps(), venue.cfg, {
      id,
      zoneId,
      lines: [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
      operatorId: venue.operatorId,
    });
    const tillDeps = { ...deps(), admission: testTradingAdmission() };
    await issueOrderInvoice(tillDeps, venue.cfg, id, venue.operatorId);
    await placeOrder(tillDeps, venue.cfg, id, venue.operatorId);
    await seedHandOverBeforePayment(venue, id);
    const [line] = await venue.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));

    const { view, ...answer } = await cancel(id);

    expect(view).toMatchObject({
      ending: "unpaid",
      served: { dishes: [{ lineId: line!.id, name: "Steak", quantity: "1.000" }] },
    });
    expect({ status: answer.status, code: answer.json.code }).toEqual({
      status: 409,
      code: "bill.changed",
    });
    const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
    expect(await venue.db.select().from(saleVoids).where(eq(saleVoids.saleId, sale!.id))).toEqual(
      [],
    );
    const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
    expect(order!.status).toBe("placed");
  });
});
