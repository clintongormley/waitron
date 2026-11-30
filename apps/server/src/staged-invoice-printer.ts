import "./errors.js";
import { eq } from "drizzle-orm";
import { sales, workingOrders, type StagedInvoiceDelivery, type Transaction } from "@waitron/db";
import { deviceOrigin, type Origin } from "@waitron/shared";
import {
  printerLookup,
  resolveInvoicePrinter,
  type DevicePrinter,
  type PrinterLookup,
} from "./receipt-print.js";

/** How a staged full invoice goes when a device issues it; `printer` is that device's own
 * invoice printer when it is a receipt printer. */
export type UsedInvoiceDelivery =
  | { medium: "receipt"; printer?: DevicePrinter }
  | { medium: "a4"; pagePrinterId: string; personId?: string }
  | { medium: "email"; recipient: string; personId: string };

/**
 * The saved choice when `deviceId` saved it, or names email; otherwise `deviceId`'s own switched-on
 * invoice printer, an A4 one taking the A4 original, or receipt paper on its receipt printer when
 * it has none. A sale no device issued keeps the saved choice.
 */
export async function usedInvoiceDelivery(
  tx: Transaction,
  saved: StagedInvoiceDelivery,
  deviceId: string | null,
): Promise<UsedInvoiceDelivery> {
  if (saved.medium === "email" || deviceId === null || saved.deviceId === deviceId) return saved;
  const origin = deviceOrigin(deviceId);
  const own = await resolveInvoicePrinter(tx, origin);
  if (own === undefined) return { medium: "receipt" };
  if (own.kind === "receipt")
    return { medium: "receipt", printer: await printerLookup(tx, origin)("invoice") };
  return {
    medium: "a4",
    pagePrinterId: own.id,
    ...(saved.medium === "a4" && { personId: saved.personId }),
  };
}

/** Sale `saleId`'s staged full invoice as the sale's device issues it; null for a simplified
 * invoice or no saved choice. */
export async function usedSaleInvoiceDelivery(
  tx: Transaction,
  saleId: string,
): Promise<{ used: UsedInvoiceDelivery; operatorId: string | null } | null> {
  const [sale] = await tx
    .select({
      recipient: sales.counterpartyTaxId,
      operatorId: sales.operatorId,
      deviceId: sales.deviceId,
      delivery: workingOrders.invoiceDelivery,
    })
    .from(sales)
    .leftJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .where(eq(sales.id, saleId));
  if (sale?.recipient == null || sale.delivery == null) return null;
  return {
    used: await usedInvoiceDelivery(tx, sale.delivery, sale.deviceId),
    operatorId: sale.operatorId,
  };
}

/** The receipt path's printer lookup, answering `printer` for the receipt printer. */
export function receiptPrinterLookup(
  tx: Transaction,
  cfg: { origin: Origin },
  printer: DevicePrinter,
) {
  const fallback = printerLookup(tx, cfg.origin);
  return Object.assign(
    async (role: Parameters<PrinterLookup>[0], includeSwitchedOff?: boolean) =>
      role === "receipt" ? printer : fallback(role, includeSwitchedOff),
    { whileSwitchedOff: false },
  ) satisfies PrinterLookup;
}

/** `printers`, unless `used` puts receipt paper on the issuing device's own invoice printer. */
export function usedReceiptLookup(
  tx: Transaction,
  cfg: { origin: Origin },
  used: UsedInvoiceDelivery | null | undefined,
  printers: PrinterLookup,
): PrinterLookup {
  return used?.medium === "receipt" && used.printer !== undefined
    ? receiptPrinterLookup(tx, cfg, used.printer)
    : printers;
}

/** {@link usedReceiptLookup} for sale `saleId`'s original. */
export async function saleReceiptLookup(
  tx: Transaction,
  cfg: { origin: Origin },
  saleId: string,
  printers: PrinterLookup,
): Promise<PrinterLookup> {
  return usedReceiptLookup(tx, cfg, (await usedSaleInvoiceDelivery(tx, saleId))?.used, printers);
}
