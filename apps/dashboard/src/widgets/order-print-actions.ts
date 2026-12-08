import type { OrderRowDto } from "../api/orders-api.js";

/** A full invoice is printed again through its own print action instead. */
export function mayReprint(row: OrderRowDto): boolean {
  return row.kind === "bill" && row.invoiceNumber !== null && row.invoiceType !== "F1";
}

/** The row carries no delivery status, so its menu cannot tell a copy; the dialog's heading does. */
export function mayPrintInvoice(row: OrderRowDto): boolean {
  return row.kind === "bill" && row.invoiceNumber !== null && row.invoiceType === "F1";
}
