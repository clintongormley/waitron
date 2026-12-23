import { and, eq, inArray, isNull, or } from "drizzle-orm";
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

export type VenueReceiptPrinter = DevicePrinter & { name: string };

/** The venue's two printers, each switched off included and absent when unset or deleted. A
 * function given none was not reached by No-show, Cancel or Refund…, and prints nothing on them. */
export interface VenuePrinterSet {
  receipt?: VenueReceiptPrinter;
  invoice?: InvoicePrinter;
}

/** The venue's receipt printer and invoice printer, from one read of the choices. */
export async function readVenuePrinters(tx: Transaction): Promise<VenuePrinterSet> {
  return readChosenPrinters(tx, (await readSettings(tx, VENUE_PRINTERS)).doc);
}

/** The printers `doc` names, as `readVenuePrinters` answers them. */
export async function readChosenPrinters(
  tx: Transaction,
  doc: VenuePrinters,
): Promise<VenuePrinterSet> {
  const ids = FIELDS.flatMap((field) => doc[field] ?? []);
  if (ids.length === 0) return {};
  const rows = await tx
    .select({
      kind: printers.kind,
      id: printers.id,
      name: printers.name,
      hasCashDrawer: printers.hasCashDrawer,
      // Null on an A4 printer; read only for a receipt printer.
      ...receiptRollColumns,
    })
    .from(printers)
    .where(and(inArray(printers.id, ids), notDeleted()));
  const receipt = rows.find((row) => row.id === doc.receiptPrinterId && row.kind === "receipt");
  const invoice = rows.find((row) => row.id === doc.invoicePrinterId);
  return {
    // No device's profile stands behind a venue print, so it never opens a drawer.
    ...(receipt && {
      receipt: {
        id: receipt.id,
        name: receipt.name,
        hasCashDrawer: receipt.hasCashDrawer,
        paperWidth: receipt.paperWidth,
        resolution: receipt.resolution,
        opensDrawer: false,
      },
    }),
    ...(invoice && { invoice: { kind: invoice.kind, id: invoice.id, name: invoice.name } }),
  };
}

/** Refuses a new choice that is deleted, switched off or of a kind that does not fit `field`. */
export async function requireChoosable(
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

/**
 * The venue choices naming printer `id`, for its delete: the delete-impact item, if any, and
 * `clear`, which clears them under the revision this read saw.
 */
export async function venueChoicesNaming(
  tx: Transaction,
  id: string,
): Promise<{ removals: DeleteImpactItem[]; clear: () => Promise<void> }> {
  const { doc, revision } = await readSettings(tx, VENUE_PRINTERS);
  if (!FIELDS.some((field) => doc[field] === id)) return { removals: [], clear: async () => {} };
  return {
    removals: [{ key: "venue_printers", count: 1, targets: [] }],
    clear: async () => {
      await saveSettings(tx, VENUE_PRINTERS, {
        doc: {
          receiptPrinterId: doc.receiptPrinterId === id ? null : doc.receiptPrinterId,
          invoicePrinterId: doc.invoicePrinterId === id ? null : doc.invoicePrinterId,
        },
        expectedRevision: revision,
        personId: null,
      });
    },
  };
}
