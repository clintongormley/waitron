import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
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

/** Gives `venue`'s second till a receipt printer of its own until the case ends; the printer. Its
 * profile is left as it is. */
export async function giveTheSecondTillAPrinter(venue: { db: Database; device2Id: string }) {
  const printer = await withTransaction(venue.db, (tx) =>
    createPrinter(tx, { name: "Terrace receipts", transport: "cloud_poll", pollId: randomUUID() }),
  );
  const [till] = await venue.db
    .select({ receiptPrinterId: devices.receiptPrinterId })
    .from(devices)
    .where(eq(devices.id, venue.device2Id));
  if (till === undefined) throw new Error(`no device ${venue.device2Id}`);
  const { receiptPrinterId } = till;
  onTestFinished(async () => {
    await venue.db.update(devices).set({ receiptPrinterId }).where(eq(devices.id, venue.device2Id));
  });
  await venue.db
    .update(devices)
    .set({ receiptPrinterId: printer.id })
    .where(eq(devices.id, venue.device2Id));
  return printer;
}

/** Leaves `venue`'s till with no receipt printer until the case ends. */
export async function takeTheTillsPrinter(venue: { db: Database; deviceId: string }) {
  const till = eq(devices.id, venue.deviceId);
  const [was] = await venue.db
    .select({ receiptPrinterId: devices.receiptPrinterId })
    .from(devices)
    .where(till);
  if (was === undefined) throw new Error(`no device ${venue.deviceId}`);
  onTestFinished(async () => {
    await venue.db.update(devices).set(was).where(till);
  });
  await venue.db.update(devices).set({ receiptPrinterId: null }).where(till);
}

/** Makes the box refuse to write any print of a sale until the case ends, or until the case drops
 * the trigger `refuse_document` itself. */
export function refuseSalePrints(venue: { db: Database }) {
  venue.db.run(sql`create trigger refuse_document before insert on print_jobs
    when new.sale_id is not null begin select raise(abort, 'refused'); end`);
  onTestFinished(() => {
    venue.db.run(sql`drop trigger if exists refuse_document`);
  });
}

/** Makes the box refuse to queue any email of a correction until the case ends: at its delivery
 * row or, `after` that row is written, at its outgoing mail. */
export function refuseCorrectionEmails(venue: { db: Database }, at: "delivery" | "after") {
  venue.db.run(
    at === "delivery"
      ? sql`create trigger refuse_correction_email before insert on invoice_deliveries
          when new.medium = 'email' and exists (select 1 from sales
            where id = new.sale_id and corrects_sale_id is not null)
          begin select raise(abort, 'refused'); end`
      : sql`create trigger refuse_correction_email before insert on outgoing_mail
          when exists (select 1 from invoice_deliveries d join sales s on s.id = d.sale_id
            where d.id = new.subject_id and s.corrects_sale_id is not null)
          begin select raise(abort, 'refused'); end`,
  );
  onTestFinished(() => {
    venue.db.run(sql`drop trigger refuse_correction_email`);
  });
}

/** Deletes `saleId`'s prints and deliveries, as if it had never been sent. */
export function forgetPrints(venue: { db: Database }, saleId: string) {
  venue.db.run(sql`delete from invoice_deliveries where sale_id = ${saleId}`);
  venue.db.run(sql`delete from print_jobs where sale_id = ${saleId}`);
}

/** How the box sent `saleId`: its delivery attempts, and the printers its prints wait on. */
export function sentHow(venue: { db: Database }, saleId: string) {
  return {
    deliveries: venue.db.all(
      sql`select medium, recipient, printer_id as printerId, status from invoice_deliveries
        where sale_id = ${saleId} order by generation`,
    ),
    prints: venue.db
      .all<{ printerId: string }>(
        sql`select printer_id as printerId from print_jobs where sale_id = ${saleId}`,
      )
      .map(({ printerId }) => printerId),
  };
}
