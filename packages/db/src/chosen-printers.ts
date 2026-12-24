import { isUuid } from "@waitron/shared";
import { defineSettingsDocument } from "./settings.js";

export interface VenuePrinters {
  receiptPrinterId: string | null;
  invoicePrinterId: string | null;
}

export const VENUE_PRINTER_FIELDS = ["receiptPrinterId", "invoicePrinterId"] as const;

export const VENUE_PRINTERS = defineSettingsDocument<VenuePrinters>({
  module: "venue_printers",
  version: 1,
  transfers: true,
  defaults: () => ({ receiptPrinterId: null, invoicePrinterId: null }),
  parse(value) {
    const doc = value as Partial<Record<(typeof VENUE_PRINTER_FIELDS)[number], unknown>> | null;
    for (const field of VENUE_PRINTER_FIELDS) {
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
  clearMissing(doc, held) {
    const kept = (id: string | null) => (id !== null && held("printers", id) ? id : null);
    return {
      receiptPrinterId: kept(doc.receiptPrinterId),
      invoicePrinterId: kept(doc.invoicePrinterId),
    };
  },
});

export interface DepartmentPrinters {
  /** Each department's own receipt printer, by department id; one with no entry uses the venue's. */
  receiptPrinterIds: Record<string, string>;
}

export const DEPARTMENT_PRINTERS = defineSettingsDocument<DepartmentPrinters>({
  module: "department_printers",
  version: 1,
  transfers: true,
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
  clearMissing: (doc, held) => ({
    receiptPrinterIds: Object.fromEntries(
      Object.entries(doc.receiptPrinterIds).filter(
        ([departmentId, id]) => held("departments", departmentId) && held("printers", id),
      ),
    ),
  }),
});
