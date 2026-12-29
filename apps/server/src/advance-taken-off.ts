import "./errors.js";
import { and, eq, inArray, isNull, notExists, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  givenUpAdvanceSql,
  invoiceSeries,
  saleLines,
  saleReissues,
  sales,
  saleSettlements,
  saleVoids,
  standingDocumentId,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { SQL_VARIABLE_LIMIT } from "@waitron/store";
import { correctionTargetFor, formatInvoiceNumber, standsAtCents } from "@waitron/core";
import {
  AppError,
  compareDecimal,
  decimal,
  saleId as brandSaleId,
  sumDecimals,
  type ErrorParams,
} from "@waitron/shared";
import { paidOnIssuedBill } from "./bill-payment-rows.js";
import { billReopenRefusal } from "./bill-reopen-state.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { readInvoiceNumber } from "./stored-order-lines.js";

const ZERO = decimal("0.00");
const fullInvoiceSales = alias(sales, "full_invoice_sales");
const fullInvoiceSeries = alias(invoiceSeries, "full_invoice_series");
const reissuedFrom = alias(saleReissues, "reissued_from");

/**
 * The invoice that took an advance off. `saleId` is always the sale holding the money, the
 * bill as printed; `invoiceNumber` may be the number of the full invoice it was since made, whose
 * sale is `reissuedAs`. Money checks read `saleId`: reading the two as one document would let the
 * payment on account be given back twice.
 */
export interface TakenOffBy {
  saleId: string;
  invoiceNumber: string;
  reissuedAs?: string;
}

/** The bill's own sale when `saleId` is the correction that closed a reopening of it, else `saleId`. */
const billSaleOf = (saleId: SQL) => sql`coalesce((select own.id from bill_reopenings reopening
    join sales own on own.working_order_id = reopening.working_order_id
    where reopening.corrective_sale_id = ${saleId}), ${saleId})`;

/**
 * The invoice that took each of the advances `advanceSaleIds` off, by advance: prefer an issuer never
 * taken over, then the box taken over last. Within that box take the earliest sale with a line
 * deducting it, on itself or on a correction that closed a reopening of its bill, that is neither a
 * corrective, nor the invoice of a bill since reopened, whose money, an advance's payment included,
 * moved to the reopened bill, nor that of a bill that gave the advance up to another
 * (`givenUpAdvanceSql`).
 * A corrective, a replacement, and a receipt's credit and full invoice copy that line, so none is
 * the one named; an advance no invoice took off is absent. One read per
 * {@link SQL_VARIABLE_LIMIT} advances.
 */
export async function advancesTakenOff(
  tx: Transaction,
  advanceSaleIds: readonly string[],
): Promise<Map<string, TakenOffBy>> {
  const takenOff = new Map<string, TakenOffBy>();
  for (let start = 0; start < advanceSaleIds.length; start += SQL_VARIABLE_LIMIT) {
    const rows = await tx
      .select({
        advanceId: saleLines.deductsSaleId,
        id: sales.id,
        code: invoiceSeries.code,
        number: sales.invoiceNumber,
        reissuedAs: fullInvoiceSales.id,
        fullInvoiceCode: fullInvoiceSeries.code,
        fullInvoiceNumber: fullInvoiceSales.invoiceNumber,
      })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, billSaleOf(sql`${saleLines.saleId}`)))
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .leftJoin(
        fullInvoiceSales,
        eq(fullInvoiceSales.id, standingDocumentId(sql`${sales.id}`, "invoice")),
      )
      .leftJoin(fullInvoiceSeries, eq(fullInvoiceSeries.id, fullInvoiceSales.seriesId))
      .where(
        and(
          inArray(saleLines.deductsSaleId, advanceSaleIds.slice(start, start + SQL_VARIABLE_LIMIT)),
          isNull(sales.correctsSaleId),
          isNull(sales.creditsSaleId),
          sql`not ${givenUpAdvanceSql(sql`${saleLines.deductsSaleId}`, sql`${sales.workingOrderId}`)}`,
          notExists(
            tx
              .select({ id: reissuedFrom.id })
              .from(reissuedFrom)
              .where(eq(reissuedFrom.invoiceSaleId, sales.id)),
          ),
          notExists(
            tx
              .select({ id: workingOrders.id })
              .from(workingOrders)
              .where(eq(workingOrders.reopenedFrom, sales.workingOrderId)),
          ),
        ),
      )
      .orderBy(
        sql`(select max(taken.rowid) from handover_activations taken
          where taken.source_node_id = ${sales.nodeId}) desc nulls first`,
        sales.issuedAt,
        sales.invoiceNumber,
      );
    for (const row of rows)
      if (!takenOff.has(row.advanceId!))
        takenOff.set(
          row.advanceId!,
          row.reissuedAs === null
            ? { saleId: row.id, invoiceNumber: formatInvoiceNumber(row.code, row.number) }
            : {
                saleId: row.id,
                invoiceNumber: formatInvoiceNumber(row.fullInvoiceCode!, row.fullInvoiceNumber!),
                reissuedAs: row.reissuedAs,
              },
        );
  }
  return takenOff;
}

/**
 * Whether the bill stopped taking the advance off with none of its money given back, as the day
 * close does with an advance larger than the bill, or a bill that gave it up to another: the last
 * reversal of its deduction closed a reopening, and its own receipt still stands above 0.00. A
 * back-out's reversal closes none, and credits that receipt to nothing. True too once the bill takes
 * it off again.
 */
export async function stoppedTakingOff(tx: Transaction, advanceId: string): Promise<boolean> {
  const last = tx.get<{ reopened: number }>(sql`
    select exists(select 1 from bill_reopenings r where r.corrective_sale_id = l.sale_id) as reopened
    from sale_lines l where l.deducts_sale_id = ${advanceId} and l.corrects_line_id is not null
    order by l.rowid desc limit 1`);
  if (last?.reopened !== 1) return false;
  return (await standsAtCents(tx, await correctionTargetFor(tx, brandSaleId(advanceId)))) > 0;
}

/**
 * The money the invoice `finalSaleId`'s own payments still hold, tips aside, once it is paid; while
 * its bill is not fully paid, the money paid on it so far. Such a bill is marked `reopenBill` when
 * its own state lets the till's Reopen bill take it ({@link billReopenRefusal}), even with nothing
 * paid on it, and otherwise `finalNotFullyPaid` once something is.
 */
async function moneyLeftOn(
  tx: Transaction,
  finalSaleId: string,
): Promise<Pick<TakenOffParams, "finalMoneyLeft" | "finalNotFullyPaid" | "reopenBill">> {
  const [sale] = await tx
    .select({
      workingOrderId: sales.workingOrderId,
      settled: saleSettlements.id,
      voided: saleVoids.id,
      partyId: workingOrders.partyId,
    })
    .from(sales)
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
    .leftJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .where(eq(sales.id, finalSaleId));
  if (sale?.settled === null && sale.voided === null && sale.workingOrderId !== null) {
    const paid = await paidOnIssuedBill(tx, sale.workingOrderId);
    const refusal = await billReopenRefusal(
      tx,
      sale.workingOrderId,
      sale.partyId,
      brandSaleId(finalSaleId),
      "either",
    );
    if (refusal === undefined) return { finalMoneyLeft: paid, reopenBill: true };
    return compareDecimal(paid, ZERO) > 0
      ? { finalMoneyLeft: paid, finalNotFullyPaid: true }
      : { finalMoneyLeft: ZERO };
  }
  const refundable = await readRefundableTenders(tx, finalSaleId);
  return {
    finalMoneyLeft: sumDecimals([ZERO, ...refundable.map((row) => decimal(row.appliedRemaining))]),
  };
}

type TakenOffParams = ErrorParams["advance.taken_off_final_invoice"];

/** An advance an invoice took off: {@link refuseTakenOffAdvance}'s refusal's params. */
async function takenOffParams(
  tx: Transaction,
  saleId: string,
): Promise<TakenOffParams | undefined> {
  const final = (await advancesTakenOff(tx, [saleId])).get(saleId);
  if (final === undefined) return undefined;
  return {
    saleId,
    finalSaleId: final.saleId,
    invoiceNumber: final.invoiceNumber,
    ...(await moneyLeftOn(tx, final.saleId)),
  };
}

/**
 * Refuses `advance.taken_off_final_invoice` once an invoice has taken the advance `saleId` off
 * ({@link advancesTakenOff}). A whole credit of that invoice leaves the refusal in place, unless it
 * was Reopen bill's, whose reopened bill takes the advance off again only once printed.
 */
export async function refuseTakenOffAdvance(tx: Transaction, saleId: string): Promise<void> {
  const params = await takenOffParams(tx, saleId);
  if (params !== undefined) throw new AppError("advance.taken_off_final_invoice", params);
}

/**
 * Refuses a plain refund of the advance `saleId`'s money with `tender.refund_of_advance` until an
 * invoice took the advance off, and with {@link refuseTakenOffAdvance}'s refusal from then on: a
 * plain refund corrects neither receipt.
 */
export async function refusePlainRefundOfAdvance(
  tx: Transaction,
  saleId: string,
  params: Omit<ErrorParams["tender.refund_of_advance"], "saleId" | "invoiceNumber">,
): Promise<void> {
  await refuseAdvanceRefund(tx, saleId, "tender.refund_of_advance", params);
}

type AdvanceRefundCode = "tender.refund_of_advance" | "bill.refund_of_advance";

/**
 * Refuses a refund of the advance `saleId`'s money: {@link refuseTakenOffAdvance}'s refusal while it
 * refuses, else `code`, naming the advance and its invoice number.
 */
export async function refuseAdvanceRefund<C extends AdvanceRefundCode>(
  tx: Transaction,
  saleId: string,
  code: C,
  params: Omit<ErrorParams[C], "saleId" | "invoiceNumber">,
): Promise<never> {
  await refuseTakenOffAdvance(tx, saleId);
  return refuseNamingAdvance(tx, saleId, code, params);
}

/** Refuses `code`, naming the advance `saleId` and its invoice number. */
async function refuseNamingAdvance<C extends AdvanceRefundCode>(
  tx: Transaction,
  saleId: string,
  code: C,
  params: Omit<ErrorParams[C], "saleId" | "invoiceNumber">,
): Promise<never> {
  const invoiceNumber = await readInvoiceNumber(tx, brandSaleId(saleId));
  throw new AppError<AdvanceRefundCode>(code, {
    ...params,
    saleId,
    invoiceNumber,
  } as ErrorParams[C]);
}
