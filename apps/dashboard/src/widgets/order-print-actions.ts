import type { OrderRowDto } from "../api/orders-api.js";

/** A full invoice is printed again through its own print action instead. */
export function mayReprint(row: OrderRowDto): boolean {
  return row.kind === "bill" && row.invoiceNumber !== null && row.invoiceType !== "F1";
}

/** As {@link mayReprint}, and for a sale with no order too, which only the order window prints. */
export function mayReprintInWindow(row: OrderRowDto): boolean {
  return row.kind === "sale" ? row.invoiceType !== "F1" : mayReprint(row);
}

/** The row carries no delivery status, so its menu cannot tell a copy; the dialog's heading does. */
export function mayPrintInvoice(row: OrderRowDto): boolean {
  return row.kind === "bill" && row.invoiceNumber !== null && row.invoiceType === "F1";
}
