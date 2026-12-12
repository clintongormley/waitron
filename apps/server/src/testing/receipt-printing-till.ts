import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { onTestFinished } from "vitest";
import { deviceProfiles, devices, printers, withTransaction, type Database } from "@waitron/db";
import { createPrinter } from "@waitron/printing";

/** Gives the device a receipt printer of its own, with no cash drawer; the printer's id. */
export async function assignReceiptPrinter(db: Database, deviceId: string): Promise<string> {
  return withTransaction(db, async (tx) => {
    const printer = await createPrinter(tx, {
      name: `Receipts ${randomUUID()}`,
      transport: "cloud_poll",
      pollId: randomUUID(),
    });
    await tx.update(devices).set({ receiptPrinterId: printer.id }).where(eq(devices.id, deviceId));
    return printer.id;
  });
}

/** Runs `body` while the device can print receipts: on a printer of its own if it has none. */
export async function whileTheTillPrintsReceipts<T>(
  { db, deviceId }: { db: Database; deviceId: string },
  body: () => Promise<T>,
): Promise<T> {
  const [till] = await db
    .select({
      profileId: deviceProfiles.id,
      capabilities: deviceProfiles.capabilities,
      chosenId: devices.receiptPrinterId,
      printerId: printers.id,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .leftJoin(printers, and(eq(printers.id, devices.receiptPrinterId), isNull(printers.deletedAt)))
    .where(eq(devices.id, deviceId));
  const capabilities = till!.capabilities as string[];
  const set = (to: string[]) =>
    db
      .update(deviceProfiles)
      .set({ capabilities: to })
      .where(eq(deviceProfiles.id, till!.profileId));
  await set([...new Set([...capabilities, "print-receipt"])]);
  if (till!.printerId === null) await assignReceiptPrinter(db, deviceId);
  try {
    return await body();
  } finally {
    await set(capabilities);
    await db
      .update(devices)
      .set({ receiptPrinterId: till!.chosenId })
      .where(eq(devices.id, deviceId));
  }
}

/** Runs `body` while the till's profile may not print receipts, which its fixture otherwise allows. */
export async function whileTheTillPrintsNoReceipts<T>(
  { db, deviceId }: { db: Database; deviceId: string },
  body: () => Promise<T>,
): Promise<T> {
  const [till] = await db
    .select({ profileId: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.id, deviceId));
  const capabilities = till!.capabilities as string[];
  if (!capabilities.includes("print-receipt")) throw new Error("the till prints no receipts");
  const set = (to: string[]) =>
    db
      .update(deviceProfiles)
      .set({ capabilities: to })
      .where(eq(deviceProfiles.id, till!.profileId));
  await set(capabilities.filter((action) => action !== "print-receipt"));
  try {
    return await body();
  } finally {
    await set(capabilities);
  }
}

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
