import type { ActingConfig } from "./acting-person.js";
import "./errors.js";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { correctionTargetFor, formatInvoiceNumber, latestVersionOf } from "@waitron/core";
import {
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
  type SaleId,
} from "@waitron/shared";
import type { PrinterEquipment } from "@waitron/layouts";
import type { DeviceBinding } from "./device-session.js";
import { readDeviceProfileId, readOfferedPrinters } from "./document-printer-offers.js";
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
  ownInvoicePrinter,
  printerLookup,
  resolveInvoicePrinter,
  resolveReceiptPrinter,
  type InvoicePrinter,
} from "./receipt-print.js";
import { receiptPrinterLookup } from "./staged-invoice-printer.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import {
  isDeviceConfig,
  type DeviceRequestConfig,
  type OriginConfig,
  type SaleOriginConfig,
} from "./trading-context.js";

export const correctiveRequestKey = (correctionId: string) => `corrective:${correctionId}`;

export const reissueRequestKey = (invoiceSaleId: string) => `reissue:${invoiceSaleId}`;

/** The request key under which Make a full invoice emails the credit it filed beside `invoiceSaleId`,
 * or records it as sent no way. */
export const reissueCreditRequestKey = (invoiceSaleId: string) => `reissue-credit:${invoiceSaleId}`;

/**
 * The way the newest corrective full invoice of the correction target `targetId` that has a way
 * went, or was meant to go. Walking them newest first, a corrective's way is how it went under a
 * request other than its filing's own, else the way its correction stored; one with neither is
 * passed over, as is one emailed to a customer other than `taxId`. Null when none has a way.
 */
async function readPreviousCorrectiveWay(
  tx: Transaction,
  targetId: string,
  taxId: string | null,
): Promise<OriginalWay | null> {
  const correctives = await tx
    .select({
      saleId: sales.id,
      taxId: sales.counterpartyTaxId,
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
  for (const { saleId, stored, taxId: named } of correctives) {
    const sent = went.get(saleId);
    if ((sent ?? stored)?.medium === "email" && named !== taxId) continue;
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

/** The way of the corrective full invoices filed against the invoice `targetId` when one has a way
 * ({@link readPreviousCorrectiveWay}), else how that invoice went, else, for a replacement, the same
 * of the invoice it replaced; and the customer the latest version of `targetId` names. An email of a
 * document naming another customer is no way. */
export async function readWayOf(
  tx: Transaction,
  targetId: string,
): Promise<{ way: OriginalWay | null; customerName: string | null }> {
  const [target] = await tx
    .select({ corrects: sales.correctsSaleId, replaces: sales.replacesOriginal })
    .from(sales)
    .where(eq(sales.id, targetId));
  // A correction of the customer's details restates the invoice: its latest version names them.
  const [latest] = await tx
    .select({ customerName: sales.counterpartyLegalName, taxId: sales.counterpartyTaxId })
    .from(sales)
    .where(eq(sales.id, await latestVersionOf(tx, brandSaleId(targetId))));
  // A replacement is never itself replaced (packages/core/src/record-replacement.ts), so one
  // step back reaches the invoice it replaced.
  const wayOf = async (id: string) => {
    const previous = await readPreviousCorrectiveWay(tx, id, latest!.taxId);
    const way = previous ?? (await readOriginalWay(tx, id));
    if (previous !== null || way?.medium !== "email") return way;
    const named = and(eq(sales.id, id), sql`${sales.counterpartyTaxId} is ${latest!.taxId}`);
    return (await tx.$count(sales, named)) === 0 ? null : way;
  };
  const way = (await wayOf(targetId)) ?? (target!.replaces ? await wayOf(target!.corrects!) : null);
  return { way, customerName: latest!.customerName };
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

const printerWay = (printer: InvoicePrinter): DefaultWay =>
  printer.kind === "a4"
    ? { medium: "a4", printerId: printer.id, printerName: printer.name }
    : { medium: "receipt", printerId: printer.id };

/** The way staff chose on the give-back form, checked by {@link checkCorrectiveDelivery}; with
 * `byDefault`, the way the form showed when they kept it, or the way the box worked out at the
 * press when the till named none. */
export type CorrectiveDelivery =
  | { medium: "print"; printerId: string; byDefault?: true }
  | { medium: "email"; recipient: string; byDefault?: true };

/** `delivery` as the correction of `originalSaleId` opened by a press on `cfg`'s device stores it:
 * a kept printer that is that device's own receipt printer now is marked so (`ownReceiptPrinter`),
 * and also `previousWayA4` when the previous way the give-back form's default came from
 * ({@link readWayOf}) went on A4. */
export async function storedCorrectiveDelivery(
  tx: Transaction,
  cfg: SaleOriginConfig,
  originalSaleId: string,
  delivery: CorrectiveDelivery | null,
): Promise<InvoiceCorrectionDelivery | null> {
  if (delivery?.medium !== "print" || delivery.byDefault !== true || cfg.origin.deviceId === null)
    return delivery;
  const own = await resolveReceiptPrinter(tx, cfg.origin);
  if (own?.id !== delivery.printerId) return delivery;
  const { way } = await readWayOf(tx, await correctionTargetFor(tx, brandSaleId(originalSaleId)));
  return way?.medium === "a4"
    ? { ...delivery, ownReceiptPrinter: true, previousWayA4: true }
    : { ...delivery, ownReceiptPrinter: true };
}

/** The printer `printerId` as `cfg`'s device is offered it for full invoices now, if it is. */
async function offeredInvoicePrinter(tx: Transaction, cfg: DeviceRequestConfig, printerId: string) {
  const profileId = await readDeviceProfileId(tx, cfg.origin.deviceId);
  if (profileId === undefined) return undefined;
  const offered = await readOfferedPrinters(
    tx,
    { deviceId: cfg.origin.deviceId, profileId },
    "invoice",
  );
  return offered.printers.find((printer) => printer.id === printerId);
}

/**
 * The way a corrective full invoice goes when nobody chooses, given the previous `way` (that of the
 * earlier correctives of the same invoice, newest first, passing over any with none, else that
 * invoice's own, {@link readWayOf}): by email to that address when `cfg` names no device, or when
 * this box can email the corrective now (`emailable`, asked only then); on that way's printer, A4 or
 * receipt, when `cfg`'s device may print receipts and is offered it now; on the device's own A4
 * printer when that way was A4 and the device has one; otherwise on the device's receipt printer
 * when its profile may print receipts. With no device, on `venueInvoice` when given. Null when
 * none of these is there.
 */
async function defaultCorrectiveWay(
  tx: Transaction,
  cfg: SaleOriginConfig,
  way: OriginalWay | null,
  emailable: () => Promise<boolean>,
  { venueInvoice, equipment }: { venueInvoice?: InvoicePrinter; equipment?: PrinterEquipment } = {},
): Promise<DefaultWay | null> {
  if (
    way?.medium === "email" &&
    way.recipient !== null &&
    (cfg.origin.deviceId === null || (await emailable()))
  )
    return { medium: "email", recipient: way.recipient };
  if (!isDeviceConfig(cfg)) return venueInvoice === undefined ? null : printerWay(venueInvoice);
  let mayPrint: Promise<boolean> | undefined;
  const mayPrintNow = () => (mayPrint ??= deviceMayPrintReceipts(tx, cfg.origin.deviceId));
  if (way?.printerId != null && (await mayPrintNow())) {
    const offered = await offeredInvoicePrinter(tx, cfg, way.printerId);
    if (offered !== undefined) return printerWay(offered);
  }
  if (way?.medium === "a4") {
    const printer = equipment
      ? ownInvoicePrinter(equipment, cfg.origin.deviceId)
      : await resolveInvoicePrinter(tx, cfg.origin);
    if (printer?.kind === "a4") return printerWay(printer);
  }
  if (!(await mayPrintNow())) return null;
  const receipt = await printerLookup(tx, cfg.origin, { equipment })("receipt");
  if (receipt === undefined) return null;
  return { medium: "receipt", printerId: receipt.id };
}

/** What the give-back form offers for the corrective full invoice of `originalSaleId`. */
export interface CorrectiveChoice {
  /** The customer the corrective full invoice names, as the latest version of the invoice it
   * corrects names them. */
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
export async function emailTransportNow(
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
export async function readEmailNow(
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
): Promise<{
  mayPrint: boolean;
  printers: DocumentOffers["printers"];
  equipment?: PrinterEquipment;
}> {
  const mayPrint = await deviceMayPrintReceipts(tx, device.deviceId);
  if (!mayPrint) return { mayPrint, printers: [] };
  const offered = await readOfferedPrinters(
    tx,
    { deviceId: device.deviceId, profileId: device.deviceProfileId },
    "invoice",
  );
  return { mayPrint, printers: offered.printers, equipment: offered.equipment };
}

/** What `device` may choose among for a corrective whose email `emailNow` reads. */
async function readCorrectiveOffers(
  tx: Transaction,
  device: Pick<DeviceBinding, "deviceId" | "deviceProfileId">,
  emailNow: () => Promise<EmailNow>,
) {
  const offers = await readCorrectivePrinters(tx, device);
  if (!offers.mayPrint)
    return { ...offers, emailAvailable: false, emailNeedsReceiptContact: false };
  const { transport, emailAvailable } = await emailNow();
  return {
    ...offers,
    emailAvailable,
    emailNeedsReceiptContact: transport && !emailAvailable,
  };
}

/** The way the corrective full invoice of `originalSaleId` goes by default from `cfg`'s origin, and
 * the customer it names. `targetId`, when given, is `originalSaleId`'s `correctionTargetFor`. */
async function readDefaultWay(
  tx: Transaction,
  cfg: SaleOriginConfig,
  originalSaleId: string,
  emailable: () => Promise<boolean>,
  {
    targetId,
    venueInvoice,
    equipment,
  }: { targetId?: SaleId; venueInvoice?: InvoicePrinter; equipment?: PrinterEquipment } = {},
): Promise<{ way: DefaultWay | null; previous: OriginalWay | null; customerName: string | null }> {
  const target = await readWayOf(
    tx,
    targetId ?? (await correctionTargetFor(tx, brandSaleId(originalSaleId))),
  );
  return {
    way: await defaultCorrectiveWay(tx, cfg, target.way, emailable, { venueInvoice, equipment }),
    previous: target.way,
    customerName: target.customerName,
  };
}

/** The default way, marked `byDefault`, for the corrective full invoice of `originalSaleId` from
 * `cfg`'s origin: on a device, the way the give-back form would show now; with no device,
 * `venueInvoice` stands where no email goes; null when there is none.
 * `targetId`, when given, is `originalSaleId`'s `correctionTargetFor`. */
export async function readShownCorrectiveDelivery(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  cfg: SaleOriginConfig,
  originalSaleId: string,
  targetId?: SaleId,
  { venueInvoice }: { venueInvoice?: InvoicePrinter } = {},
): Promise<CorrectiveDelivery | null> {
  const { way } = await readDefaultWay(
    tx,
    cfg,
    originalSaleId,
    async () => (await readEmailNow(tx, deps, originalSaleId)).emailAvailable,
    { targetId, venueInvoice },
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
  return (await readChoice(tx, deps, cfg, device, originalSaleId)).choice;
}

/** {@link readCorrectiveChoice}, and the default way and printers it would show were this box unable
 * to email. */
export async function readCorrectiveChoices(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  device: DeviceBinding,
  originalSaleId: string,
): Promise<{
  choice: CorrectiveChoice;
  withoutEmail: Pick<CorrectiveChoice, "default" | "printers">;
}> {
  const { choice, way, previous, offers } = await readChoice(tx, deps, cfg, device, originalSaleId);
  // `defaultCorrectiveWay` asks `emailable` only to choose email, so any other way stands without it.
  const withoutEmail =
    way?.medium === "email"
      ? await shownWay(
          tx,
          offers,
          await defaultCorrectiveWay(tx, cfg, previous, () => Promise.resolve(false), offers),
        )
      : { default: choice.default, printers: choice.printers };
  return { choice, withoutEmail };
}

async function readChoice(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  device: DeviceBinding,
  originalSaleId: string,
) {
  let email: Promise<EmailNow> | undefined;
  const emailNow = () => (email ??= readEmailNow(tx, deps, originalSaleId));
  const offers = await readCorrectiveOffers(tx, device, emailNow);
  const { way, previous, customerName } = await readDefaultWay(
    tx,
    cfg,
    originalSaleId,
    async () => (await emailNow()).emailAvailable,
    offers,
  );
  const choice: CorrectiveChoice = {
    customerName,
    ...(await shownWay(tx, offers, way)),
    emailAvailable: offers.emailAvailable,
    emailNeedsReceiptContact: offers.emailNeedsReceiptContact,
  };
  return { choice, way, previous, offers };
}

/** The default `way` as the give-back form shows it, and the offered `printers` with its first. */
async function shownWay(
  tx: Transaction,
  offers: { mayPrint: boolean; printers: DocumentOffers["printers"] },
  way: DefaultWay | null,
): Promise<Pick<CorrectiveChoice, "default" | "printers">> {
  const first = way !== null && way.medium !== "email" ? way.printerId : null;
  const [receipt] =
    way?.medium === "receipt"
      ? await tx
          .select({ name: printers.name })
          .from(printers)
          .where(and(isReceiptPrinter(), eq(printers.id, way.printerId)))
      : [];
  return {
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

/** How an attempt that sent nothing records the way it was meant to go. */
type UnsentWay =
  | { medium: "email"; recipient: string }
  | { medium: "a4"; pagePrinterId: string }
  | { medium: "receipt" };

/**
 * Sends the corrective full invoice `correctiveSaleId` (request key `corrective:<correction id>`),
 * under the person who opened the correction, as {@link sendFiledInvoice} sends.
 */
export async function sendFiledCorrective(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: SaleOriginConfig,
  correction: { id: string; requestedBy: string; waitsOn?: string },
  correctiveSaleId: string,
  chosen?: InvoiceCorrectionDelivery,
): Promise<void> {
  await sendFiledInvoice(
    tx,
    deps,
    cfg,
    {
      operation: "sendFiledCorrective",
      requestKey: correctiveRequestKey(correction.id),
      personId: correction.requestedBy,
      waitsOn: correction.waitsOn,
    },
    correctiveSaleId,
    chosen,
  );
}

/**
 * Sends the filed full invoice, receipt's replacement, or booking payment's emailed receipt,
 * `saleId` under `request`: the way
 * `chosen` while this box can still email it, or its printer is still on and not deleted, whichever
 * till files it (receipt printer `waitsOn`, the venue's, may be switched off: the job waits), since a device that chose it at the press was checked then. When that way is gone,
 * sending it threw, the receipt path answers `"not_queued"`, or there is no way, it tries to record a
 * failed attempt, so the document shows as undelivered, keeping the filing if that fails; `"exists"`
 * records none, since the document already has a job.
 */
export async function sendFiledInvoice(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: OriginConfig,
  request: {
    operation:
      | "sendFiledCorrective"
      | "deliverReissue"
      | "sendFiledReplacement"
      | "printOnVenuePrinter"
      | "emailBookingPayment";
    requestKey: string;
    personId: string;
    waitsOn?: string;
  },
  saleId: string,
  chosen?: InvoiceCorrectionDelivery,
): Promise<void> {
  const { operation, requestKey, personId } = request;
  // A receipt attempt names no printer, so it stands for every unsent way but email and A4.
  let unsent: UnsentWay =
    chosen?.medium === "email"
      ? { medium: "email", recipient: chosen.recipient }
      : { medium: "receipt" };
  const outcome = await optionalDocument(tx, operation, saleId, async () => {
    if (chosen === undefined || (cfg.printsNothing && chosen.medium === "print")) return null;
    if (chosen.medium === "email") {
      if (!(await readEmailNow(tx, deps, saleId)).emailAvailable)
        return "invoice_delivery.email_unavailable" as const;
      await reserveInvoiceDelivery(tx, saleId, {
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
    // An A4 printer has no switched-off state: its delete only switches it off.
    const waits = printer?.kind === "receipt" && chosen.printerId === request.waitsOn;
    if (printer === undefined || (!printer.active && !waits) || printer.deletedAt !== null)
      return "invoice_delivery.printer_invalid" as const;
    if (printer.kind === "a4") {
      await reserveInvoiceDelivery(tx, saleId, {
        requestKey,
        personId,
        medium: "a4",
        pagePrinterId: chosen.printerId,
      });
      return "sent" as const;
    }
    const queued = await enqueueOriginalReceipt(
      tx,
      cfg,
      await readTransactionReceipt(deps.backend, tx, cfg, saleId),
      saleId,
      {
        personId,
        requestKey,
        printers: receiptPrinterLookup(
          tx,
          cfg,
          {
            id: chosen.printerId,
            hasCashDrawer: printer.hasCashDrawer,
            // printers_kind_fields_ck gives a receipt printer both.
            paperWidth: printer.paperWidth!,
            resolution: printer.resolution!,
            opensDrawer: false,
          },
          { whileSwitchedOff: waits },
        ),
        // Find a bill resends a kept print on the pressing device's own receipt printer (marked at
        // the press) wherever it went, as for any receipt; any other only while the device
        // resending it is offered its printer.
        printerChosen: chosen.ownReceiptPrinter !== true,
      },
    );
    return queued === "not_queued" ? null : ("sent" as const);
  });
  if (outcome === "sent") return;
  // `optionalDocument` answers undefined when the send threw; it has already reported that.
  await optionalDocument(tx, operation, saleId, () =>
    recordUnsentInvoiceDelivery(tx, saleId, {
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
      operation,
      saleId,
      code: outcome,
    });
}

/** A filed corrective full invoice as a give-back's answer and an invoice correction's view show it. */
export interface SentCorrective {
  saleId: string;
  invoiceNumber: string;
  customerName: string | null;
  /** The money it takes off the invoice, as a positive amount. */
  amount: string;
  /** How its original is being sent, in the till's delivery-status shape: the original attempt that
   * was sent, else the newest original attempt; null when no original attempt is recorded. */
  delivery: InvoiceDeliveryAttempt | null;
  /** Staff kept the pressing till's own receipt printer, the previous way the give-back form's
   * default came from having gone on A4 when they pressed, and the send recorded when it was filed
   * queued it there. */
  printedOnReceiptNotA4: boolean;
  /** Find a bill lists it as a cancellation (`cancelsWhatItCorrects`); set by `readFiledCorrective`. */
  cancellation?: true;
}

/** The corrective `correctiveSaleId` that `correction` filed, when it is a full
 * invoice's, else null. The recipient's email is shown only to a device that may print receipts,
 * as the till's delivery read does. */
export async function readSentCorrective(
  tx: Transaction,
  cfg: ActingConfig,
  correction: { id: string; delivery: InvoiceCorrectionDelivery | null },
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
    includeInvoiceRecipientEmail:
      isDeviceConfig(cfg) && (await deviceMayPrintReceipts(tx, cfg.origin.deviceId)),
  });
  const originals = status?.history.filter((attempt) => attempt.designation === "original") ?? [];
  const delivery = originals.find((attempt) => attempt.status === "sent") ?? originals[0] ?? null;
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
        eq(invoiceDeliveries.requestKey, correctiveRequestKey(correction.id)),
      ),
    );
  const stored = correction.delivery;
  return {
    saleId: correctiveSaleId,
    invoiceNumber: formatInvoiceNumber(sale.code, sale.number),
    customerName: sale.customerName,
    amount: centsToDecimal(-sale.total),
    delivery,
    printedOnReceiptNotA4:
      stored?.medium === "print" &&
      stored.previousWayA4 === true &&
      sentWhenFiled?.medium === "receipt" &&
      // A receipt attempt recorded as sending nothing has no job.
      sentWhenFiled.printJobId !== null &&
      !sentWhenFiled.printerChosen,
  };
}
