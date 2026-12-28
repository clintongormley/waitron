import { randomUUID } from "node:crypto";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { and, eq } from "drizzle-orm";
import {
  readSettings,
  saveSettings,
  floorZones,
  menuPeriods,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { createMenu } from "@waitron/menu";
import {
  createDepartment,
  COLLECTION_SETTINGS,
  readBusinessDayScheduleRevision,
  replaceMenuWeek,
  resolveZoneContext,
  saveMenuPeriod,
  updateMenuPeriod,
} from "@waitron/venue-service";
import { collectionPricing } from "../collection-pricing.js";
import { provisionBillVenue } from "./bill-venue.js";
import { offerProducts } from "./zone-offers.js";

export const at = (time: string) => new Date(`2026-10-05T${time}:00+02:00`);

/** A counter with an online Lunch menu, noon to 15:00 every day from 5 October 2026. */
export async function collectionLunch(db: Database) {
  const venue = await provisionBillVenue(db);
  return withTransaction(db, async (tx) => {
    const { zoneId, menuId } = await offerProducts(tx);
    const { departmentId } = await resolveZoneContext(tx, zoneId);
    const inPerson = await createMenu(tx, { name: "In person" });
    const [always] = await tx
      .select()
      .from(menuPeriods)
      .where(and(eq(menuPeriods.departmentId, departmentId), eq(menuPeriods.menuId, menuId)));
    await updateMenuPeriod(tx, always!.id, { menuId: inPerson.id, staffMenuIds: [] });
    const period = await saveMenuPeriod(tx, departmentId, {
      name: "Lunch",
      menuId: inPerson.id,
      onlineMenu: { menuId },
      staffMenuIds: [],
      lastOrders: [{ kind: "no_preparation", minutes: -15 }],
    });
    const wantedAt = at("14:55");
    await replaceMenuWeek(
      tx,
      departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        slots: [{ periodId: period.id, startsAt: "12:00", endsAt: "15:00" }],
      })),
      wantedAt,
      await readBusinessDayScheduleRevision(tx),
    );
    const read = (tx: Transaction, wanted: Date, current = at("08:00"), preparationMinutes = 11) =>
      collectionPricing(tx, zoneId, { wantedAt: wanted, preparationMinutes, now: false }, current);
    const guest = { name: "Sam", email: "sam@example.org", language: "en" };
    return { venue, departmentId, zoneId, menuId, period, read, at, wantedAt, guest };
  });
}

export async function addDeli(db: Database, lunch: Awaited<ReturnType<typeof collectionLunch>>) {
  return withTransaction(db, async (tx) => {
    const { id: departmentId } = await createDepartment(tx, { name: "Deli" });
    const zoneId = randomUUID();
    await seedDepartmentReceipt(tx, departmentId, { operationDescription: "Deli" });
    await tx
      .insert(floorZones)
      .values({ id: zoneId, departmentId, name: "Deli counter", orderStart: "counter" });
    const { id: periodId } = await saveMenuPeriod(tx, departmentId, {
      name: "Deli lunch",
      menuId: lunch.menuId,
      onlineMenu: { menuId: lunch.menuId },
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        slots: [{ periodId, startsAt: "12:00", endsAt: "15:00" }],
      })),
      new Date(),
      await readBusinessDayScheduleRevision(tx),
    );
    const { revision, doc } = await readSettings(tx, COLLECTION_SETTINGS);

    await saveSettings(tx, COLLECTION_SETTINGS, {
      personId: null,
      expectedRevision: revision,
      doc: {
        ...doc,
        [departmentId]: {
          enabled: true,
          intervalMinutes: 15,
          limit: 1,
          zoneId,
          preparationMinutes: 10,
        },
      },
    });
    return { departmentId, zoneId };
  });
}
