import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { onTestFinished } from "vitest";
import { deviceProfiles, devices, withTransaction, type Database } from "@waitron/db";
import { createPrinter } from "@waitron/printing";

/**
 * Gives `venue`'s till a new receipt printer and adds `print-receipt` to its profile until the
 * case ends; the printer.
 */
export async function letTheTillPrintReceipts(venue: { db: Database; deviceId: string }) {
  const printer = await withTransaction(venue.db, (tx) =>
    createPrinter(tx, { name: "Receipts", transport: "cloud_poll", pollId: randomUUID() }),
  );
  const [till] = await venue.db
    .select({
      profileId: deviceProfiles.id,
      capabilities: deviceProfiles.capabilities,
      receiptPrinterId: devices.receiptPrinterId,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.id, venue.deviceId));
  if (till === undefined) throw new Error(`no device ${venue.deviceId} with a profile`);
  const capabilities = till.capabilities as string[];
  const set = async (to: string[], receiptPrinterId: string | null) => {
    await venue.db
      .update(deviceProfiles)
      .set({ capabilities: to })
      .where(eq(deviceProfiles.id, till.profileId));
    await venue.db.update(devices).set({ receiptPrinterId }).where(eq(devices.id, venue.deviceId));
  };
  onTestFinished(() => set(capabilities, till.receiptPrinterId));
  await set([...capabilities, "print-receipt"], printer.id);
  return printer;
}

/** Gives `venue`'s second till a receipt printer of its own until the case ends; the printer. It
 * shares the first till's profile, which {@link letTheTillPrintReceipts} lets print receipts. */
export async function giveTheSecondTillAPrinter(venue: { db: Database; device2Id: string }) {
  const printer = await withTransaction(venue.db, (tx) =>
    createPrinter(tx, { name: "Terrace receipts", transport: "cloud_poll", pollId: randomUUID() }),
  );
  const [{ receiptPrinterId }] = (await venue.db
    .select({ receiptPrinterId: devices.receiptPrinterId })
    .from(devices)
    .where(eq(devices.id, venue.device2Id))) as [{ receiptPrinterId: string | null }];
  onTestFinished(async () => {
    await venue.db.update(devices).set({ receiptPrinterId }).where(eq(devices.id, venue.device2Id));
  });
  await venue.db
    .update(devices)
    .set({ receiptPrinterId: printer.id })
    .where(eq(devices.id, venue.device2Id));
  return printer;
}
