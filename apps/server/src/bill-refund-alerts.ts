import { eq, sql } from "drizzle-orm";
import {
  billPayments,
  incidents,
  sales,
  standingDocumentId,
  withTransaction,
  type Database,
  type refunds,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { AppError, centsToDecimal, jobOrigin, readOrigin, saleId } from "@waitron/shared";
import type { Decimal, Origin } from "@waitron/shared";
import { collectionRefundsOwed, excessRefunds, readRefundCoverage } from "./closed-bill-money.js";
import { openAlert } from "./correction-incidents.js";
import {
  advancesGivenBack,
  advancesUsedTwice,
  correctedByBothBoxes,
  differsUnsaid,
  issuedByBothBoxes,
} from "./taken-over-correction.js";
import "./errors.js";

type RefundRow = typeof refunds.$inferSelect;

/** What a refund gives back: its applied money and its tip. */
export const refundAmountOf = (refund: RefundRow): Decimal =>
  centsToDecimal(refund.appliedAmount + refund.tipAmount);

export function raiseRefundOutcomeConflict(
  tx: Transaction,
  refund: RefundRow,
  workingOrderId: string,
  providerRefundRef: string | null,
  now: Date,
  origin: Origin,
): Promise<boolean> {
  return recordIncidentOnce(tx, {
    origin,
    error: new AppError("payment.refund_outcome_conflict", {
      refundId: refund.id,
      billPaymentId: refund.billPaymentId!,
      workingOrderId,
      amount: refundAmountOf(refund),
      providerRefundRef,
    }),
    severity: "error",
    detectedAt: now,
  });
}

/** Raised by the payment check alone, which finds a refund still pending after an hour. */
export function raiseRefundUnresolved(
  tx: Transaction,
  refund: RefundRow,
  workingOrderId: string,
  now: Date,
): Promise<boolean> {
  return recordIncidentOnce(tx, {
    origin: jobOrigin("payment_check"),
    error: new AppError("payment.refund_unresolved", {
      refundId: refund.id,
      billPaymentId: refund.billPaymentId!,
      workingOrderId,
      amount: refundAmountOf(refund),
      pendingSince: refund.createdAt,
    }),
    severity: "warning",
    detectedAt: now,
  });
}

export function raiseTenderRefundConflict(
  tx: Transaction,
  refund: typeof refunds.$inferSelect,
  providerRefundRef: string | null,
  now: Date,
): Promise<boolean> {
  return recordIncidentOnce(tx, {
    origin: readOrigin(refund.source, refund.deviceId),
    saleId: saleId(refund.saleId!),
    error: new AppError("payment.tender_refund_outcome_conflict", {
      refundId: refund.id,
      saleId: refund.saleId!,
      tenderId: refund.tenderId!,
      amount: centsToDecimal(refund.appliedAmount + refund.tipAmount),
      providerRefundRef,
    }),
    severity: "error",
    detectedAt: now,
  });
}

export async function raisePendingRefundUnresolved(
  tx: Transaction,
  refund: typeof refunds.$inferSelect,
  now: Date,
): Promise<boolean> {
  if (refund.billPaymentId !== null) {
    const [parent] = await tx
      .select({ workingOrderId: billPayments.workingOrderId })
      .from(billPayments)
      .where(eq(billPayments.id, refund.billPaymentId));
    return raiseRefundUnresolved(tx, refund, parent!.workingOrderId, now);
  }
  return recordIncidentOnce(tx, {
    origin: jobOrigin("payment_check"),
    saleId: saleId(refund.saleId!),
    error: new AppError("payment.tender_refund_unresolved", {
      refundId: refund.id,
      saleId: refund.saleId!,
      tenderId: refund.tenderId!,
      amount: centsToDecimal(refund.appliedAmount + refund.tipAmount),
      pendingSince: refund.createdAt,
    }),
    severity: "warning",
    detectedAt: now,
  });
}

/** Its open alert is the mark that nobody has decided what a refund found at the provider was for.
 * The money stays on a bill's first sale; the alert names the invoice the bill stands on when raised. */
export function raiseRefundFound(
  tx: Transaction,
  refund: RefundRow,
  orderId: string,
  now: Date,
): Promise<boolean> {
  type Row = { order: number; code: string | null; number: number; receipt: number };
  const { order, code, number, receipt } = tx.get<Row>(sql`
    select o.order_number as "order", i.code, s.invoice_number as number,
      s.counterparty_tax_id is null as receipt
    from working_orders o left join sales s
      on s.id = coalesce(${standingDocumentId(sql`${refund.saleId}`, "invoice")}, ${refund.saleId})
    left join invoice_series i on i.id = s.series_id where o.id = ${orderId}`)!;
  return recordIncidentOnce(tx, {
    origin: jobOrigin("payment_check"),
    ...(refund.saleId === null ? { workingOrderId: orderId } : { saleId: saleId(refund.saleId) }),
    error: new AppError("bill.refund_found", {
      foundRefundId: refund.id,
      provider: refund.provider!,
      amount: refundAmountOf(refund),
      orderId,
      orderNumber: order,
      ...(code === null ? {} : { invoice: formatInvoiceNumber(code, number) }),
      ...(code === null ? {} : receipt ? { receipt: true } : { fullInvoice: true }),
    }),
    severity: "warning",
    detectedAt: now,
  });
}

/** Checked after every failed refund, not only one that sees the return: the return may have been
 * seen before the order was cancelled. One fixed origin keeps a guest's and staff's attempts to one alert. */
export async function raiseCollectionReturned(
  tx: Transaction,
  refund: RefundRow,
  now: Date,
): Promise<void> {
  if (refund.saleId === null) return;
  const [sale] = await tx
    .select({ orderId: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, refund.saleId));
  const [owing] = sale?.orderId ? collectionRefundsOwed(tx, sale.orderId) : [];
  if (owing?.returned == null) return;
  await recordIncidentOnce(tx, {
    origin: jobOrigin("payment_check"),
    saleId: saleId(refund.saleId),
    error: new AppError("bill.collection_refunded_elsewhere", {
      orderId: owing.orderId,
      orderNumber: owing.orderNumber,
      amount: centsToDecimal(owing.returned),
    }),
    severity: "warning",
    detectedAt: now,
  });
}

/** Closes the alert once completed refunds, an old box's included, reach the whole payment. */
export async function closeCollectionReturned(db: Database, now: Date): Promise<void> {
  const settled = async (tx: Transaction) =>
    (await openAlert(tx, "bill.collection_refunded_elsewhere", incidents.saleId)).filter(
      ({ params }) => collectionRefundsOwed(tx, params.orderId as string).length === 0,
    );
  if ((await settled(db)).length === 0) return;
  await withTransaction(db, async (tx) => {
    for (const { id } of await settled(tx))
      await markIncidentHandled(tx, { id, personId: null, handledAt: now });
  });
}

/** Closes the alert once the bill's corrections, or money paid again, make up for its uncorrected
 * refunds. One still waiting keeps it open, unless it is all tip; a failed one does not count. */
export async function closeReturnedRefundCorrected(db: Database, now: Date): Promise<void> {
  const alerts = sql`select id, sale_id as sale from incidents
    where code = 'bill.returned_refund_uncorrected' and acknowledged_at is null`;
  const settled = (tx: Transaction) =>
    tx.all<{ id: string; sale: string }>(alerts).filter(({ sale }) => {
      const made = tx.all<{ id: string; applied: number }>(sql`select id, applied_amount as applied
        from refunds where sale_id = ${sale} and state <> 'failed'
          and id not in (select tender_refund_id from invoice_correction_refunds)`);
      const coverage = readRefundCoverage(tx, made);
      return made.every(({ id, applied }) => coverage.get(id)!.covered >= applied);
    });
  if (settled(db).length === 0) return;
  await withTransaction(db, async (tx) => {
    for (const { id } of settled(tx))
      await markIncidentHandled(tx, { id, personId: null, handledAt: now });
  });
}

type Corrected = ReturnType<typeof correctedByBothBoxes>[number];

function raiseOnReceipt(
  tx: Transaction,
  row: Corrected,
  detectedAt: Date,
  excess?: { amount: number; paymentId: string },
) {
  const invoice = formatInvoiceNumber(row.code, row.number);
  const facts = { invoice, receipt: Boolean(row.receipt) };
  const params = { ...facts, ...(row.orderId ? { orderId: row.orderId } : {}) };
  const error = excess
    ? new AppError("bill.excess_refund", {
        ...params,
        amount: centsToDecimal(excess.amount),
        paymentId: excess.paymentId,
      })
    : new AppError("bill.corrected_twice", params);
  const alert = { origin: jobOrigin("payment_check"), saleId: saleId(row.filed), error };
  return recordIncidentOnce(tx, { ...alert, severity: "error", detectedAt });
}

export async function raiseCorrectedTwice(db: Database, now: Date): Promise<void> {
  if (!db.get(sql`select 1 from handover_activations limit 1`)) return;
  const raise = async (filed: string, error: AppError, severity: "error" | "warning" = "error") => {
    const alert = { origin: jobOrigin("payment_check"), saleId: saleId(filed), error };
    await withTransaction(db, async (tx) => {
      await recordIncidentOnce(tx, { ...alert, severity, detectedAt: now });
      if (!("sameSale" in error.params)) return;
      const said = tx.all<{ id: string }>(sql`select i.id from returned_sale_bills back
        join returned_sale_bills other on other.working_order_id = back.working_order_id
        join incidents i on i.sale_id = other.sale_id
        where back.sale_id = ${filed} and i.code = 'handover.payment_difference'`);
      for (const { id } of said)
        await markIncidentHandled(tx, { id, personId: null, handledAt: now });
    });
  };
  for (const row of issuedByBothBoxes(db)) {
    const error = new AppError("bill.corrected_twice", {
      [row.event]: true,
      ...(row.orderId ? { orderId: row.orderId } : {}),
      original: formatInvoiceNumber(row.originalCode, row.originalNumber),
      returned: formatInvoiceNumber(row.returnedCode, row.returnedNumber),
      standing: formatInvoiceNumber(row.standingCode, row.standingNumber),
    });
    await raise(row.filed, error);
  }
  for (const { id } of differsUnsaid(db))
    await raise(id, new AppError("handover.payment_difference", {}), "warning");
  for (const row of correctedByBothBoxes(db))
    await withTransaction(db, (tx) => raiseOnReceipt(tx, row, now));
}

/** A payment refunded by still more ends its open alert, whose amount is too small by now. */
export async function raiseExcessRefunds(db: Database, now: Date): Promise<void> {
  for (const { excess: amount, paymentId, ...row } of excessRefunds(db))
    await withTransaction(db, async (tx) => {
      const [open] = await openAlert(tx, "bill.excess_refund", row.filed);
      if (open?.params.paymentId === paymentId)
        await markIncidentHandled(tx, { id: open.id, personId: null, handledAt: now });
      await raiseOnReceipt(tx, row, now, { amount, paymentId });
    });
}

/** Ends once `read` no longer finds the bill, and can then be raised again. While open, or once a person
 * marked it handled, its amount is said once: only a larger one ends the open alert and is raised again. */
export async function raiseAdvancesElsewhere(
  db: Database,
  now: Date,
  code: "bill.advance_used_twice" | "bill.advance_given_back",
): Promise<void> {
  if (!db.get(sql`select 1 from handover_activations limit 1`)) return;
  const read = (tx: Transaction) => {
    const found = (code === "bill.advance_given_back" ? advancesGivenBack : advancesUsedTwice)(tx);
    type Told = { id: string; sale: string; open: number; amount: number };
    const told = tx.all<Told>(sql`
      select id, sale_id as sale, acknowledged_at is null as open,
        round(params ->> 'amount' * 100) as amount from incidents where code = ${code}
        and (acknowledged_at is null or acknowledged_by is not null)`);
    const tells = ({ sale, amount }: Told, row: (typeof found)[number]) =>
      sale === row.filed && amount >= row.amount;
    const over = told.filter((alert) => alert.open && !found.some((row) => tells(alert, row)));
    const untold = found.filter((row) => !told.some((alert) => tells(alert, row)));
    return { over, untold };
  };
  const { over, untold } = read(db);
  if (over.length + untold.length === 0) return;
  await withTransaction(db, async (tx) => {
    const { over, untold } = read(tx);
    for (const { id } of over)
      await markIncidentHandled(tx, { id, personId: null, handledAt: now });
    for (const row of untold) {
      const { orderId, otherCode, otherNumber } = row;
      const invoice = formatInvoiceNumber(row.code, row.number);
      const bill = { orderId, amount: centsToDecimal(row.amount), invoice };
      const error =
        otherCode === null || otherNumber === null
          ? new AppError("bill.advance_given_back", bill)
          : new AppError("bill.advance_used_twice", {
              ...bill,
              other: formatInvoiceNumber(otherCode, otherNumber),
            });
      const alert = { origin: jobOrigin("payment_check"), saleId: saleId(row.filed), error };
      await recordIncidentOnce(tx, { ...alert, severity: "error", detectedAt: now });
    }
  });
}
