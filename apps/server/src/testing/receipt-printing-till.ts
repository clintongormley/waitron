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

type Till = { db: Database; deviceId: string };

/** The device's receipt printing as it stands, and how to change it and put it back. */
async function receiptPrinting({ db, deviceId }: Till) {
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
  if (till === undefined) throw new Error(`no device ${deviceId} with a profile`);
  const { profileId, chosenId, printerId } = till;
  const capabilities = till.capabilities as string[];
  const others = capabilities.filter((action) => action !== "print-receipt");
  const setCapabilities = (to: string[]) =>
    db.update(deviceProfiles).set({ capabilities: to }).where(eq(deviceProfiles.id, profileId));
  return {
    allowed: others.length < capabilities.length,
    hasPrinter: printerId !== null,
    allow: () => setCapabilities([...others, "print-receipt"]),
    forbid: () => setCapabilities(others),
    restoreRight: () => setCapabilities(capabilities),
    restorePrinter: () =>
      db.update(devices).set({ receiptPrinterId: chosenId }).where(eq(devices.id, deviceId)),
  };
}

/** Runs `body` while the device can print receipts: on a printer of its own if it has none. */
export async function whileTheTillPrintsReceipts<T>(
  { db, deviceId }: Till,
  body: () => Promise<T>,
): Promise<T> {
  const till = await receiptPrinting({ db, deviceId });
  await till.allow();
  if (!till.hasPrinter) await assignReceiptPrinter(db, deviceId);
  try {
    return await body();
  } finally {
    await till.restoreRight();
    await till.restorePrinter();
  }
}

/** Runs `body` while the till's profile may not print receipts, which its fixture otherwise allows. */
export async function whileTheTillPrintsNoReceipts<T>(
  { db, deviceId }: Till,
  body: () => Promise<T>,
): Promise<T> {
  const till = await receiptPrinting({ db, deviceId });
  if (!till.allowed) throw new Error("the till prints no receipts");
  await till.forbid();
  try {
    return await body();
  } finally {
    await till.restoreRight();
  }
}

/**
 * Gives `venue`'s till a new receipt printer and lets its profile print receipts until the case
 * ends; the printer's id.
 */
export async function letTheTillPrintReceipts({ db, deviceId }: Till): Promise<{ id: string }> {
  const till = await receiptPrinting({ db, deviceId });
  onTestFinished(async () => {
    await till.restoreRight();
    await till.restorePrinter();
  });
  await till.allow();
  return { id: await assignReceiptPrinter(db, deviceId) };
}
