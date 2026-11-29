import "./errors.js";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { correctionTargetFor, formatInvoiceNumber } from "@waitron/core";
import {
  devices,
  invoiceCorrections,
  invoiceDeliveries,
  invoiceSeries,
  isA4Printer,
  isReceiptPrinter,
  printers,
  sales,
  type InvoiceCorrectionDelivery,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  isUuid,
  isValidEmail,
  saleId as brandSaleId,
  type DocumentOffers,
} from "@waitron/shared";
import type { DeviceBinding } from "./device-session.js";
import { readOfferedPrinters } from "./document-printer-offers.js";
import { recordUnsentInvoiceDelivery, reserveInvoiceDelivery } from "./invoice-delivery.js";
import {
  readInvoiceDeliveries,
  readOriginalWay,
  readOriginalWays,
  type InvoiceDeliveryAttempt,
  type OriginalWay,
} from "./invoice-delivery-status.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { optionalDocument, reportOptionalDocumentFailure } from "./optional-document.js";
import {
  deviceMayPrintReceipts,
  enqueueOriginalReceipt,
  printerLookup,
  resolveInvoicePrinter,
  type DevicePrinter,
  resolveReceiptPrinter,
  type PrinterLookup,
} from "./receipt-print.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { DeviceRequestConfig } from "./trading-context.js";

const correctiveRequestKey = (correctionId: string) => `corrective:${correctionId}`;

/**
 * The way the newest earlier corrective full invoice of the correction target `targetId` that has
 * a way went, or was meant to go; with `before`, among those filed before that corrective only.
 * Walking them newest first, a corrective's way is how it went under a request other than its
 * filing's own (whose attempt, when it sends nothing, names no way), else the way its correction
 * stored; one with neither is passed over. Null when none has a way.
 */
async function readPreviousCorrectiveWay(
  tx: Transaction,
  targetId: string,
  before?: string,
): Promise<OriginalWay | null> {
  const filed = await tx
    .select({
      saleId: sales.id,
      correctionId: invoiceCorrections.id,
      stored: invoiceCorrections.delivery,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(invoiceCorrections, eq(invoiceCorrections.correctiveSaleId, sales.id))
    .where(
      and(
        eq(sales.correctsSaleId, targetId),
        eq(sales.replacesOriginal, false),
        eq(invoiceSeries.purpose, "full_corrective"),
      ),
    )
    // Filing order, which neither the box's clock nor a change of invoice series reorders.
    .orderBy(desc(sql`${sales}.rowid`));
  const correctives = filed.slice(filed.findIndex(({ saleId }) => saleId === before) + 1);
  if (correctives.length === 0) return null;
  const went = await readOriginalWays(
    tx,
    correctives.map((corrective) => corrective.saleId),
    new Set(
      correctives.flatMap(({ correctionId }) =>
        correctionId === null ? [] : [correctiveRequestKey(correctionId)],
      ),
    ),
  );
  const readKinds = async () =>
    new Map(
      (
        await tx
          .select({ id: printers.id, kind: printers.kind })
          .from(printers)
          .where(
            and(
              or(isReceiptPrinter(), isA4Printer()),
              inArray(
                printers.id,
                correctives.flatMap(({ stored }) =>
                  stored?.medium === "print" ? [stored.printerId] : [],
                ),
              ),
            ),
          )
      ).map((printer) => [printer.id, printer.kind]),
    );
  let kinds: Awaited<ReturnType<typeof readKinds>> | undefined;
  for (const { saleId, stored } of correctives) {
    const sent = went.get(saleId);
    if (sent != null) return sent;
    if (stored?.medium === "email")
      return { medium: "email", recipient: stored.recipient, printerId: null };
    if (stored?.medium !== "print") continue;
    kinds ??= await readKinds();
    const kind = kinds.get(stored.printerId);
    if (kind !== undefined) return { medium: kind, recipient: null, printerId: stored.printerId };
  }
  return null;
}

/** How the invoice `targetId` went (for a replacement that never went out, how the invoice it
 * replaced went), and the customer it names; instead, when one has a way, the way of the
 * corrective full invoices filed against it ({@link readPreviousCorrectiveWay}), with `previous`
 * set to `true`, or to a corrective's sale id for those filed before that one. */
async function readWayOf(
  tx: Transaction,
  targetId: string,
  previous: true | string,
): Promise<{ way: OriginalWay | null; customerName: string | null }> {
  const [target] = await tx
    .select({
      corrects: sales.correctsSaleId,
      replaces: sales.replacesOriginal,
      customerName: sales.counterpartyLegalName,
    })
    .from(sales)
    .where(eq(sales.id, targetId));
  // A replacement is never itself replaced (packages/core/src/record-replacement.ts), so one
  // step back reaches the invoice it replaced.
  const way =
    (await readPreviousCorrectiveWay(tx, targetId, previous === true ? undefined : previous)) ??
    (await readOriginalWay(tx, targetId)) ??
    (target!.replaces ? await readOriginalWay(tx, target!.corrects!) : null);
  return { way, customerName: target!.customerName };
}

/** The previous way the give-back form's default for the corrective `correctiveSaleId` was worked
 * out from: that of the correctives of the same invoice filed before it, else the invoice's own
 * ({@link readWayOf}). */
async function readWayBefore(
  tx: Transaction,
  correctiveSaleId: string,
): Promise<OriginalWay | null> {
  const [corrective] = await tx
    .select({ corrects: sales.correctsSaleId })
    .from(sales)
    .where(eq(sales.id, correctiveSaleId));
  return (await readWayOf(tx, corrective!.corrects!, correctiveSaleId)).way;
}

/** Where a corrective full invoice goes. */
export type CorrectiveWay =
  | { medium: "email"; recipient: string }
  | { medium: "a4"; printerId: string; printerName: string }
  | { medium: "receipt"; printerId: string; printerName: string };

/** As {@link CorrectiveWay}, but a receipt printer is named only where the give-back form shows the
 * way ({@link readCorrectiveChoice}), so a press reads no name. */
type DefaultWay =
  Exclude<CorrectiveWay, { medium: "receipt" }> | { medium: "receipt"; printerId: string };

/** The way staff chose on the give-back form, checked by {@link checkCorrectiveDelivery}; with
 * `byDefault`, the way the form showed when they kept it, or the way the box worked out at the
 * press when the till named none. */
export type CorrectiveDelivery =
  | { medium: "print"; printerId: string; byDefault?: true }
  | { medium: "email"; recipient: string; byDefault?: true };

/** `delivery` as the correction opened by a press on `cfg`'s device stores it: a kept printer that
 * is that device's own receipt printer now is marked so. */
export async function storedCorrectiveDelivery(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  delivery: CorrectiveDelivery | null,
): Promise<InvoiceCorrectionDelivery | null> {
  if (delivery?.medium !== "print" || delivery.byDefault !== true || cfg.origin.deviceId === null)
    return delivery;
  const own = await resolveReceiptPrinter(tx, cfg.origin);
  return own?.id === delivery.printerId ? { ...delivery, ownReceiptPrinter: true } : delivery;
}

/** The printer `printerId` as `cfg`'s device is offered it for full invoices now, if it is. */
async function offeredInvoicePrinter(tx: Transaction, cfg: DeviceRequestConfig, printerId: string) {
  const [device] = await tx
    .select({ profileId: devices.deviceProfileId })
    .from(devices)
    .where(eq(devices.id, cfg.origin.deviceId));
  if (device === undefined) return undefined;
  const offered = await readOfferedPrinters(
    tx,
    { deviceId: cfg.origin.deviceId, profileId: device.profileId },
    "invoice",
  );
  return offered.printers.find((printer) => printer.id === printerId);
}

/**
 * The way a corrective full invoice goes when nobody chooses, given the previous `way` (that of the
 * earlier correctives of the same invoice, newest first, passing over any with none, else that
 * invoice's own, {@link readWayOf}): by email to that address when this box can email the
 * corrective now (`emailable`, asked only then); on that way's printer, A4 or receipt, when `cfg`'s
 * device may print receipts and is offered it now; on the device's own A4 printer when that way was
 * A4 and the device has one; otherwise on the device's receipt printer when its profile may print
 * receipts. Null when none of these is there.
 */
async function defaultCorrectiveWay(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  way: OriginalWay | null,
  emailable: () => Promise<boolean>,
): Promise<DefaultWay | null> {
  if (way?.medium === "email" && way.recipient !== null && (await emailable()))
    return { medium: "email", recipient: way.recipient };
  let mayPrint: Promise<boolean> | undefined;
  const mayPrintNow = () => (mayPrint ??= deviceMayPrintReceipts(tx, cfg.origin.deviceId));
  if (way?.printerId != null && (await mayPrintNow())) {
    const offered = await offeredInvoicePrinter(tx, cfg, way.printerId);
    if (offered?.kind === "a4")
      return { medium: "a4", printerId: offered.id, printerName: offered.name };
    if (offered?.kind === "receipt") return { medium: "receipt", printerId: offered.id };
  }
  if (way?.medium === "a4") {
    const printer = await resolveInvoicePrinter(tx, cfg.origin);
    if (printer?.kind === "a4")
      return { medium: "a4", printerId: printer.id, printerName: printer.name };
  }
  if (!(await mayPrintNow())) return null;
  const receipt = await resolveReceiptPrinter(tx, cfg.origin);
  if (receipt === undefined) return null;
  return { medium: "receipt", printerId: receipt.id };
}

/** What the give-back form offers for the corrective full invoice of `originalSaleId`. */
export interface CorrectiveChoice {
  /** The customer the corrective full invoice names, as the invoice it corrects names them. */
  customerName: string | null;
  /** The way it goes unless staff choose another; the email address is null on a device that may
   * not print receipts, as the till's delivery read hides it. */
  default:
    | { medium: "email"; recipient: string | null }
    | Exclude<CorrectiveWay, { medium: "email" }>
    | null;
  /** The active printers this device's profile lists for full invoices, the default's first. */
  printers: DocumentOffers["printers"];
  /** Whether staff may choose email now. */
  emailAvailable: boolean;
  /** This box can send invoice email, but the invoice has no receipt contact address, which an
   * invoice email needs. */
  emailNeedsReceiptContact: boolean;
}

/** Whether this box can send invoice email now; a failed read counts as no, so email is then
 * neither offered nor sent. */
async function emailTransportNow(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
): Promise<boolean> {
  try {
    return (await deps.invoiceEmailAvailable?.(tx)) === true;
  } catch {
    return false;
  }
}

interface EmailNow {
  transport: boolean;
  emailAvailable: boolean;
}

/** Whether this box can send invoice email now, and whether it can email a corrective whose email
 * contact `contactSaleId` gives. */
async function readEmailNow(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  contactSaleId: string,
): Promise<EmailNow> {
  const transport = await emailTransportNow(tx, deps);
  return {
    transport,
    emailAvailable: await canEmailInvoice(tx, { kind: "sale", saleId: contactSaleId }, transport),
  };
}

/** The printers `device` may choose among for a corrective; none when it may not print receipts. */
async function readCorrectivePrinters(
  tx: Transaction,
  device: Pick<DeviceBinding, "deviceId" | "deviceProfileId">,
): Promise<{ mayPrint: boolean; printers: DocumentOffers["printers"] }> {
  const mayPrint = await deviceMayPrintReceipts(tx, device.deviceId);
  if (!mayPrint) return { mayPrint, printers: [] };
  const offered = await readOfferedPrinters(
    tx,
    { deviceId: device.deviceId, profileId: device.deviceProfileId },
    "invoice",
  );
  return { mayPrint, printers: offered.printers };
}

/** What `device` may choose among for a corrective whose email `emailNow` reads. */
async function readCorrectiveOffers(
  tx: Transaction,
  device: Pick<DeviceBinding, "deviceId" | "deviceProfileId">,
  emailNow: () => Promise<EmailNow>,
): Promise<{ mayPrint: boolean } & Omit<CorrectiveChoice, "default" | "customerName">> {
  const { mayPrint, printers } = await readCorrectivePrinters(tx, device);
  if (!mayPrint)
    return { mayPrint, printers, emailAvailable: false, emailNeedsReceiptContact: false };
  const { transport, emailAvailable } = await emailNow();
  return {
    mayPrint,
    printers,
    emailAvailable,
    emailNeedsReceiptContact: transport && !emailAvailable,
  };
}

/** The way the give-back form shows for the corrective full invoice of `originalSaleId` on `cfg`'s
 * device, and the customer it names. */
async function readDefaultWay(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  originalSaleId: string,
  emailable: () => Promise<boolean>,
): Promise<{ way: DefaultWay | null; customerName: string | null }> {
  const target = await readWayOf(
    tx,
    await correctionTargetFor(tx, brandSaleId(originalSaleId)),
    true,
  );
  return {
    way: await defaultCorrectiveWay(tx, cfg, target.way, emailable),
    customerName: target.customerName,
  };
}

/** The way the give-back form would show now on `cfg`'s device for the corrective full invoice of
 * `originalSaleId`, marked `byDefault`; null when it would show none. */
export async function readShownCorrectiveDelivery(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  originalSaleId: string,
): Promise<CorrectiveDelivery | null> {
  const { way } = await readDefaultWay(
    tx,
    cfg,
    originalSaleId,
    async () => (await readEmailNow(tx, deps, originalSaleId)).emailAvailable,
  );
  if (way === null) return null;
  return way.medium === "email"
    ? { medium: "email", recipient: way.recipient, byDefault: true }
    : { medium: "print", printerId: way.printerId, byDefault: true };
}

/** The give-back form's corrective block for a give-back on `originalSaleId` from `device`. */
export async function readCorrectiveChoice(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  device: DeviceBinding,
  originalSaleId: string,
): Promise<CorrectiveChoice> {
  let email: Promise<EmailNow> | undefined;
  const emailNow = () => (email ??= readEmailNow(tx, deps, originalSaleId));
  const offers = await readCorrectiveOffers(tx, device, emailNow);
  const { way, customerName } = await readDefaultWay(
    tx,
    cfg,
    originalSaleId,
    async () => (await emailNow()).emailAvailable,
  );
  const first = way !== null && way.medium !== "email" ? way.printerId : null;
  const [receipt] =
    way?.medium === "receipt"
      ? await tx
          .select({ name: printers.name })
          .from(printers)
          .where(and(isReceiptPrinter(), eq(printers.id, way.printerId)))
      : [];
  return {
    customerName,
    default:
      way?.medium === "email" && !offers.mayPrint
        ? { medium: "email", recipient: null }
        : way?.medium === "receipt"
          ? { ...way, printerName: receipt!.name }
          : way,
    printers: [
      ...offers.printers.filter((printer) => printer.id === first),
      ...offers.printers.filter((printer) => printer.id !== first),
    ],
    emailAvailable: offers.emailAvailable,
    emailNeedsReceiptContact: offers.emailNeedsReceiptContact,
  };
}

function refuseChoice(field: string): never {
  throw new AppError("management.request_invalid", { field });
}

/** `value` as a {@link CorrectiveDelivery}, refusing the first field that is not one. */
export function parseCorrectiveDelivery(value: unknown): CorrectiveDelivery {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    refuseChoice("correctiveDelivery");
  const given = value as Record<string, unknown>;
  if (given.byDefault !== undefined && given.byDefault !== true)
    refuseChoice("correctiveDelivery.byDefault");
  const byDefault = given.byDefault === true ? { byDefault: true as const } : {};
  if (given.medium === "print") {
    if (typeof given.printerId !== "string" || !isUuid(given.printerId))
      refuseChoice("correctiveDelivery.printerId");
    return { medium: "print", printerId: given.printerId.toLowerCase(), ...byDefault };
  }
  if (given.medium !== "email") refuseChoice("correctiveDelivery.medium");
  if (typeof given.recipient !== "string" || !isValidEmail(given.recipient))
    refuseChoice("correctiveDelivery.recipient");
  return { medium: "email", recipient: given.recipient.trim(), ...byDefault };
}

const sameWay = (a: InvoiceCorrectionDelivery, b: CorrectiveDelivery) =>
  a.medium === "print"
    ? b.medium === "print" && b.printerId === a.printerId
    : b.medium === "email" && b.recipient === a.recipient;

/** Whether a press that sent `given` (absent: the till named no way) stored `stored`. */
export function sameCorrectiveDelivery(
  stored: InvoiceCorrectionDelivery | null,
  given: CorrectiveDelivery | undefined,
): boolean {
  if (given === undefined) return stored === null || stored.byDefault === true;
  if (stored === null || (stored.byDefault === true) !== (given.byDefault === true)) return false;
  return sameWay(stored, given);
}

function refuseWay(given: CorrectiveDelivery): never {
  throw given.medium === "email"
    ? new AppError("invoice_delivery.email_unavailable", { field: "correctiveDelivery.recipient" })
    : new AppError("invoice_delivery.printer_invalid", { field: "correctiveDelivery.printerId" });
}

/** Refuses `chosen` unless `device` is offered it now for a corrective whose email contact
 * `contactSaleId` gives. A printer marked `byDefault` is also taken when it is the one the
 * give-back form on `cfg`'s device would show now: a device's receipt printer need not be on its
 * profile's invoice list. A printer is checked without reading the email contact, which a print
 * does not need; where the form's way would ask whether email can be sent, a failed read is a no. */
export async function checkCorrectiveDelivery(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  device: Pick<DeviceBinding, "deviceId" | "deviceProfileId">,
  contactSaleId: string,
  chosen: CorrectiveDelivery,
): Promise<void> {
  if (chosen.medium === "email") {
    const offers = await readCorrectiveOffers(tx, device, () =>
      readEmailNow(tx, deps, contactSaleId),
    );
    if (offers.emailAvailable) return;
    refuseWay(chosen);
  }
  const { printers: offered } = await readCorrectivePrinters(tx, device);
  if (offered.some((printer) => printer.id === chosen.printerId)) return;
  if (chosen.byDefault === true) {
    const { way } = await readDefaultWay(tx, cfg, contactSaleId, async () => {
      try {
        return (await readEmailNow(tx, deps, contactSaleId)).emailAvailable;
      } catch {
        return false;
      }
    });
    if (way !== null && way.medium !== "email" && way.printerId === chosen.printerId) return;
  }
  refuseWay(chosen);
}

/** The receipt path's printer lookup, answering `printer` for the receipt printer. */
function receiptPrinterLookup(tx: Transaction, cfg: DeviceRequestConfig, printer: DevicePrinter) {
  const fallback = printerLookup(tx, cfg.origin);
  return Object.assign(
    async (role: Parameters<PrinterLookup>[0], includeSwitchedOff?: boolean) =>
      role === "receipt" ? printer : fallback(role, includeSwitchedOff),
    { whileSwitchedOff: false },
  ) satisfies PrinterLookup;
}

/** How an attempt that sent nothing records the way it was meant to go. */
type UnsentWay =
  | { medium: "email"; recipient: string }
  | { medium: "a4"; pagePrinterId: string }
  | { medium: "receipt" };

/**
 * Sends the corrective full invoice `correctiveSaleId` (request key `corrective:<correction id>`),
 * under the person who opened the correction: the way `chosen` at the press while this box can
 * still email it, or its printer is still on and not deleted, whichever till files it, since the
 * device that pressed was checked then. When that way is gone, sending it threw, or there is no
 * way, it tries to record a failed attempt, so the invoice shows as undelivered, keeping the
 * filing if that fails; a receipt print the receipt path does not queue (`"exists"`,
 * `"not_queued"`) records none.
 */
export async function sendFiledCorrective(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  correction: { id: string; requestedBy: string },
  correctiveSaleId: string,
  chosen?: InvoiceCorrectionDelivery,
): Promise<void> {
  const requestKey = correctiveRequestKey(correction.id);
  const personId = correction.requestedBy;
  // A receipt attempt names no printer, so it stands for every unsent way but email and A4.
  let unsent: UnsentWay =
    chosen?.medium === "email"
      ? { medium: "email", recipient: chosen.recipient }
      : { medium: "receipt" };
  const outcome = await optionalDocument(tx, "sendFiledCorrective", correctiveSaleId, async () => {
    if (chosen === undefined) return null;
    if (chosen.medium === "email") {
      if (!(await readEmailNow(tx, deps, correctiveSaleId)).emailAvailable)
        return "invoice_delivery.email_unavailable" as const;
      await reserveInvoiceDelivery(tx, correctiveSaleId, {
        requestKey,
        personId,
        medium: "email",
        recipient: chosen.recipient,
      });
      return "sent" as const;
    }
    // Staff may choose a printer of either kind.
    const [printer] = await tx
      .select({
        kind: printers.kind,
        hasCashDrawer: printers.hasCashDrawer,
        paperWidth: printers.paperWidth,
        resolution: printers.resolution,
        active: printers.active,
        deletedAt: printers.deletedAt,
      })
      .from(printers)
      .where(and(or(isReceiptPrinter(), isA4Printer()), eq(printers.id, chosen.printerId)));
    if (printer?.kind === "a4") unsent = { medium: "a4", pagePrinterId: chosen.printerId };
    if (printer === undefined || !printer.active || printer.deletedAt !== null)
      return "invoice_delivery.printer_invalid" as const;
    if (printer.kind === "a4") {
      await reserveInvoiceDelivery(tx, correctiveSaleId, {
        requestKey,
        personId,
        medium: "a4",
        pagePrinterId: chosen.printerId,
      });
      return "sent" as const;
    }
    await enqueueOriginalReceipt(
      tx,
      cfg,
      await readTransactionReceipt(deps.backend, tx, cfg, correctiveSaleId),
      correctiveSaleId,
      {
        personId,
        requestKey,
        printers: receiptPrinterLookup(tx, cfg, {
          id: chosen.printerId,
          hasCashDrawer: printer.hasCashDrawer,
          // printers_kind_fields_ck gives a receipt printer both.
          paperWidth: printer.paperWidth!,
          resolution: printer.resolution!,
          opensDrawer: false,
        }),
        // Find a bill resends a kept print on the pressing device's own receipt printer (marked at
        // the press) wherever it went, as for any receipt; any other only while the device
        // resending it is offered its printer.
        printerChosen: chosen.ownReceiptPrinter !== true,
      },
    );
    return "sent" as const;
  });
  if (outcome === "sent") return;
  // `optionalDocument` answers undefined when the send threw; it has already reported that.
  await optionalDocument(tx, "sendFiledCorrective", correctiveSaleId, () =>
    recordUnsentInvoiceDelivery(tx, correctiveSaleId, {
      requestKey,
      personId,
      failureCode:
        outcome === "invoice_delivery.email_unavailable"
          ? "transport_failed"
          : outcome === "invoice_delivery.printer_invalid"
            ? "printer_disabled"
            : null,
      ...unsent,
    }),
  );
  if (outcome !== null && outcome !== undefined)
    reportOptionalDocumentFailure({
      operation: "sendFiledCorrective",
      saleId: correctiveSaleId,
      code: outcome,
    });
}

/** A filed corrective full invoice as a give-back's answer shows it. */
export interface SentCorrective {
  saleId: string;
  invoiceNumber: string;
  customerName: string | null;
  /** The money it takes off the invoice, as a positive amount. */
  amount: string;
  /** How it is being sent, in the till's delivery-status shape; null when no attempt is recorded. */
  delivery: InvoiceDeliveryAttempt | null;
  /** The previous way its give-back form's default was worked out from went on A4
   * ({@link readWayBefore}), and the send recorded when it was filed queued it on the pressing
   * till's own receipt printer, staff keeping it. */
  printedOnReceiptNotA4: boolean;
}

/** The corrective `correctiveSaleId` that correction `correctionId` filed, when it is a full
 * invoice's, else null. The recipient's email is shown only to a device that may print receipts,
 * as the till's delivery read does. */
export async function readSentCorrective(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  correctionId: string,
  correctiveSaleId: string,
): Promise<SentCorrective | null> {
  const [sale] = await tx
    .select({
      customerTaxId: sales.counterpartyTaxId,
      customerName: sales.counterpartyLegalName,
      total: sales.total,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, correctiveSaleId));
  if (sale === undefined || sale.customerTaxId === null) return null;
  const status = await readInvoiceDeliveries(tx, correctiveSaleId, {
    emailAvailable: false,
    includeInvoiceRecipientEmail: await deviceMayPrintReceipts(tx, cfg.origin.deviceId),
  });
  const delivery = status?.current ?? null;
  const [sentWhenFiled] = await tx
    .select({
      medium: invoiceDeliveries.medium,
      printJobId: invoiceDeliveries.printJobId,
      printerChosen: invoiceDeliveries.printerChosen,
    })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, correctiveSaleId),
        eq(invoiceDeliveries.requestKey, correctiveRequestKey(correctionId)),
      ),
    );
  return {
    saleId: correctiveSaleId,
    invoiceNumber: formatInvoiceNumber(sale.code, sale.number),
    customerName: sale.customerName,
    amount: centsToDecimal(-sale.total),
    delivery,
    printedOnReceiptNotA4:
      sentWhenFiled?.medium === "receipt" &&
      // A receipt attempt recorded as sending nothing has no job.
      sentWhenFiled.printJobId !== null &&
      // `sendFiledCorrective` leaves the printer unmarked only when staff kept the pressing
      // till's own receipt printer.
      !sentWhenFiled.printerChosen &&
      (await readWayBefore(tx, correctiveSaleId))?.medium === "a4",
  };
}
