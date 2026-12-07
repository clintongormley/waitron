import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { invoiceCorrections, invoiceSeries, refunds, sales, saleVoids, tenders } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError, type SaleId } from "@waitron/shared";
import type { TrustedClock } from "@waitron/fiscal";
import type { SaleReceiptFacts } from "./record-sale.js";
import type { ReissueRefusal } from "./record-reissue.js";

export function refusal(
  saleId: SaleId,
  reason: Exclude<ReissueRefusal, "already_reissued">,
): AppError {
  return new AppError("sale.reissue_not_admitted", { saleId, reason });
}

/** What a reissue's checks read of `saleId`; none for an unknown sale. */
export async function readSale(tx: Transaction, saleId: SaleId) {
  const [row] = await tx
    .select({
      id: sales.id,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      creditsSaleId: sales.creditsSaleId,
      counterpartyTaxId: sales.counterpartyTaxId,
      purpose: invoiceSeries.purpose,
      guestCount: sales.receiptGuestCount,
      departmentId: sales.receiptDepartmentId,
      tradingName: sales.receiptTradingName,
      printsTradingName: sales.receiptPrintsTradingName,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, saleId));
  return row;
}

/** `source` read now, answering that reading at every later `now()`. */
export function oneReadingOf(source: TrustedClock): TrustedClock {
  const reading = source.now();
  const instant = reading.instant.getTime();
  return {
    now: () => ({ ...reading, instant: new Date(instant) }),
    anchor: (trusted) => source.anchor(trusted),
    currentAnchor: () => source.currentAnchor(),
  };
}

/** Whether any of `saleIds` is voided. */
export async function anyVoided(tx: Transaction, saleIds: SaleId[]): Promise<boolean> {
  const [voided] = await tx
    .select({ id: saleVoids.id })
    .from(saleVoids)
    .where(inArray(saleVoids.saleId, saleIds));
  return voided !== undefined;
}

/**
 * Money still moving for a sale about to be reissued: a give-back open on any of `saleIds`, or a
 * card refund pending on a tender of `paidSaleId`. None when neither.
 */
export async function moneyMoving(
  tx: Transaction,
  saleIds: SaleId[],
  paidSaleId: SaleId,
): Promise<"correction_open" | "refund_pending" | null> {
  const [open] = await tx
    .select({ id: invoiceCorrections.id })
    .from(invoiceCorrections)
    .where(
      and(
        inArray(invoiceCorrections.originalSaleId, saleIds),
        eq(invoiceCorrections.state, "open"),
      ),
    );
  if (open !== undefined) return "correction_open";

  // A refund is of a tender of the sale, or of the bill payment a tender was made from.
  const paidFrom = tx
    .select({ id: tenders.billPaymentId })
    .from(tenders)
    .where(and(eq(tenders.saleId, paidSaleId), isNotNull(tenders.billPaymentId)));
  const [pending] = await tx
    .select({ id: refunds.id })
    .from(refunds)
    .where(
      and(
        eq(refunds.state, "pending"),
        or(eq(refunds.saleId, paidSaleId), inArray(refunds.billPaymentId, paidFrom)),
      ),
    );
  return pending === undefined ? null : "refund_pending";
}

/** The receipt facts a reissue's documents copy from the sale they reissue, if it kept any. */
export function copiedReceiptFacts(sale: {
  guestCount: number | null;
  departmentId: string | null;
  tradingName: string | null;
  printsTradingName: boolean | null;
}): SaleReceiptFacts | undefined {
  return sale.tradingName === null
    ? undefined
    : {
        guestCount: sale.guestCount,
        departmentId: sale.departmentId,
        tradingName: sale.tradingName,
        printsTradingName: sale.printsTradingName!,
      };
}
