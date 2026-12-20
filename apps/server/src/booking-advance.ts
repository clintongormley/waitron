import "./errors.js";
import { eq } from "drizzle-orm";
import { diningTables, type Transaction } from "@waitron/db";
import { recordSale, withIssuanceTransaction } from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import { prepareIssueClock, type FiscalBackend, type TrustedClock } from "@waitron/fiscal";
import type {
  BookingAdvanceServices,
  DescribedAdvance,
  IssueBookingAdvanceRequest,
} from "@waitron/module";
import type { Logger } from "@waitron/server-kit";
import { AppError, centsToDecimal, jobOrigin, localCalendarDate } from "@waitron/shared";
import { advancesLeftWaiting, currentDocuments } from "./booking-advance-left.js";
import { paymentOnAccountLines } from "./bill-advances.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import { selectOrderInvoice } from "./invoice-selection.js";
import { creditBookingAdvances } from "./booking-advance-outcome.js";
import { pinnedAt } from "./issue-moment.js";
import { VENUE_SERVICE } from "./modules.js";
import { receiptDayNumeric } from "./receipt-dates.js";
import { readTradingNameHeader } from "./receipt-guests.js";
import { readSaleOperationDescription } from "./sale-operation-description.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import { saleLanguageFor } from "./venue-locale.js";
import { recipientColumns } from "./working-order-invoice.js";

export interface BookingAdvanceDeps {
  admission: TradingAdmission;
  backend: FiscalBackend;
  clock: TrustedClock;
  log?: Logger;
  /** Whether this box can send invoice email now; absent, it cannot. */
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
}

function bookingLineText(locale: string, req: IssueBookingAdvanceRequest): string {
  return receiptLabelsFor(locale)
    .paymentOnAccountForBooking.replace("{date}", () => receiptDayNumeric(req.bookingDate, locale))
    .replace("{guests}", () => String(req.partySize));
}

/** The receipt's department and heading: the table's zone's, else the venue's default department's. */
async function receiptFacts(tx: Transaction, tableId: string | null) {
  if (tableId !== null) {
    const [table] = await tx
      .select({ zoneId: diningTables.zoneId })
      .from(diningTables)
      .where(eq(diningTables.id, tableId));
    if (table !== undefined) return VENUE_SERVICE.saleReceiptHeader(tx, table.zoneId);
  }
  const departmentId = await VENUE_SERVICE.receiptDefaultDepartment(tx);
  if (departmentId === null) return { departmentId, tradingName: "", printsTradingName: false };
  const header = await readTradingNameHeader(tx, departmentId);
  return {
    departmentId,
    tradingName: header!.tradingName,
    printsTradingName: header!.printTradingName,
  };
}

/**
 * A booking's payment before its day: one line of `amount` at the dine-in rate of the day it
 * arrived, filed from the dashboard with that day as its operation date, settled by one `other`
 * tender at the recording moment.
 */
export async function issueBookingAdvance(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  req: IssueBookingAdvanceRequest,
): Promise<{ saleId: string }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const reading = clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  deps.backend.assertRecordableAt(reading);
  if (req.receivedOn > localCalendarDate(reading.instant, reading.offsetMinutes)) {
    throw new AppError("management.request_invalid", { field: "receivedOn" });
  }

  const language = await saleLanguageFor(tx, undefined, {
    log: deps.log,
    workingOrderId: req.bookingId,
  });
  const priced = await paymentOnAccountLines(
    tx,
    (locale) => bookingLineText(locale, req),
    language.invoiceLocales,
    req.amount,
    req.receivedOn,
  );
  const recipient = req.invoice.kind === "full" ? req.invoice.recipient : null;
  const invoice = await selectOrderInvoice(tx, deps.backend, cfg, req.bookingId, req.amount, {
    invoiceType: recipient === null ? "F2" : "F1",
    ...recipientColumns(recipient),
    receiptLocale: null,
  });
  const receipt = await receiptFacts(tx, req.tableId);
  const configured = await readSaleOperationDescription(tx, cfg, {
    kind: "department",
    departmentId: receipt.departmentId,
  });
  const { saleId } = await recordSale(tx, deps.backend, {
    receipt: { ...receipt, guestCount: null },
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    ...invoice.sale,
    operationDescription: configured === "" ? "" : bookingLineText("es-ES", req),
    ...language,
    total: priced.total,
    lines: priced.lines,
    vatBreakdown: priced.vatBreakdown,
    clock: pinnedAt(clock, reading),
    operatorId: req.operatorId,
    operationDate: req.receivedOn,
    settlement: {
      kind: "immediate",
      tenders: [
        {
          method: "other",
          amount: req.amount,
          tipAmount: "0.00",
          cashTendered: null,
          settledAt: reading.instant,
        },
      ],
    },
  });
  return { saleId };
}

/** Each advance by its current document: a ticket made a full invoice reads as that invoice. */
export async function describeAdvances(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<DescribedAdvance[]> {
  if (saleIds.length === 0) return [];
  const byId = await currentDocuments(tx, saleIds);
  const waiting = await advancesLeftWaiting(tx, saleIds);
  return saleIds.map((saleId) => {
    const row = byId.get(saleId)!;
    return {
      saleId,
      documentSaleId: row.documentSaleId,
      invoiceNumber: row.invoiceNumber,
      issuedOn: localCalendarDate(new Date(row.issuedAt), row.offset),
      total: centsToDecimal(row.total),
      kind: row.kind,
      waiting: waiting.has(saleId),
      left: waiting.get(saleId) ?? null,
    };
  });
}

/** Core's booking-payment verbs, filed from the dashboard under `cfg` as it reads at each call. */
export function bookingAdvanceServices(
  cfg: TradingContext,
  deps: BookingAdvanceDeps,
): BookingAdvanceServices {
  return {
    withIssuance: (db, fn) => withIssuanceTransaction(db, fn, deps.log),
    issueBookingAdvance: (tx, req) =>
      issueBookingAdvance(tx, deps, { ...cfg, origin: jobOrigin("dashboard") }, req),
    describeAdvances,
    creditBookingAdvances: (tx, req) =>
      creditBookingAdvances(tx, deps, { ...cfg, origin: jobOrigin("dashboard") }, req),
    emailBookingAdvance: async (tx, saleId, req) => {
      const document = (await currentDocuments(tx, [saleId])).get(saleId)!;
      return requestEmailDelivery(tx, document.documentSaleId, {
        ...req,
        transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
      });
    },
  };
}
