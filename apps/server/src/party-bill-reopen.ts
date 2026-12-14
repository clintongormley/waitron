import { eq, inArray, sql } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import {
  billReopenings,
  invoiceDeliveries,
  invoiceSeries,
  readVenueClock,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { AppError, earlierBusinessDayCheck, saleId as brandSaleId } from "@waitron/shared";
import { ChangeNotWorkedOut, changeSinceLastClose } from "./bill-reopen-change.js";
import type { Logger } from "./logger.js";
import { newestDocumentsOf } from "./receipt-version.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";

export interface PartyBillReopen {
  /** The bill was reopened and has not closed again. */
  reopened: boolean;
  /** Closing the reopened bill now would file a change; false on a bill not reopened. */
  changedSinceLastClose: boolean;
  /** The newest document filed for the bill: its receipt or full invoice, or the latest
   * correction of it; absent while none is filed. */
  closedReceipt?: {
    number: string;
    at: string;
    how: "printed" | "emailed" | "filed";
    corrected: boolean;
  };
  /** The bill's own receipt was issued before the current trading day, so reopening it needs
   * Issue corrective receipts. */
  reopenNeedsRectify: boolean;
}

/**
 * {@link PartyBillReopen} of each of `billIds`. Whether a reopened bill changed is what
 * {@link changeSinceLastClose} answers, worked out in a savepoint rolled back, as it writes the
 * bill's discounts into its lines; a bill it refuses, or cannot work out, reads as changed.
 */
export async function readPartyBillReopen(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: FiscalBackend },
  cfg: TradingContext,
  log: Logger,
  billIds: readonly string[],
): Promise<Map<string, PartyBillReopen>> {
  const reopenings = await tx
    .select({
      billId: billReopenings.workingOrderId,
      closedAt: billReopenings.closedAt,
      closedHow: billReopenings.closedHow,
      correctiveSaleId: billReopenings.correctiveSaleId,
    })
    .from(billReopenings)
    .where(inArray(billReopenings.workingOrderId, [...billIds]));
  const own = await tx
    .select({ id: sales.id, billId: sales.workingOrderId, issuedAt: sales.issuedAt })
    .from(sales)
    .where(inArray(sales.workingOrderId, [...billIds]));
  const versions = await newestDocumentsOf(
    tx,
    own.map((sale) => brandSaleId(sale.id)),
  );
  const documents =
    versions.size === 0
      ? []
      : await tx
          .select({
            id: sales.id,
            code: invoiceSeries.code,
            number: sales.invoiceNumber,
            issuedAt: sales.issuedAt,
            source: sales.source,
            emailed: sql<boolean>`exists (select 1 from ${invoiceDeliveries} d
              where d.sale_id = ${sales.id} and d.medium = 'email'
                and d.status <> 'failed')`.mapWith(Boolean),
          })
          .from(sales)
          .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
          .where(
            inArray(
              sales.id,
              [...versions.values()].map(({ newest }) => newest),
            ),
          );
  const earlier =
    own.length === 0
      ? null
      : earlierBusinessDayCheck(await readVenueClock(tx), deps.clock.now().instant);

  const answers = new Map<string, PartyBillReopen>();
  for (const billId of billIds) {
    const reopened = reopenings.some((row) => row.billId === billId && row.closedAt === null);
    const sale = own.find((row) => row.billId === billId);
    const version = sale === undefined ? undefined : versions.get(brandSaleId(sale.id));
    const newest = documents.find((doc) => doc.id === version?.newest);
    answers.set(billId, {
      reopened,
      changedSinceLastClose: reopened && (await changed(tx, deps, cfg, log, billId)),
      ...(newest === undefined
        ? {}
        : {
            closedReceipt: {
              number: formatInvoiceNumber(newest.code, newest.number),
              at: newest.issuedAt,
              how: howSent(newest, reopenings),
              corrected: newest.id !== version!.target,
            },
          }),
      reopenNeedsRectify: sale !== undefined && earlier!(sale.issuedAt),
    });
  }
  return answers;
}

/**
 * How `newest`, the newest document filed for a bill, reached the guest: `emailed` when it has an
 * email that did not fail (one still queued or sending, or whose outcome is unknown, may have
 * reached them); else `filed` when the day close issued it, filing it itself or closing a
 * reopening with it; else `printed`.
 */
function howSent(
  newest: { id: string; source: string; emailed: boolean },
  reopenings: readonly { closedHow: string | null; correctiveSaleId: string | null }[],
): "printed" | "emailed" | "filed" {
  if (newest.emailed) return "emailed";
  const dayClosed = reopenings.some(
    (row) => row.correctiveSaleId === newest.id && row.closedHow === "day_close",
  );
  return dayClosed || newest.source === "business_day_close" ? "filed" : "printed";
}

async function changed(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: FiscalBackend },
  cfg: TradingContext,
  log: Logger,
  billId: string,
): Promise<boolean> {
  try {
    return (await withWriteUndone(tx, () => changeSinceLastClose(tx, deps, cfg, billId))).changed;
  } catch (error) {
    if (!(error instanceof AppError) && !(error instanceof ChangeNotWorkedOut)) throw error;
    log("warn", "bill.change_unread", {
      billId,
      errorCode: error instanceof AppError ? error.code : "change_not_worked_out",
    });
    return true;
  }
}
