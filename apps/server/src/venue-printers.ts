import { and, eq, isNull, or } from "drizzle-orm";
import {
  defineSettingsDocument,
  isA4Printer,
  isReceiptPrinter,
  printers,
  readSettings,
  receiptRollColumns,
  saveSettings,
  type SettingsChange,
  type SettingsRead,
  type Transaction,
} from "@waitron/db";
import { AppError, isUuid, type DeleteImpactItem } from "@waitron/shared";
import type { DevicePrinter, InvoicePrinter } from "./receipt-print.js";
import "./errors.js";

export interface VenuePrinters {
  receiptPrinterId: string | null;
  invoicePrinterId: string | null;
}

const FIELDS = ["receiptPrinterId", "invoicePrinterId"] as const;

/** Off the configuration transfer: a transfer gives printers new ids, and settings move unrewritten. */
export const VENUE_PRINTERS = defineSettingsDocument<VenuePrinters>({
  module: "venue_printers",
  version: 1,
  transfers: false,
  defaults: () => ({ receiptPrinterId: null, invoicePrinterId: null }),
  parse(value) {
    const doc = value as Partial<Record<(typeof FIELDS)[number], unknown>> | null;
    for (const field of FIELDS) {
      const id = doc?.[field];
      if (id !== null && !(typeof id === "string" && isUuid(id))) return { ok: false, field };
    }
    return {
      ok: true,
      doc: {
        receiptPrinterId: doc!.receiptPrinterId as string | null,
        invoicePrinterId: doc!.invoicePrinterId as string | null,
      },
    };
  },
});

// A receipt printer's delete sets `deleted_at`; an A4 printer's (`deletePagePrinter`) only switches it
// off.
const notDeleted = () =>
  or(
    and(isReceiptPrinter(), isNull(printers.deletedAt)),
    and(isA4Printer(), eq(printers.active, true)),
  );

/** The venue's receipt printer, switched off included; none when unset or deleted. */
export async function venueReceiptPrinter(
  tx: Transaction,
): Promise<(DevicePrinter & { name: string }) | undefined> {
  const { receiptPrinterId } = (await readSettings(tx, VENUE_PRINTERS)).doc;
  if (receiptPrinterId === null) return undefined;
  const [row] = await tx
    .select({
      id: printers.id,
      name: printers.name,
      hasCashDrawer: printers.hasCashDrawer,
      ...receiptRollColumns,
    })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, receiptPrinterId), isNull(printers.deletedAt)));
  // No device's profile stands behind a venue print, so it never opens a drawer.
  return row === undefined ? undefined : { ...row, opensDrawer: false };
}

/** The venue's invoice printer, a receipt or A4 printer, switched off included; none when unset or
 * deleted. */
export async function venueInvoicePrinter(tx: Transaction): Promise<InvoicePrinter | undefined> {
  const { invoicePrinterId } = (await readSettings(tx, VENUE_PRINTERS)).doc;
  if (invoicePrinterId === null) return undefined;
  const [row] = await tx
    .select({ kind: printers.kind, id: printers.id, name: printers.name })
    .from(printers)
    .where(and(eq(printers.id, invoicePrinterId), notDeleted()));
  return row;
}

async function requireChoosable(
  tx: Transaction,
  field: (typeof FIELDS)[number],
  id: string,
): Promise<void> {
  const [row] = await tx
    .select({ kind: printers.kind, active: printers.active })
    .from(printers)
    .where(and(eq(printers.id, id), notDeleted()));
  if (row === undefined) throw new AppError("printer.not_found", { id });
  if (!row.active || (field === "receiptPrinterId" && row.kind !== "receipt"))
    throw new AppError("management.request_invalid", { field });
}

/**
 * Saves the venue's choices. A new choice must be a switched-on printer of a kind that fits; a
 * choice left as it was may stay on a printer since switched off, as a device's may.
 */
export async function saveVenuePrinters(
  tx: Transaction,
  change: SettingsChange<VenuePrinters>,
): Promise<SettingsRead<VenuePrinters>> {
  const { doc: current, revision } = await readSettings(tx, VENUE_PRINTERS);
  // A stale revision is refused by saveSettings as out of date before any printer is judged.
  if (change.expectedRevision === revision)
    for (const field of FIELDS) {
      const id = change.doc[field];
      if (id !== null && id !== current[field]) await requireChoosable(tx, field, id);
    }
  return saveSettings(tx, VENUE_PRINTERS, change);
}

/** The delete-impact item for the venue choices naming printer `id`, if any do. */
export async function venuePrinterRemovals(
  tx: Transaction,
  id: string,
): Promise<DeleteImpactItem[]> {
  const { doc } = await readSettings(tx, VENUE_PRINTERS);
  return FIELDS.some((field) => doc[field] === id)
    ? [{ key: "venue_printers", count: 1, targets: [] }]
    : [];
}

/** Clears every venue choice naming printer `id`, for a printer delete. */
export async function clearVenuePrinter(tx: Transaction, id: string): Promise<void> {
  const { doc, revision } = await readSettings(tx, VENUE_PRINTERS);
  if (!FIELDS.some((field) => doc[field] === id)) return;
  await saveSettings(tx, VENUE_PRINTERS, {
    doc: {
      receiptPrinterId: doc.receiptPrinterId === id ? null : doc.receiptPrinterId,
      invoicePrinterId: doc.invoicePrinterId === id ? null : doc.invoicePrinterId,
    },
    expectedRevision: revision,
    personId: null,
  });
}
