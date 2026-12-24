import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { devices, printers } from "@waitron/db";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { send } from "./testing/bill-venue.js";
import { collect, placedIssuedBill, provisionOrderVenue } from "./testing/order-venue.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("lists only drawers a till can open, by name, even with the printer switched off", async () => {
  const { db } = store;
  const venue = await provisionOrderVenue(db);
  const bill = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, bill, "3.00")).status).toBe(200);
  const [bar, office] = await db
    .insert(printers)
    .values(
      ["Bar", "Office", "Unassigned"].map((name) => ({
        name,
        transport: "cloud_poll" as const,
        pollId: randomUUID(),
        hasCashDrawer: true,
        active: false,
      })),
    )
    .returning();
  for (const [drawer, capabilities] of [
    [bar!, ["open-cash-drawer"]],
    [office!, []],
  ] as const) {
    const { deviceId } = await seedDevice(db, { capabilities: [...capabilities] });
    await db
      .update(devices)
      .set({ cashDrawerPrinterId: drawer.id })
      .where(eq(devices.id, deviceId));
  }
  const read = () =>
    send(venue.orders, venue.adminDashboard, "GET", `/management-api/orders/${bill}/money`);
  const receipt = { id: venue.printerId, name: "Receipt printer" };
  expect(await read()).toMatchObject({
    status: 200,
    json: { drawers: [{ id: bar!.id, name: "Bar" }, receipt] },
  });
  await db.update(printers).set({ hasCashDrawer: false }).where(eq(printers.id, bar!.id));
  expect(await read()).toMatchObject({ status: 200, json: { drawers: [receipt] } });
  await db
    .update(printers)
    .set({ hasCashDrawer: true, deletedAt: new Date().toISOString() })
    .where(eq(printers.id, bar!.id));
  expect(await read()).toMatchObject({ status: 200, json: { drawers: [receipt] } });
});
