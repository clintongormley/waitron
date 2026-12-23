import "./errors.js";
import { and, eq } from "drizzle-orm";
import {
  isReceiptPrinter,
  printers,
  sales,
  type StagedInvoiceDelivery,
  type Transaction,
} from "@waitron/db";
import { deviceOrigin, type Origin } from "@waitron/shared";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import {
  enqueueOriginalReceipt,
  printerLookup,
  resolveInvoicePrinter,
  joinSaleDelivery,
  SALE_DELIVERY,
  type DevicePrinter,
  type InvoiceFallback,
  type PrinterLookup,
} from "./receipt-print.js";
import type { TillSaleResult } from "./till-sale.js";
import type { OriginConfig } from "./trading-context.js";

/** How a staged full invoice goes when a device issues it; `printer` is the receipt printer the
 * device chose or its own invoice printer when that is a receipt printer, else `receiptDeviceId`
 * names it when its receipt printer takes the invoice in place of a choice another device saved or
 * a chosen receipt printer that has gone. `unavailable` names a gone printer that was found. */
export type UsedInvoiceDelivery =
  | { medium: "receipt"; printer?: DevicePrinter; receiptDeviceId?: string; unavailable?: string }
  | { medium: "a4"; pagePrinterId: string; personId?: string }
  | { medium: "email"; recipient: string; personId: string };

/**
 * The saved choice when `deviceId` saved it (a gone chosen receipt printer handled as
 * {@link chosenReceiptPrinter} says), or when it names email; otherwise `deviceId`'s
 * own switched-on invoice printer, an A4 one taking the A4 original, or receipt paper on its
 * receipt printer when it has none. A sale no device issued keeps the saved choice.
 */
export async function usedInvoiceDelivery(
  tx: Transaction,
  saved: StagedInvoiceDelivery,
  deviceId: string | null,
): Promise<UsedInvoiceDelivery> {
  if (deviceId === null) return saved;
  if (!savedElsewhere(saved, deviceId)) return chosenReceiptPrinter(tx, saved, deviceId);
  const origin = deviceOrigin(deviceId);
  const own = await resolveInvoicePrinter(tx, origin);
  if (own === undefined) return { medium: "receipt", receiptDeviceId: deviceId };
  if (own.kind === "receipt")
    return { medium: "receipt", printer: await printerLookup(tx, origin)("invoice") };
  return {
    medium: "a4",
    pagePrinterId: own.id,
    ...(saved.medium === "a4" && { personId: saved.personId }),
  };
}

/** `saved`, with a chosen receipt printer that is switched on, not deleted and still in
 * `deviceId`'s list as the printer; otherwise `receiptDeviceId` naming `deviceId`
 * ({@link usedReceiptLookup}), with the chosen printer's name as `unavailable` when its row exists. */
async function chosenReceiptPrinter(
  tx: Transaction,
  saved: StagedInvoiceDelivery,
  deviceId: string,
): Promise<UsedInvoiceDelivery> {
  if (saved.medium !== "receipt" || saved.printerId === undefined) return saved;
  const id = saved.printerId;
  const [printer] = await tx
    .select({
      name: printers.name,
      active: printers.active,
      deletedAt: printers.deletedAt,
      hasCashDrawer: printers.hasCashDrawer,
      paperWidth: printers.paperWidth,
      resolution: printers.resolution,
    })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, id)));
  if (printer === undefined) return { medium: "receipt", receiptDeviceId: deviceId };
  const listed = (await readInvoicePrinterChoices(tx, deviceOrigin(deviceId))).some(
    (choice) => choice.id === id && choice.kind === "receipt",
  );
  if (!printer.active || printer.deletedAt !== null || !listed)
    return { medium: "receipt", receiptDeviceId: deviceId, unavailable: printer.name };
  return {
    medium: "receipt",
    printer: {
      id,
      hasCashDrawer: printer.hasCashDrawer,
      // printers_kind_fields_ck gives a receipt printer both.
      paperWidth: printer.paperWidth!,
      resolution: printer.resolution!,
      opensDrawer: false,
    },
  };
}

/** The names to show when `used` stands in for a gone receipt printer with printer `printerId`. */
export async function invoiceFallback(
  tx: Transaction,
  used: UsedInvoiceDelivery | null,
  printerId: string,
): Promise<InvoiceFallback | undefined> {
  if (used?.medium !== "receipt" || used.unavailable === undefined) return undefined;
  const [printer] = await tx
    .select({ name: printers.name })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, printerId)));
  return { chosen: used.unavailable, printer: printer!.name };
}

/** Whether a sale `deviceId` issues takes its own invoice printer rather than `saved`. */
export function savedElsewhere(saved: StagedInvoiceDelivery, deviceId: string): boolean {
  return saved.medium !== "email" && saved.deviceId !== deviceId;
}

/** Sale `saleId`'s staged full invoice as the sale's device issues it, or with `asSaved` as the
 * device that saved the choice would, an advance's being its payment's; null for a simplified invoice
 * or no saved choice. */
export async function usedSaleInvoiceDelivery(
  tx: Transaction,
  saleId: string,
  { asSaved = false }: { asSaved?: boolean } = {},
): Promise<{ used: UsedInvoiceDelivery; operatorId: string | null } | null> {
  const [sale] = await joinSaleDelivery(
    tx
      .select({
        recipient: sales.counterpartyTaxId,
        operatorId: sales.operatorId,
        deviceId: sales.deviceId,
        delivery: SALE_DELIVERY,
      })
      .from(sales)
      .$dynamic(),
  ).where(eq(sales.id, saleId));
  if (sale?.recipient == null || sale.delivery === null) return null;
  const { delivery } = sale;
  const deviceId =
    asSaved && delivery.medium !== "email" ? (delivery.deviceId ?? null) : sale.deviceId;
  return {
    used: await usedInvoiceDelivery(tx, delivery, deviceId),
    operatorId: sale.operatorId,
  };
}

/** The receipt path's printer lookup, answering `printer` for the receipt printer; with
 * `whileSwitchedOff`, a job is queued on it while it is switched off. */
export function receiptPrinterLookup(
  tx: Transaction,
  cfg: { origin: Origin },
  printer: DevicePrinter,
  { whileSwitchedOff = false }: { whileSwitchedOff?: boolean } = {},
) {
  const fallback = printerLookup(tx, cfg.origin);
  return Object.assign(
    async (role: Parameters<PrinterLookup>[0], includeSwitchedOff?: boolean) =>
      role === "receipt" ? printer : fallback(role, includeSwitchedOff),
    { whileSwitchedOff },
  ) satisfies PrinterLookup;
}

/** `printers`, unless `used` names the printer for receipt paper, or, when another device asks,
 * puts it on the issuing device's receipt printer, else this device's. Only the receipt role is
 * redirected; the issuing device's receipt printer is looked up with `printers`'s
 * `whileSwitchedOff`. */
export function usedReceiptLookup(
  tx: Transaction,
  cfg: { origin: Origin },
  used: UsedInvoiceDelivery | null | undefined,
  printers: PrinterLookup,
): PrinterLookup {
  if (used?.medium !== "receipt") return printers;
  if (used.printer !== undefined) return receiptPrinterLookup(tx, cfg, used.printer);
  if (used.receiptDeviceId === undefined || used.receiptDeviceId === cfg.origin.deviceId)
    return printers;
  const whileSwitchedOff = printers.whileSwitchedOff === true;
  const issuing = printerLookup(tx, deviceOrigin(used.receiptDeviceId), { whileSwitchedOff });
  return Object.assign(
    async (role: Parameters<PrinterLookup>[0], includeSwitchedOff?: boolean) =>
      (role === "receipt" ? await issuing(role, includeSwitchedOff) : undefined) ??
      printers(role, includeSwitchedOff),
    { whileSwitchedOff },
  ) satisfies PrinterLookup;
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

/** Queues sale `saleId`'s original receipt, on a switched-off printer too; says whether it queued
 * one. */
export async function queueOriginal(
  tx: Transaction,
  cfg: OriginConfig,
  ticket: TillSaleResult,
  saleId: string,
  personId: string | null,
): Promise<boolean> {
  const own = printerLookup(tx, cfg.origin, { whileSwitchedOff: true });
  const printers = await saleReceiptLookup(tx, cfg, saleId, own);
  const made = await enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId, printers });
  return typeof made === "object";
}
