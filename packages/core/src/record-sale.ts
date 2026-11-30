import { saleLineRows } from "./sale-line-rows.js";
// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { eq } from "drizzle-orm";
import { insertInChunks, allocateInvoiceNumber, invoiceSeries, saleLines } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  isCalendarDate,
  localCalendarDate,
  percentOf,
  stringToCents,
  sumDecimals,
} from "@waitron/shared";
import type {
  Decimal,
  NodeId,
  SaleId,
  SaleOrigin,
  SeriesId,
  WorkingOrderId,
} from "@waitron/shared";
import type {
  Counterparty,
  FiscalBackend,
  FiscalRecordRef,
  SaleForFiscalRecord,
  TrustedClock,
  VatBreakdownLine,
} from "@waitron/fiscal";
import type { RecordSaleLine } from "./sale-line.js";
import { insertSale } from "./insert-sale.js";
import { recordIncident } from "./incidents.js";
import type { IncidentSeverity } from "./incidents.js";
import { settleSale } from "./settle-sale.js";
import { refuseOverSimplifiedLimit } from "./simplified-limit.js";
import { checkedCounterparty, requireRecipientAddress } from "./counterparty.js";
import { requireTaxpayerDomicile } from "./correction-eligibility.js";

export type { RecordSaleLine };

export interface RecordSaleTender {
  method: string;
  amount: string;
  /** Cash handed over before change, separate from the settled amount. */
  cashTendered?: string | null;
  /** The payer's gratuity on THIS tender: non-taxable, on no invoice, and part of `amount`, never
   * on top of it (`tip_amount <= amount`). */
  tipAmount: string;
  /** `null` means the payment has not completed. Nothing is settled until every one is set. */
  settledAt: Date | null;
}

export interface SaleReceiptFacts {
  guestCount: number | null;
  departmentId: string | null;
  tradingName: string;
  printsTradingName: boolean;
}

export interface RecordSaleInput {
  /** Where the sale came from, written to `sales.source` and `sales.device_id`; its incidents name
   * it too. */
  origin: SaleOrigin;
  operationDescription: string;
  /** The node that chains the sale. The named series must belong to it. */
  nodeId: NodeId;
  seriesId: SeriesId;
  /** A named recipient files a full invoice; absent means a simplified invoice. */
  counterparty?: Counterparty | null;
  /** Customer's postal address at issuance, separate from the fiscal counterparty identity. */
  recipientAddress?: string | null;
  /**
   * The parked working order this sale is filed from, written to `sales.working_order_id`, which
   * is unique (the sale-idempotency key) and a foreign key onto `working_orders`.
   */
  workingOrderId?: WorkingOrderId;
  locale: string;
  invoiceLocales: string[];
  /** The taxable total, excluding the tip. Supplied rather than re-derived from `lines`: it is the
   * figure the till displayed and the customer paid against. */
  total: string;
  lines: RecordSaleLine[];
  /** A caller-supplied VAT breakdown (e.g. `@waitron/menu`'s gross-inclusive figures), handed
   * to the fiscal backend at the cent, and refused with `sale.total_mismatch` unless it sums to
   * `total` both as given and at the cent. Derived from `lines` by `deriveVatBreakdown` when
   * absent. */
  vatBreakdown?: VatBreakdownLine[];
  clock: TrustedClock;
  /**
   * `immediate` hands its tenders to `settleSale` in the same transaction, so pay-first cannot
   * drift from the deferred path. `deferred` records the invoice with no tender and no settlement,
   * to be settled later by `settleSale`.
   */
  settlement: { kind: "immediate"; tenders: RecordSaleTender[] } | { kind: "deferred" };
  /** The operator who rang the sale, for attribution. */
  operatorId?: string;
  receipt?: SaleReceiptFacts;
  /** The venue calendar day the sale happened, `YYYY-MM-DD`. */
  operationDate?: string;
}

/**
 * The `NumSerieFactura`-shaped identity, series code and counter joined by `/`, exported so a
 * receipt can render the same "A/1" the fiscal record carries.
 */
export function formatInvoiceNumber(code: string, number: number): string {
  return `${code}/${number}`;
}

/** An amount at the cent, as a money column stores it: "1.005" is "1.01". */
export function atCents(amount: string): Decimal {
  return centsToDecimal(stringToCents(amount));
}

/** Refuses with `sale.total_mismatch` a breakdown whose bases and taxes do not sum to `total`. */
export function assertSumsTo(breakdown: readonly VatBreakdownLine[], total: Decimal): void {
  const breakdownTotal = sumDecimals(breakdown.flatMap((g) => [g.base, g.tax]));
  if (compareDecimal(breakdownTotal, total) !== 0) {
    throw new AppError("sale.total_mismatch", { declaredTotal: total, breakdownTotal });
  }
}

/**
 * Groups `lines` by `vatRate` and derives each group's tax from its summed base: VAT is reported
 * per rate, not per line. Each base is the `lineTotal` at the cent, as `saleLineRows` stores it.
 */
function buildVatBreakdown(lines: readonly RecordSaleLine[]): VatBreakdownLine[] {
  const bases = new Map<Decimal, Decimal>();
  for (const line of lines) {
    const rate = decimal(line.vatRate);
    const base = atCents(line.lineTotal);
    const existing = bases.get(rate);
    bases.set(rate, existing === undefined ? base : addDecimal(existing, base));
  }
  return [...bases.entries()].map(([rate, base]) => ({
    rate,
    base,
    tax: percentOf(base, rate),
  }));
}

/**
 * The breakdown derived from `lines`, refused with `sale.total_mismatch` when a line total is past
 * the cent and the breakdown does not sum to `total` at the cent: rounding each line on its own can
 * move the sum, and a chained record that disagrees with its own total cannot be repaired. With
 * every line total at the cent, rounding moves no base and the breakdown is not checked, whatever
 * the total: its sum is at the cent, so a total past the cent never equalled it as typed either.
 */
export function deriveVatBreakdown(
  total: string,
  lines: readonly RecordSaleLine[],
): VatBreakdownLine[] {
  const breakdown = buildVatBreakdown(lines);
  const linePastTheCent = lines.some(
    (line) => compareDecimal(decimal(line.lineTotal), atCents(line.lineTotal)) !== 0,
  );
  if (linePastTheCent) assertSumsTo(breakdown, atCents(total));
  return breakdown;
}

/**
 * Takes a transaction rather than a database: the sale rows and the fiscal write must commit or
 * roll back together, and the caller commits.
 */
export async function recordSale(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordSaleInput,
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  return writeSale(tx, backend, input);
}

/** What makes a sale a credit: the receipt its row credits, and the sale filed as credited, that
 * receipt or its replacement. */
export interface SaleCredit {
  creditsSaleId: SaleId;
  creditedSaleId: SaleId;
}

/** `recordSale`'s write; with `credit`, written as that credit and filed through
 * `backend.recordCredit`, which the caller has checked the regime has. */
export async function writeSale(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordSaleInput,
  credit?: SaleCredit,
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  // Stored and filed at the cent, so the row and the fiscal record cannot hold different amounts.
  const totalCents = stringToCents(input.total);
  const total = centsToDecimal(totalCents);
  const counterparty =
    input.counterparty == null ? null : checkedCounterparty(backend, input.counterparty);

  // Checked before anything is written: a breakdown that disagrees with the total would chain a
  // record that cannot be repaired. A supplied one is checked as given and again at the cent,
  // where rounding each amount on its own can move the sum; a derived one only when a line total is
  // past the cent (`deriveVatBreakdown`).
  // This is a caller-precondition failure, not a fiscal condition.
  let vatBreakdown: VatBreakdownLine[];
  if (input.vatBreakdown === undefined) {
    vatBreakdown = deriveVatBreakdown(input.total, input.lines);
  } else {
    vatBreakdown = input.vatBreakdown.map((g) => ({
      rate: g.rate,
      base: atCents(g.base),
      tax: atCents(g.tax),
    }));
    assertSumsTo(input.vatBreakdown, decimal(input.total));
    assertSumsTo(vatBreakdown, total);
  }

  if (counterparty === null) {
    refuseOverSimplifiedLimit(
      backend.simplifiedInvoiceLimit,
      sumDecimals(vatBreakdown.flatMap((g) => [g.base, g.tax])),
    );
  }

  // Verification must run against exactly the state this transaction is about to extend; one
  // write transaction runs on the venue file at a time (`withTransaction`,
  // packages/db/src/tenancy.ts).
  const verification = await backend.checkIntegrity(tx, input.nodeId);
  // A failed stored-predecessor check records an incident without refusing the new sale.
  //
  // One incident per failed check, carrying every issue in `params.issues`, and recorded once
  // `saleId` exists so the incident names the receipt the customer holds.
  const pending: Array<{ error: AppError; severity: IncidentSeverity }> = [];
  if (verification.issues.length > 0) {
    pending.push({
      error: new AppError("chain.verification_failed", {
        deviceId: input.origin.deviceId,
        issues: verification.issues.map((issue) => ({
          issueCode: issue.code,
          recordId: issue.recordId ?? null,
          issueParams: issue.params,
        })),
      }),
      severity: "error",
    });
  }

  const [series] = await tx
    .select({
      code: invoiceSeries.code,
      nodeId: invoiceSeries.nodeId,
      purpose: invoiceSeries.purpose,
      retiredAt: invoiceSeries.retiredAt,
    })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, input.seriesId));

  if (series === undefined) {
    throw new AppError("sale.series_not_found", {
      seriesId: input.seriesId,
    });
  }
  if (series.nodeId !== input.nodeId) {
    throw new AppError("sale.series_wrong_node", {
      seriesId: input.seriesId,
      expected: series.nodeId,
      actual: input.nodeId,
    });
  }
  const expectedPurpose = counterparty === null ? "standard" : "full";
  if (series.purpose !== expectedPurpose) {
    throw new AppError("sale.series_wrong_purpose", {
      seriesId: input.seriesId,
      expected: expectedPurpose,
      actual: series.purpose,
    });
  }
  if (series.retiredAt !== null) {
    throw new AppError("sale.series_retired", {
      seriesId: input.seriesId,
      retiredAt: series.retiredAt.toISOString(),
    });
  }

  if (counterparty !== null) requireRecipientAddress(input.recipientAddress);

  const taxpayerDomicile = counterparty === null ? null : await requireTaxpayerDomicile(tx);

  const invoiceNumber = await allocateInvoiceNumber(tx, input.seriesId);

  // One clock reading for the whole transaction, so the sale and its fiscal record carry the
  // same timestamp for one event.
  const now = input.clock.now();

  const issueDay = localCalendarDate(now.instant, now.offsetMinutes);
  const supplyDay =
    input.operationDate !== undefined &&
    isCalendarDate(input.operationDate) &&
    input.operationDate < issueDay
      ? input.operationDate
      : null;

  // A degraded clock warns; it never blocks the sale.
  if (now.warning) {
    pending.push({ error: now.warning, severity: "warning" });
  }

  // `vat_breakdown` stores the same breakdown filed below, as decimal
  // strings, not cent counts.
  const saleId = await insertSale(tx, {
    source: input.origin.source,
    deviceId: input.origin.deviceId,
    nodeId: input.nodeId,
    seriesId: input.seriesId,
    vatBreakdown,
    workingOrderId: input.workingOrderId ?? null,
    invoiceNumber,
    issuedAt: now.instant.toISOString(),
    issuedOffsetMinutes: now.offsetMinutes,
    total: totalCents,
    locale: input.locale,
    invoiceLocales: input.invoiceLocales,
    fiscalBackend: backend.id,
    fiscalState: "recorded",
    counterpartyTaxId: counterparty?.taxId ?? null,
    counterpartyLegalName: counterparty?.legalName ?? null,
    counterpartyCountryCode: counterparty?.countryCode ?? null,
    counterpartyIdentifierType: counterparty?.identifierType ?? null,
    counterpartyIdentifierCountryCode: counterparty?.identifierCountryCode ?? null,
    counterpartyAddress: counterparty === null ? null : (input.recipientAddress ?? null),
    taxpayerDomicile,
    operatorId: input.operatorId ?? null,
    receiptGuestCount: input.receipt?.guestCount,
    receiptDepartmentId: input.receipt?.departmentId,
    receiptTradingName: input.receipt?.tradingName,
    receiptPrintsTradingName: input.receipt?.printsTradingName,
    supplyDay,
    ...(credit === undefined ? {} : { creditsSaleId: credit.creditsSaleId }),
  });

  // On this same transaction, so an incident never commits for a sale that rolls back.
  for (const incident of pending) {
    await recordIncident(tx, {
      origin: input.origin,
      saleId,
      detectedAt: now.instant,
      ...incident,
    });
  }

  await insertInChunks(tx, saleLines, saleLineRows(saleId, input.lines));

  if (input.settlement.kind === "immediate") {
    // Before filing: a shortfall or an unsettled tender throws here and the whole
    // transaction, the allocated number included, rolls back with nothing chained.
    await settleSale(tx, { saleId, tenders: input.settlement.tenders });
  }

  const descriptionOfOperation = input.operationDescription;

  // The module builds the fiscal record behind this one call; this package never touches a
  // module's tables.
  const sale: SaleForFiscalRecord = {
    origin: input.origin,
    nodeId: input.nodeId,
    saleId,
    seriesId: input.seriesId,
    seriesCode: series.code,
    invoiceNumber,
    issuedAt: now.instant,
    offsetMinutes: now.offsetMinutes,
    descriptionOfOperation,
    total,
    vatBreakdown,
    counterparty,
  };
  const filing = supplyDay === null ? [] : [{ operationDate: supplyDay }];
  const fiscal =
    credit === undefined
      ? await backend.recordSale(tx, sale, ...filing)
      : await backend.recordCredit!(tx, sale, {
          creditedSaleId: credit.creditedSaleId,
          ...filing[0],
        });

  return { saleId, fiscal };
}
