import { and, asc, desc, eq, exists, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  deviceNotDeleted,
  deviceProfiles,
  devices,
  drawerEntries,
  isReceiptPrinter,
  printers,
  type Transaction,
} from "@waitron/db";
import { profileAllows, resolveDevicePrinterIds } from "@waitron/layouts";
import { businessDayAt, businessDayBoundaryAt, type BusinessDayClock } from "@waitron/shared";

export async function assignedDrawers(tx: Transaction) {
  const tills = await tx
    .select({
      id: devices.id,
      formFactor: deviceProfiles.formFactor,
      capabilities: deviceProfiles.capabilities,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(devices.deviceProfileId, deviceProfiles.id))
    .where(and(eq(devices.active, true), deviceNotDeleted()));
  const assignments = await resolveDevicePrinterIds(
    tx,
    tills
      .filter((till) =>
        profileAllows({ ...till, capabilities: till.capabilities as string[] }, "open-cash-drawer"),
      )
      .map(({ id }) => id),
    "cash_drawer",
  );
  return new Set(assignments.values());
}

const drawer = and(
  isReceiptPrinter(),
  isNull(printers.deletedAt),
  eq(printers.hasCashDrawer, true),
);
const drawerFields = { id: printers.id, name: printers.name };
const byName = [asc(printers.name), asc(printers.id)];

export async function readRefundDrawers(tx: Transaction) {
  const drawers = await tx
    .select(drawerFields)
    .from(printers)
    .where(drawer)
    .orderBy(...byName);
  if (!drawers.length) return [];
  const assigned = await assignedDrawers(tx);
  return drawers.filter(({ id }) => assigned.has(id));
}

const finish = alias(drawerEntries, "last_finish");

export async function readDrawerCloseReminders(
  tx: Transaction,
  clock: BusinessDayClock,
  now: Date,
) {
  const due = businessDayBoundaryAt(clock, businessDayAt(clock, now));
  const lastFinish = tx
    .select({ sequence: finish.sequence })
    .from(finish)
    .where(and(eq(finish.printerId, printers.id), eq(finish.kind, "finish")))
    .orderBy(desc(finish.sequence))
    .limit(1);
  const outstanding = tx
    .select({ at: drawerEntries.recordedAt })
    .from(drawerEntries)
    .where(
      and(
        eq(drawerEntries.printerId, printers.id),
        gt(drawerEntries.sequence, sql<number>`coalesce((${lastFinish}), 0)`),
        lt(drawerEntries.recordedAt, due),
        inArray(drawerEntries.kind, [
          "cash_payment",
          "cash_refund",
          "cash_in",
          "cash_out",
          "count",
        ]),
      ),
    )
    .orderBy(asc(drawerEntries.sequence))
    .limit(1);
  const drawers = await tx
    .select({ ...drawerFields, started: sql<string>`(${outstanding})` })
    .from(printers)
    .where(and(drawer, exists(outstanding)))
    .orderBy(...byName);
  if (drawers.length === 0) return [];
  const assigned = await assignedDrawers(tx);
  return drawers.map(({ id, name, started }) => ({
    id,
    name,
    businessDay: businessDayAt(clock, new Date(started)),
    since: due,
    needsTill: !assigned.has(id),
  }));
}
