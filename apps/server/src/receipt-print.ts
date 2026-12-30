import { and, desc, eq, exists, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { SQLiteSelect } from "drizzle-orm/sqlite-core";
import { getCountryPack } from "@waitron/country-packs";
import {
  billAdvances,
  billPayments,
  receiptRollColumns,
  deviceProfiles,
  devices,
  drawerOpens,
  invoiceDeliveries,
  isReceiptPrinter,
  printers,
  printJobs,
  readTaxpayer,
  sales,
  refunds,
  workingOrders,
} from "@waitron/db";
import type { StagedInvoiceDelivery, Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  MAX_DELIVERY_ATTEMPTS,
  PRINTER_DELETED,
  canResendPrintJob,
  enqueuePrintJob,
  esc,
} from "@waitron/printing";
import type { EscSetting } from "@waitron/printing";
import { profileAllows, readPrinterEquipment, readPrinterRoles } from "@waitron/layouts";
import type { PrinterEquipment, ProfilePrinterRole } from "@waitron/layouts";
import {
  queueCollectionNumber,
  hasOriginalReceiptJob,
  collectionInput,
  withCollectionNumber,
  joinCollectionNumber,
  releaseCollectionNumber,
  numberOnLastOriginal,
} from "./joined-receipt.js";
import { formatOrderNumberSlip } from "./order-number-slip.js";
import { readOrderStateCounts } from "./order-state-counts.js";
import { readReceiptLanguage } from "@waitron/menu";
import { AppError, deviceOrigin, resolveReceiptTrim, type Origin } from "@waitron/shared";
import "./errors.js";
import { formatReceipt, type FormatReceiptInput } from "./receipt-ticket.js";
import { readPrintedGuests } from "./receipt-guests.js";
import { readDeferredPayment } from "./receipt-deferred-payment.js";
import { resolvePrintedLogo } from "./receipt-venue-logo.js";
import { optionalDocument } from "./optional-document.js";
import { printsAsFullInvoice } from "./invoice-typing.js";
import { reserveStagedInvoiceDelivery } from "./invoice-choice-delivery.js";
import {
  expireInvoiceDeliveryClaims,
  reserveInvoiceDelivery,
  type InvoiceDelivery,
} from "./invoice-delivery.js";
import { emailBlockingOriginalReceipt } from "./invoice-print.js";
import { VENUE_SERVICE } from "./modules.js";
import { readVenueAddressAndLine } from "./venue-address.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import type { TillSaleResult } from "./till-sale.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

/** Drawer commands are separate from documents, so printing and resending never open the drawer. */
export const DRAWER_KICK: Uint8Array = esc().kick().bytes();

/** The printers table's own default setting. */
export const DEFAULT_PRINTER: EscSetting = { paperWidth: "80mm", resolution: "180dpi" };

/** One of a device's current printers and the settings it lays documents out for. */
export interface DevicePrinter extends EscSetting {
  id: string;
  hasCashDrawer: boolean;
  /** The device's profile permits `open-cash-drawer` (`profileAllows`). */
  opensDrawer: boolean;
}

export type PrinterLookup = ((
  role: ProfilePrinterRole,
  /** Drawer recording can use an inactive assignment while print jobs use the lookup's default. */
  includeSwitchedOff?: boolean,
) => Promise<DevicePrinter | undefined>) & {
  /** It also resolves switched-off printers, so a job may be queued on the one it returns. */
  readonly whileSwitchedOff?: boolean;
};

/**
 * Do not reuse after changing the device's equipment: its role map is cached. `whileSwitchedOff`
 * also resolves a printer that is switched off, though never a deleted one.
 */
export function printerLookup(
  tx: Transaction,
  origin: Origin,
  { whileSwitchedOff = false }: { whileSwitchedOff?: boolean } = {},
): PrinterLookup {
  let read: ReturnType<typeof readDevicePrinters> | undefined;
  const lookup = async (role: ProfilePrinterRole, includeSwitchedOff = whileSwitchedOff) => {
    read ??= readDevicePrinters(tx, origin);
    const assigned = (await read).get(role);
    return assigned?.active || includeSwitchedOff ? assigned?.printer : undefined;
  };
  return Object.assign(lookup, { whileSwitchedOff });
}

/** Whether the device's profile allows `print-receipt`; false for a device that is not found. */
export async function deviceMayPrintReceipts(q: Transaction, deviceId: string): Promise<boolean> {
  const [profile] = await q
    .select({ formFactor: deviceProfiles.formFactor, capabilities: deviceProfiles.capabilities })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.id, deviceId));
  return (
    profile !== undefined &&
    profileAllows({ ...profile, capabilities: profile.capabilities as string[] }, "print-receipt")
  );
}

/**
 * The device's drawer printer when it may open that drawer: its profile allows the drawer and the
 * printer has one. Otherwise `undefined`, and the automatic paths open nothing.
 */
async function drawerPrinter(
  printers: PrinterLookup,
  includeSwitchedOff?: boolean,
): Promise<DevicePrinter | undefined> {
  const printer = await printers("cash_drawer", includeSwitchedOff);
  if (printer === undefined || !printer.opensDrawer || !printer.hasCashDrawer) return undefined;
  return printer;
}

/** Cash can be put in or taken out by hand while the assigned printer is switched off. */
export function resolveDrawerAssignment(
  printers: PrinterLookup,
): Promise<DevicePrinter | undefined> {
  return drawerPrinter(printers, true);
}

export async function deviceDrawer(tx: Transaction, deviceId: string) {
  const lookup = printerLookup(tx, deviceOrigin(deviceId));
  const assigned = await resolveDrawerAssignment(lookup);
  return {
    drawerPrinterId: assigned?.id ?? null,
    opensDrawer: assigned !== undefined && (await lookup("cash_drawer")) !== undefined,
  };
}

/**
 * The printer the device's receipts resolve to (`readPrinterRoles`) when it is active; `undefined`
 * when it resolves to none, the printer is switched off, or the origin is a job rather than a
 * device. The caller decides what "no printer" means: the hooks enqueue nothing.
 */
export async function resolveReceiptPrinter(
  tx: Transaction,
  origin: Origin,
): Promise<DevicePrinter | undefined> {
  return printerLookup(tx, origin)("receipt");
}

/**
 * As {@link resolveReceiptPrinter}, for the printer whose drawer the device opens: its own drawer
 * choice, else its profile's default, never its receipt printer.
 */
export async function resolveDrawerPrinter(
  tx: Transaction,
  origin: Origin,
): Promise<DevicePrinter | undefined> {
  return printerLookup(tx, origin)("cash_drawer");
}

/** As {@link resolveReceiptPrinter}, for the device's payment slips. */
export async function resolvePaymentSlipPrinter(
  tx: Transaction,
  origin: Origin,
): Promise<DevicePrinter | undefined> {
  return printerLookup(tx, origin)("payment_slip");
}

/** A full invoice's printer: an A4 page printer or a receipt printer. */
export type InvoicePrinter = { kind: "a4" | "receipt"; id: string; name: string };

/**
 * The printer the device's full invoices resolve to: its own choice, else its profile's default.
 * `undefined` when it resolves to none, the printer is switched off, or the origin is not a device;
 * no other printer stands in.
 */
export async function resolveInvoicePrinter(
  tx: Transaction,
  origin: Origin,
): Promise<InvoicePrinter | undefined> {
  if (origin.source !== "device") return undefined;
  const equipment = await readPrinterEquipment(tx, [origin.deviceId], { lists: false });
  return ownInvoicePrinter(equipment, origin.deviceId);
}

/** {@link resolveInvoicePrinter} over equipment already read for `deviceId`. */
export function ownInvoicePrinter(
  equipment: PrinterEquipment,
  deviceId: string,
): InvoicePrinter | undefined {
  const role = equipment.roles.get(deviceId)?.find((state) => state.role === "invoice");
  const printer = role?.resolvedId == null ? undefined : equipment.printers.get(role.resolvedId);
  if (printer === undefined || !printer.active) return undefined;
  return { kind: printer.kind, id: printer.id, name: printer.name };
}

/** Each role's printer, by role, when the device resolves one (see {@link printerLookup}). */
async function readDevicePrinters(
  tx: Transaction,
  origin: Origin,
): Promise<Map<ProfilePrinterRole, { active: boolean; printer: DevicePrinter }>> {
  if (origin.source !== "device") return new Map();
  const roles = await readPrinterRoles(tx, origin.deviceId);
  const ids = roles.flatMap((role) => (role.resolvedId === null ? [] : [role.resolvedId]));
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: printers.id,
      hasCashDrawer: printers.hasCashDrawer,
      active: printers.active,
      ...receiptRollColumns,
      formFactor: deviceProfiles.formFactor,
      capabilities: deviceProfiles.capabilities,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .innerJoin(
      printers,
      and(isReceiptPrinter(), inArray(printers.id, ids), isNull(printers.deletedAt)),
    )
    .where(eq(devices.id, origin.deviceId));
  const byId = new Map(
    rows.map(({ active, formFactor, capabilities, ...printer }) => [
      printer.id,
      {
        active,
        printer: {
          ...printer,
          opensDrawer: profileAllows(
            { formFactor, capabilities: capabilities as string[] },
            "open-cash-drawer",
          ),
        },
      },
    ]),
  );
  return new Map(
    roles.flatMap((role) => {
      const printer = role.resolvedId === null ? undefined : byId.get(role.resolvedId);
      return printer === undefined ? [] : [[role.role, printer] as const];
    }),
  );
}

/** The parts of a sale's receipt the venue prints today. */
export type PrintedVenue = Pick<
  FormatReceiptInput,
  "issuer" | "receipt" | "venueAddress" | "venueAddressLine" | "logo"
>;

/**
 * The taxpayer as issuer, and the current optional trim, address and logo of `departmentId` (none
 * for `null`) in `invoiceLocale`; a printer's test page uses all of it but the issuer.
 * `currentLocale` is the venue's receipt language, read here when not given. `undefined` when there
 * is no taxpayer.
 */
export async function readPrintedVenue(
  tx: Transaction,
  cfg: Pick<TradingContext, "practiceMode">,
  departmentId: string | null,
  printer: EscSetting,
  invoiceLocale: string,
  currentLocale?: string,
): Promise<PrintedVenue | undefined> {
  const taxpayer = await readTaxpayer(tx);
  if (taxpayer === null) {
    return undefined;
  }
  const diagnostic = (event: {
    operation: string;
    code: string;
    receiptId?: 1;
    departmentId?: string;
  }) => console.warn("receipt.optional_read_failed", event);
  const current = currentLocale ?? (await readReceiptLanguage(tx)).locale;
  const department =
    departmentId === null
      ? null
      : await VENUE_SERVICE.readPrintedDepartmentReceipt(
          tx,
          {
            ...cfg,
            receiptLanguages: [...new Set([invoiceLocale, current])],
            receiptDiagnostic: diagnostic,
          },
          departmentId,
          printer.paperWidth,
        );
  const { venue, logo } = await resolvePrintedLogo(tx, department, printer.paperWidth, diagnostic);
  const authored = department?.receipt ?? null;
  const receipt = resolveReceiptTrim(authored, venue, invoiceLocale, current);
  const { venueAddress, venueAddressLine } = await readVenueAddressAndLine(
    tx,
    getCountryPack(taxpayer.country),
  );
  return {
    issuer: { venueName: taxpayer.legalName, nif: taxpayer.taxId },
    receipt,
    venueAddress: authored?.printAddress === true ? venueAddress : [],
    venueAddressLine,
    logo,
  };
}

/** Use the filed issuer where available and the current optional trim, address and logo. */
async function buildReceiptBytes(
  tx: Transaction,
  cfg: Pick<TradingContext, "practiceMode">,
  ticket: TillSaleResult,
  saleId: string,
  duplicate: boolean,
  printer: EscSetting,
  language?: string,
): Promise<Uint8Array | undefined> {
  const departmentId = ticket.receiptHeader?.departmentId ?? null;
  const invoiceLocale = language ?? ticket.locale;
  const venue = await readPrintedVenue(tx, cfg, departmentId, printer, invoiceLocale);
  /* v8 ignore start */
  if (venue === undefined) {
    return undefined;
  }
  /* v8 ignore stop */
  const guests = await readPrintedGuests(tx, saleId);
  const deferredPayment = await readDeferredPayment(tx, saleId);
  return formatReceipt({
    result: ticket,
    ...venue,
    issuer: ticket.issuer ?? venue.issuer,
    receiptHeader: ticket.receiptHeader,
    invoiceLocale,
    namesLocale: ticket.namesLocale ?? ticket.locale,
    printer,
    simulated: cfg.practiceMode,
    simulatedCardPayment: ticket.simulatedCardPayment,
    duplicate,
    ...(guests === undefined ? {} : { guests }),
    ...(deferredPayment === undefined ? {} : { deferredPayment }),
  });
}

/** `undefined` when `printers` resolves no receipt printer or the receipt cannot be built. */
async function resolvePrinterAndReceipt(
  tx: Transaction,
  cfg: OriginConfig,
  ticket: TillSaleResult,
  saleId: string,
  duplicate: boolean,
  printers: PrinterLookup,
  language?: string,
): Promise<{ printer: DevicePrinter; receiptBytes: Uint8Array } | undefined> {
  const printer = await printers("receipt");
  if (printer === undefined) return undefined;
  const receiptBytes = await buildReceiptBytes(
    tx,
    cfg,
    ticket,
    saleId,
    duplicate,
    printer,
    language,
  );
  /* v8 ignore start -- issuer row structurally always present (buildReceiptBytes); degrade, never throw (§5) */
  if (receiptBytes === undefined) return undefined;
  /* v8 ignore stop */
  return { printer, receiptBytes };
}

/** Queues a prepaid order's collection number and reserves the sale's staged email or A4 delivery;
 * says whether it reserved a delivery. */
export async function enqueueSaleReceipt(
  tx: Transaction,
  cfg: OriginConfig,
  ticket: TillSaleResult,
  saleId: string,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
  collectionTicket: "always" | "while-preparing" = "always",
  waitForReceipt = false,
): Promise<boolean> {
  const reserved = await optionalDocument(tx, "enqueueSaleReceipt", saleId, async () => {
    const [sale] = await tx
      .select({ workingOrderId: sales.workingOrderId })
      .from(sales)
      .where(eq(sales.id, saleId));
    if (sale?.workingOrderId != null) {
      const context = await VENUE_SERVICE.findOrderContext(tx, sale.workingOrderId);
      if (
        context?.serviceMode === "prepay" &&
        (collectionTicket === "always" || (await stillPreparing(tx, sale.workingOrderId)))
      ) {
        await enqueueCollectionTicket(
          tx,
          cfg,
          context.zoneId,
          ticket.orderNumber,
          printers,
          waitForReceipt && !printsAsFullInvoice(ticket.invoiceType) ? saleId : undefined,
        );
      }
    }
    return reserveStagedInvoiceDelivery(tx, saleId);
  });
  return reserved === true;
}

async function stillPreparing(tx: Transaction, orderId: string): Promise<boolean> {
  const counts = (await readOrderStateCounts(tx, [orderId])).get(orderId)!;
  return counts.waiting > 0 || counts.held > 0 || counts.unsent > 0;
}

/** A collection number is a separate document, never a fiscal receipt or a drawer command. */
export async function enqueueCollectionTicket(
  tx: Transaction,
  cfg: OriginConfig,
  zoneId: string,
  orderNumber: number,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
  joinSale?: string,
): Promise<void> {
  const policy = await VENUE_SERVICE.resolveSalePolicy(tx, zoneId);
  if (policy.collectionNumber !== "numbered") return;
  const printer = await printers("receipt");
  if (printer === undefined) return;
  await queueCollectionNumber(tx, printer, orderNumber, joinSale);
}

/** A receipt printed again is a document job; the cash drawer has its own audited job. */
export async function enqueueReceiptCopy(
  tx: Transaction,
  cfg: Pick<TradingContext, "practiceMode">,
  ticket: TillSaleResult,
  saleId: string,
  printer: { id: string } & EscSetting,
  language?: string,
  personId?: string,
  receiptCopy = true,
): Promise<{ jobId: string; receiptCopy: boolean } | undefined> {
  const bytes = await buildReceiptBytes(tx, cfg, ticket, saleId, receiptCopy, printer, language);
  if (bytes === undefined) return undefined;
  const reprintDocument = receiptCopy ? undefined : await numberOnLastOriginal(tx, saleId);
  const numbered = withCollectionNumber(reprintDocument, printer, bytes);
  const job = await enqueuePrintJob(tx, printer.id, numbered, null, {
    saleId,
    receiptCopy,
    reprintDocument,
    pageLanguage: language ?? null,
  });
  await enrollExplicitInvoiceReceipt(tx, ticket, saleId, job.jobId, personId);
  return { ...job, receiptCopy };
}

export async function requireReceiptBytes(
  tx: Transaction,
  cfg: Pick<TradingContext, "practiceMode">,
  ticket: TillSaleResult,
  saleId: string,
  duplicate: boolean,
  printer: EscSetting,
  language: string | null,
): Promise<Uint8Array> {
  const bytes = await buildReceiptBytes(
    tx,
    cfg,
    ticket,
    saleId,
    duplicate,
    printer,
    language ?? undefined,
  );
  /* v8 ignore start -- issuer row structurally always present (buildReceiptBytes) */
  if (bytes === undefined) throw new Error("Cannot build a receipt without the taxpayer");
  /* v8 ignore stop */
  return bytes;
}

export type LayOutSaleReceipt = (
  tx: Transaction,
  saleId: string,
  duplicate: boolean,
  printer: EscSetting,
  /** The language chosen at the till, the job's `pageLanguage`; null prints the sale's own. */
  language: string | null,
) => Promise<Uint8Array>;

/** {@link layOutSaleReceipt} over `backend` and `cfg`. */
export function saleReceiptLayout(backend: FiscalBackend, cfg: TradingContext): LayOutSaleReceipt {
  return (tx, saleId, duplicate, printer, language) =>
    layOutSaleReceipt(backend, tx, cfg, saleId, duplicate, printer, language);
}

/** A filed sale's receipt laid out for `printer`, with today's trim, logo and address. */
export async function layOutSaleReceipt(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
  duplicate: boolean,
  printer: EscSetting,
  language: string | null,
  settlement: { justSettled?: boolean } = {},
): Promise<Uint8Array> {
  const ticket = await readTransactionReceipt(backend, tx, cfg, saleId, settlement);
  return requireReceiptBytes(tx, cfg, ticket, saleId, duplicate, printer, language);
}

/**
 * A full invoice printed on a receipt printer: an original or a duplicate as `designation` says,
 * as a document job, so it never opens the drawer, linked to a receipt delivery for `request`.
 */
export async function enqueueInvoiceReceipt(
  tx: Transaction,
  saleId: string,
  printerId: string,
  bytes: Uint8Array,
  designation: "original" | "duplicate",
  {
    requestKey,
    personId,
    pageLanguage = null,
  }: { requestKey?: string; personId: string; pageLanguage?: string | null },
): Promise<InvoiceDelivery> {
  const job = await enqueuePrintJob(tx, printerId, bytes, null, {
    saleId,
    receiptCopy: designation === "duplicate",
    pageLanguage,
  });
  return reserveInvoiceDelivery(tx, saleId, {
    requestKey: requestKey ?? job.jobId,
    personId,
    medium: "receipt",
    printJobId: job.jobId,
    printerChosen: true,
  });
}

async function enrollExplicitInvoiceReceipt(
  tx: Transaction,
  ticket: TillSaleResult,
  saleId: string,
  jobId: string,
  personId: string | null | undefined,
  requestKey = jobId,
  { printerChosen = false }: { printerChosen?: boolean } = {},
): Promise<void> {
  if (!printsAsFullInvoice(ticket.invoiceType) || personId === undefined) return;
  await expireInvoiceDeliveryClaims(tx);
  await reserveInvoiceDelivery(tx, saleId, {
    requestKey,
    personId,
    medium: "receipt",
    printJobId: jobId,
    printerChosen,
  });
}

/**
 * The audited manual drawer open: a `drawer_opens('manual')` row with no sale, and a kick-only job.
 * The caller has already resolved the printer.
 */
export async function enqueueManualDrawerOpen(
  tx: Transaction,
  cfg: OriginConfig,
  printerId: string,
  operatorId: string,
  authorizedBy: string | null,
  viaOverride: boolean,
  id?: string,
): Promise<void> {
  await tx.insert(drawerOpens).values({
    id,
    deviceId: cfg.origin.deviceId,
    printerId,
    personId: operatorId,
    reason: "manual",
    authorizedBy,
    viaOverride,
  });
  await enqueuePrintJob(tx, printerId, DRAWER_KICK, null, { kind: "drawer" });
}

/** A bill's own sale's delivery is its bill's; an advance's is its payment's, even when none.
 * Selected through the joins {@link joinSaleDelivery} adds. */
export const SALE_DELIVERY: SQL<StagedInvoiceDelivery | null> =
  sql`case when ${sales.workingOrderId} is null then ${billPayments.invoiceDelivery} else ${workingOrders.invoiceDelivery} end`.mapWith(
    workingOrders.invoiceDelivery,
  );

/** `query`, reading `sales`, joined to each sale's bill and to an advance's payment. */
export function joinSaleDelivery<T extends SQLiteSelect>(query: T) {
  return query
    .leftJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(billAdvances, eq(billAdvances.advanceSaleId, sales.id))
    .leftJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId));
}

/** The receipt printer the issuing device chose for a full invoice, gone, and the one it went to. */
export type InvoiceFallback = { chosen: string; printer: string };

export type OriginalReceiptPrint =
  | { status: "not_queued" }
  | {
      status: "queued" | "printing" | "failed" | "done";
      jobId: string;
      canRetry: boolean;
      /** Only on a failed original: its printer was deleted, so it will never print there. */
      failureCode?: typeof PRINTER_DELETED;
      fallback?: InvoiceFallback;
      handover?: { personId: string; confirmedAt: string };
    };

/** Transport completion is not confirmation that the customer received the original. */
export async function readOriginalReceiptPrint(
  tx: Transaction,
  saleId: string,
): Promise<OriginalReceiptPrint> {
  return (await readOriginalReceiptPrints(tx, [saleId])).get(saleId)!;
}

export async function readOriginalReceiptPrints(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, OriginalReceiptPrint>> {
  const query = tx
    .select({
      saleId: printJobs.saleId,
      id: printJobs.id,
      status: printJobs.status,
      attempts: printJobs.attempts,
      kind: printJobs.kind,
      lastError: printJobs.lastError,
      handedOverBy: printJobs.handedOverBy,
      handedOverAt: printJobs.handedOverAt,
      printerDeletedAt: printers.deletedAt,
      printerId: printers.id,
      printerName: printers.name,
      recipient: sales.counterpartyTaxId,
      deviceId: sales.deviceId,
      delivery: SALE_DELIVERY,
      emailBlocks: sql<number>`${exists(emailBlockingOriginalReceipt(tx, printJobs.saleId))}`,
    })
    .from(printJobs)
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .innerJoin(sales, eq(sales.id, printJobs.saleId))
    .$dynamic();
  const read = await joinSaleDelivery(query)
    .where(
      and(
        inArray(printJobs.saleId, [...saleIds]),
        eq(printJobs.receiptCopy, false),
        eq(printJobs.kind, "document"),
      ),
    )
    .orderBy(desc(sql`${printJobs}.rowid`));
  const rows = read.map(({ recipient, deviceId, delivery, emailBlocks, ...job }) => {
    const chosen =
      recipient !== null && delivery?.medium === "receipt" && delivery.deviceId === deviceId
        ? (delivery.printerId ?? null)
        : null;
    return { ...job, chosen, emailed: recipient === null && emailBlocks === 1 };
  });
  const bySale = new Map<string, typeof rows>();
  for (const row of rows) {
    const jobs = bySale.get(row.saleId!);
    if (jobs === undefined) bySale.set(row.saleId!, [row]);
    else jobs.push(row);
  }
  const chosenIds = [...new Set(rows.flatMap(({ chosen }) => (chosen === null ? [] : [chosen])))];
  const chosen = new Map(
    chosenIds.length === 0
      ? []
      : (
          await tx
            .select({ id: printers.id, name: printers.name })
            .from(printers)
            .where(and(isReceiptPrinter(), inArray(printers.id, chosenIds)))
        ).map(({ id, name }) => [id, name]),
  );
  return new Map(
    saleIds.map((saleId) => [saleId, originalReceiptOf(bySale.get(saleId) ?? [], chosen)]),
  );
}

/** `jobs` are one sale's original receipt jobs, newest first. */
function originalReceiptOf(
  jobs: readonly {
    id: string;
    status: typeof printJobs.$inferSelect.status;
    attempts: number;
    kind: typeof printJobs.$inferSelect.kind;
    lastError: string | null;
    handedOverBy: string | null;
    handedOverAt: string | null;
    printerDeletedAt: string | null;
    printerId: string;
    printerName: string;
    chosen: string | null;
    emailed: boolean;
  }[],
  chosenNames: ReadonlyMap<string, string>,
): OriginalReceiptPrint {
  // A completed original attempt remains complete even if a later resend fails.
  const job = jobs.find((candidate) => candidate.status === "done") ?? jobs[0];
  if (job === undefined || job.status === "skipped") return { status: "not_queued" };
  const handedOver = jobs.find((candidate) => candidate.handedOverBy !== null);
  const targetDeleted = job.printerDeletedAt !== null;
  const chosen = job.chosen === null ? undefined : chosenNames.get(job.chosen);
  return {
    status: job.status,
    jobId: job.id,
    canRetry: job.status === "failed" && !targetDeleted && !job.emailed && canResendPrintJob(job),
    ...(job.status === "failed" && targetDeleted ? { failureCode: PRINTER_DELETED } : {}),
    ...(chosen !== undefined && job.chosen !== job.printerId
      ? { fallback: { chosen, printer: job.printerName } }
      : {}),
    ...(handedOver
      ? { handover: { personId: handedOver.handedOverBy!, confirmedAt: handedOver.handedOverAt! } }
      : {}),
  };
}

export async function confirmReceiptHandover(
  tx: Transaction,
  saleId: string,
  personId: string,
): Promise<OriginalReceiptPrint> {
  const original = await readOriginalReceiptPrint(tx, saleId);
  if (original.status !== "done") throw new AppError("receipt.not_printed", {});
  if (original.handover !== undefined) return original;
  await tx
    .update(printJobs)
    .set({
      handedOverBy: personId,
      handedOverAt: new Date().toISOString(),
    })
    .where(eq(printJobs.id, original.jobId));
  return readOriginalReceiptPrint(tx, saleId);
}

const waitingOriginal = and(
  eq(printJobs.kind, "document"),
  eq(printJobs.receiptCopy, false),
  eq(printJobs.status, "queued"),
  eq(printJobs.attempts, 0),
  isNull(printJobs.claimedAt),
);

/** The `last_error` of a waiting original {@link refreshWaitingOriginals} could not lay out again. */
export const RECEIPT_OUT_OF_DATE = "receipt.out_of_date";

/**
 * Lays out again each original receipt of the order's sale that no printer has taken or tried,
 * a resend included, so it lists every payment taken before it prints. One that cannot be laid out
 * again gives up where it waits, keeping any invoice delivery waiting on it, so its bytes never
 * print and a resend lays it out again. `justSettled` when the sale was settled in this
 * transaction, as `readReceiptPayments` takes it.
 */
export async function refreshWaitingOriginals(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  settlement: { justSettled?: boolean } = {},
): Promise<void> {
  const waiting = await tx
    .select({
      id: printJobs.id,
      saleId: sales.id,
      pageLanguage: printJobs.pageLanguage,
      printerId: printJobs.printerId,
      document: printJobs.reprintDocument,
      ...receiptRollColumns,
    })
    .from(sales)
    .innerJoin(printJobs, and(eq(printJobs.saleId, sales.id), waitingOriginal))
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .where(eq(sales.workingOrderId, workingOrderId));
  for (const job of waiting) {
    const laidOut = await optionalDocument(tx, "refreshWaitingOriginal", job.saleId, async () => {
      const payload = await layOutSaleReceipt(
        backend,
        tx,
        cfg,
        job.saleId,
        false,
        job,
        job.pageLanguage,
        settlement,
      );
      await tx
        .update(printJobs)
        .set({ payload: withCollectionNumber(job.document, job, payload) })
        .where(and(eq(printJobs.id, job.id), waitingOriginal));
      return true;
    });
    if (laidOut === undefined) {
      await tx
        .update(printJobs)
        .set({
          status: "failed",
          attempts: MAX_DELIVERY_ATTEMPTS,
          lastError: RECEIPT_OUT_OF_DATE,
          reprintDocument: null,
          nextAttemptAt: null,
        })
        .where(and(eq(printJobs.id, job.id), waitingOriginal));
      const input = collectionInput(job.document);
      if (input)
        await optionalDocument(tx, "refreshWaitingOriginal", job.saleId, () =>
          enqueuePrintJob(
            tx,
            job.printerId,
            formatOrderNumberSlip(input, job),
            "collection_ticket",
            { reprintDocument: job.document, whileSwitchedOff: true },
          ),
        );
    }
  }
}

/** An existing original returns "exists" unless a full invoice retry supplies personId, or
 * `exceptMoved` leaves it out. No printer or layout returns "not_queued". */
export async function enqueueOriginalReceipt(
  tx: Transaction,
  cfg: OriginConfig,
  ticket: TillSaleResult,
  saleId: string,
  options: {
    printers?: PrinterLookup;
    personId?: string | null;
    requestKey?: string;
    language?: string;
    printerChosen?: boolean;
    retryInvoice?: boolean;
    exceptMoved?: boolean;
  } = {},
): Promise<"exists" | "not_queued" | { jobId: string; receiptCopy: boolean }> {
  const { personId, requestKey, language, printerChosen } = options;
  const printers = options.printers ?? printerLookup(tx, cfg.origin);
  // The invoice reservation refuses a second active original.
  const retry =
    options.retryInvoice && printsAsFullInvoice(ticket.invoiceType) && personId !== undefined;
  if (!retry && (await hasOriginalReceiptJob(tx, saleId, options.exceptMoved))) return "exists";
  let duplicate = false;
  if (ticket.invoiceType !== "F1") {
    const { medium, status, designation } = invoiceDeliveries;
    const media: ("email" | "receipt")[] = ["email"];
    if (ticket.invoiceType === "R5" && ticket.corrects?.replacement) media.push("receipt");
    const deliveries = await tx
      .select({ medium, status, designation })
      .from(invoiceDeliveries)
      .where(and(eq(invoiceDeliveries.saleId, saleId), inArray(medium, media)));
    const emails = deliveries.filter((d) => d.medium === "email");
    if (emails.some((email) => email.status === "queued" || email.status === "sending"))
      throw new AppError("invoice_delivery.active", {});
    const arrived = printsAsFullInvoice(ticket.invoiceType) ? ["sent"] : ["sent", "unknown"];
    duplicate =
      emails.some((e) => e.designation === "original" && arrived.includes(e.status)) ||
      deliveries.some(
        (d) => d.medium === "receipt" && d.designation === "original" && d.status === "sent",
      );
  }
  const resolved = await resolvePrinterAndReceipt(
    tx,
    cfg,
    ticket,
    saleId,
    duplicate,
    printers,
    language,
  );
  if (!printsAsFullInvoice(ticket.invoiceType)) {
    if (resolved && !duplicate) {
      const joined = await joinCollectionNumber(
        tx,
        saleId,
        resolved.printer,
        resolved.receiptBytes,
        language,
      );
      if (joined) return { ...joined, receiptCopy: false };
    }
    await releaseCollectionNumber(tx, saleId);
  }
  if (resolved === undefined) return "not_queued";
  const job = await enqueuePrintJob(tx, resolved.printer.id, resolved.receiptBytes, null, {
    saleId,
    receiptCopy: duplicate,
    pageLanguage: language ?? null,
    whileSwitchedOff: printers.whileSwitchedOff === true,
  });
  await enrollExplicitInvoiceReceipt(tx, ticket, saleId, job.jobId, personId, requestKey, {
    printerChosen,
  });
  return { jobId: job.jobId, receiptCopy: duplicate };
}

async function enqueueBillDrawer(
  tx: Transaction,
  cfg: OriginConfig,
  billPaymentId: string,
  operatorId: string,
  reason: "bill_payment" | "card_slip",
  printers: PrinterLookup,
): Promise<void> {
  const printer = await drawerPrinter(printers);
  if (printer === undefined) return;
  await tx.insert(drawerOpens).values({
    deviceId: cfg.origin.deviceId,
    printerId: printer.id,
    personId: operatorId,
    reason,
    billPaymentId,
  });
  await enqueuePrintJob(tx, printer.id, DRAWER_KICK, null, { kind: "drawer" });
}

export async function enqueueBillPaymentDrawer(
  tx: Transaction,
  cfg: OriginConfig,
  billPaymentId: string,
  operatorId: string,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
): Promise<void> {
  await enqueueBillDrawer(tx, cfg, billPaymentId, operatorId, "bill_payment", printers);
}

/** A hand-keyed card needs the drawer for its slip even when the payment issues the invoice. */
export async function enqueueBillCardSlipDrawer(
  tx: Transaction,
  cfg: OriginConfig,
  billPaymentId: string,
  operatorId: string,
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
): Promise<void> {
  await enqueueBillDrawer(tx, cfg, billPaymentId, operatorId, "card_slip", printers);
}

export async function enqueueRefundDrawer(
  tx: Transaction,
  cfg: OriginConfig,
  refundId: string,
  operatorId: string,
  authorization: { authorizedBy: string; viaOverride: boolean },
  printers: PrinterLookup = printerLookup(tx, cfg.origin),
  requiresAssignment = false,
): Promise<void> {
  if (cfg.origin.source !== "device" && cfg.origin.source !== "dashboard") return;
  const { deviceId } = cfg.origin;
  const printer = await drawerPrinter(printers);
  if (printer === undefined) {
    if (
      deviceId !== null &&
      requiresAssignment &&
      (await resolveDrawerAssignment(printers)) === undefined
    )
      throw new AppError("drawer.no_printer", { deviceId });
    return;
  }
  const [refund] = await tx
    .update(refunds)
    .set({ drawerOpenedAt: sql`${refunds.completedAt}` })
    .where(
      and(
        eq(refunds.id, refundId),
        eq(refunds.state, "completed"),
        eq(refunds.method, "cash"),
        deviceId === null
          ? and(isNull(refunds.deviceId), eq(refunds.source, "dashboard"))
          : eq(refunds.deviceId, deviceId),
        eq(refunds.nodeId, cfg.nodeId),
        isNull(refunds.drawerOpenedAt),
      ),
    )
    .returning({ saleId: refunds.saleId, billPaymentId: refunds.billPaymentId });
  if (refund === undefined) return;
  await tx.insert(drawerOpens).values({
    deviceId,
    printerId: printer.id,
    personId: operatorId,
    ...(refund.billPaymentId === null
      ? { saleId: refund.saleId, tenderRefundId: refundId, reason: "tender_refund" as const }
      : { billPaymentId: refund.billPaymentId, reason: "bill_refund" as const }),
    ...authorization,
  });
  await enqueuePrintJob(tx, printer.id, DRAWER_KICK, null, {
    kind: "drawer",
    ...(deviceId === null ? { id: refundId } : {}),
    whileSwitchedOff: deviceId === null || printers.whileSwitchedOff === true,
  });
}
