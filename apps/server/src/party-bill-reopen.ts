import { eq, inArray, or } from "drizzle-orm";
import { correctionTargetsFor, formatInvoiceNumber } from "@waitron/core";
import {
  billReopenings,
  invoiceSeries,
  readVenueClock,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { AppError, earlierBusinessDayCheck, saleId as brandSaleId } from "@waitron/shared";
import { ChangeNotWorkedOut, changeSinceLastClose } from "./bill-reopen-change.js";
import type { Logger } from "./logger.js";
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
  const targets = await correctionTargetsFor(
    tx,
    own.map((sale) => brandSaleId(sale.id)),
  );
  const documents =
    targets.size === 0
      ? []
      : await tx
          .select({
            id: sales.id,
            correctsSaleId: sales.correctsSaleId,
            code: invoiceSeries.code,
            number: sales.invoiceNumber,
            issuedAt: sales.issuedAt,
            source: sales.source,
          })
          .from(sales)
          .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
          .where(
            or(
              inArray(sales.id, [...targets.values()]),
              inArray(sales.correctsSaleId, [...targets.values()]),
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
    const target = sale === undefined ? undefined : targets.get(brandSaleId(sale.id));
    const newest = documents
      .filter((doc) => doc.id === target || doc.correctsSaleId === target)
      .sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.id.localeCompare(b.id))
      .at(-1);
    const closedHow = reopenings.find((row) => row.correctiveSaleId === newest?.id)?.closedHow;
    answers.set(billId, {
      reopened,
      changedSinceLastClose: reopened && (await changed(tx, deps, cfg, log, billId)),
      ...(newest === undefined
        ? {}
        : {
            closedReceipt: {
              number: formatInvoiceNumber(newest.code, newest.number),
              at: newest.issuedAt,
              how:
                closedHow === "emailed"
                  ? "emailed"
                  : closedHow === "day_close" || newest.source === "business_day_close"
                    ? "filed"
                    : "printed",
              corrected: newest.id !== target,
            },
          }),
      reopenNeedsRectify: sale !== undefined && earlier!(sale.issuedAt),
    });
  }
  return answers;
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
