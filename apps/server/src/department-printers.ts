import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  defineSettingsDocument,
  departments,
  isReceiptPrinter,
  printers,
  readSettings,
  receiptRollColumns,
  saveSettings,
  type Transaction,
} from "@waitron/db";
import { createLabelComparator, isUuid, type DeleteImpactItem } from "@waitron/shared";
import { named } from "./delete-impact.js";
import { readSaleLetterhead } from "./sale-letterhead.js";
import {
  readChosenPrinters,
  readVenuePrinters,
  requireChoosable,
  VENUE_PRINTERS,
  type VenueReceiptPrinter,
} from "./venue-printers.js";

export interface DepartmentPrinters {
  /** Each department's own receipt printer, by department id; one with no entry uses the venue's. */
  receiptPrinterIds: Record<string, string>;
}

/** Off the configuration transfer, as `VENUE_PRINTERS` is. */
export const DEPARTMENT_PRINTERS = defineSettingsDocument<DepartmentPrinters>({
  module: "department_printers",
  version: 1,
  transfers: false,
  defaults: () => ({ receiptPrinterIds: {} }),
  parse(value) {
    const ids = (value as Partial<DepartmentPrinters> | null)?.receiptPrinterIds as unknown;
    if (
      typeof ids !== "object" ||
      ids === null ||
      Array.isArray(ids) ||
      !Object.entries(ids).every(([key, id]) => isUuid(key) && typeof id === "string" && isUuid(id))
    )
      return { ok: false, field: "receiptPrinterIds" };
    return { ok: true, doc: { receiptPrinterIds: { ...ids } } };
  },
});

/** The department's own receipt printer, switched off included; the venue's when it has none or
 * its own is deleted. */
export async function readDepartmentReceiptPrinter(
  tx: Transaction,
  departmentId: string,
): Promise<VenueReceiptPrinter | undefined> {
  const { doc } = await readSettings(tx, DEPARTMENT_PRINTERS);
  const own = await readChosenPrinters(tx, {
    receiptPrinterId: doc.receiptPrinterIds[departmentId] ?? null,
    invoicePrinterId: null,
  });
  return own.receipt ?? (await readVenuePrinters(tx)).receipt;
}

/** {@link readDepartmentReceiptPrinter} of the department sale `saleId`'s receipt is headed with; the
 * venue's when it names none. */
export async function readSaleDepartmentPrinter(
  tx: Transaction,
  saleId: string,
): Promise<VenueReceiptPrinter | undefined> {
  const departmentId = (await readSaleLetterhead(tx, saleId))?.departmentId;
  return departmentId == null
    ? (await readVenuePrinters(tx)).receipt
    : readDepartmentReceiptPrinter(tx, departmentId);
}

/** The receipt printer of each department in use, as {@link readDepartmentReceiptPrinter} answers it;
 * a department with none is left out. */
export async function readDepartmentReceipts(
  tx: Transaction,
): Promise<{ departmentName: string; printerId: string }[]> {
  const { doc } = await readSettings(tx, DEPARTMENT_PRINTERS);
  const venueId = (await readVenuePrinters(tx)).receipt?.id;
  const chosen = await tx
    .select({ id: printers.id })
    .from(printers)
    .where(
      and(
        inArray(printers.id, Object.values(doc.receiptPrinterIds)),
        isReceiptPrinter(),
        isNull(printers.deletedAt),
      ),
    );
  const usable = new Set(chosen.map(({ id }) => id));
  const compare = createLabelComparator();
  const inUse = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.active, true));
  return inUse
    .sort((a, b) => compare(a.name, b.name))
    .flatMap(({ id, name }) => {
      const own = doc.receiptPrinterIds[id];
      const printerId = own !== undefined && usable.has(own) ? own : venueId;
      return printerId === undefined ? [] : [{ departmentName: name, printerId }];
    });
}

export interface ReceiptPrinterChoice {
  id: string;
  name: string;
  active: boolean;
  paperWidth: VenueReceiptPrinter["paperWidth"];
}

/** What the department's Receipts tab shows: its own choice, the printers to choose from and the
 * venue's receipt printer. */
export async function readDepartmentPrinterChoices(
  tx: Transaction,
  departmentId: string,
): Promise<{
  id: string | null;
  choices: ReceiptPrinterChoice[];
  venue: ReceiptPrinterChoice | null;
}> {
  const { doc } = await readSettings(tx, DEPARTMENT_PRINTERS);
  const venue = (await readSettings(tx, VENUE_PRINTERS)).doc.receiptPrinterId;
  const compare = createLabelComparator();
  const choices = (
    await tx
      .select({
        id: printers.id,
        name: printers.name,
        active: printers.active,
        paperWidth: receiptRollColumns.paperWidth,
      })
      .from(printers)
      .where(and(isReceiptPrinter(), isNull(printers.deletedAt)))
  ).sort((a, b) => compare(a.name, b.name) || a.id.localeCompare(b.id));
  return {
    id: doc.receiptPrinterIds[departmentId] ?? null,
    choices,
    venue: choices.find(({ id }) => id === venue) ?? null,
  };
}

/** Saves one department's choice, null for the venue's. A new choice must be a switched-on receipt
 * printer; an unchanged one may stay on a printer since switched off. */
export async function saveDepartmentReceiptPrinter(
  tx: Transaction,
  departmentId: string,
  id: string | null,
  personId: string | null,
): Promise<void> {
  const { doc, revision } = await readSettings(tx, DEPARTMENT_PRINTERS);
  const { [departmentId]: current = null, ...others } = doc.receiptPrinterIds;
  if (id === current) return;
  if (id !== null) await requireChoosable(tx, "receiptPrinterId", id);
  await saveSettings(tx, DEPARTMENT_PRINTERS, {
    doc: { receiptPrinterIds: id === null ? others : { ...others, [departmentId]: id } },
    expectedRevision: revision,
    personId,
  });
}

/** The departments choosing printer `id`, for its delete: the delete-impact item, and `clear`, which
 * clears them under the revision this read saw. */
export async function departmentChoicesNaming(
  tx: Transaction,
  id: string,
): Promise<{ removal: DeleteImpactItem; clear: () => Promise<void> }> {
  const { doc, revision } = await readSettings(tx, DEPARTMENT_PRINTERS);
  const entries = Object.entries(doc.receiptPrinterIds);
  const ids = entries.flatMap(([departmentId, printerId]) =>
    printerId === id ? [departmentId] : [],
  );
  const choosing = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(inArray(departments.id, ids));
  return {
    removal: named("department_printers", choosing),
    clear: async () => {
      if (ids.length === 0) return;
      const others = entries.filter(([, printerId]) => printerId !== id);
      await saveSettings(tx, DEPARTMENT_PRINTERS, {
        doc: { receiptPrinterIds: Object.fromEntries(others) },
        expectedRevision: revision,
        personId: null,
      });
    },
  };
}
